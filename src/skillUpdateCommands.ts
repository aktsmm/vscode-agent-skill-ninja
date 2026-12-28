import * as path from "path";
import * as vscode from "vscode";
import { tryStartBulkRun } from "./bulkRunLock";
import { isJapanese, messages } from "./i18n";
import {
  isLocalInstalledSkillMeta,
  shouldAutoUpdateManagedInstalledSkillFromIndex,
} from "./installedSkillIndex";
import type { Skill, SkillIndex } from "./skillIndex";
import type { SkillRoot } from "./skillLocations";
import {
  installSkill,
  installSkillUpdate,
  snapshotSkillDirectory,
  classifySkillInstallFailure,
  SkillInstallIncompleteError,
  SkillUpdateConflictError,
  SkillUpdateNestedSkillError,
  SkillUpdateRecoveryRequiredError,
  resolveManagedSkillDirUri,
  resolveSkillFolderName,
  resolveSkillDownloadTarget,
  type SkillMeta,
} from "./skillInstaller";
import {
  classifySkillUpdate,
  createSkillRevisionResolver,
  findRenamedSkillRevision,
  readSkillRemoteFile,
  SkillSourcePathMissingError,
  type SkillSourceRevision,
} from "./skillUpdates";
import { readSkillFrontmatterName } from "./skillRedirects";
import {
  buildCommitUrl,
  createUpstreamInspector,
  parseGitHubRepo,
} from "./upstreamSkillStatus";
import { resolveCurrentSkillRoot } from "./treeProvider";
import {
  assertNoSkillUpdateRecovery,
  SkillUpdateRecoveryStoreError,
} from "./skillUpdateRecovery";
import type { LocalEditState } from "./localEdits";
import { describeBlockedSkillFolder } from "./skillFolderLock";
import { resetGitHubSsoCache } from "./githubFetch";
import { resetGhCliTokenState } from "./githubAuth";
import {
  formatGitHubFailureLogLine,
  isGitHubResponseError,
  type GitHubResponseError,
} from "./githubResponse";
import { needsSsoSessionRefresh, showSsoNotice } from "./ssoNotice";

export interface SkillUpdateEntry {
  meta: SkillMeta;
  skill?: Skill;
  workspaceUri: vscode.Uri;
}

export interface SkillUpdateCommandDependencies {
  context: vscode.ExtensionContext;
  getRoots(): Promise<SkillRoot[]>;
  getUpgradeRoots(workspaceUri: vscode.Uri): Promise<SkillRoot[]>;
  getIndex(): Promise<SkillIndex>;
  getEntries(
    root: SkillRoot,
    index: SkillIndex,
    options?: { strict?: boolean },
  ): Promise<SkillUpdateEntry[]>;
  getToken(): Promise<string | undefined>;
  /** 残り枠が少ないとき true。確認ループを枠の使い切り前に止める */
  isQuotaLow?(): boolean;
  /**
   * 記録した版と完全に比べる。配布元に届かなければ理由を示して投げる
   */
  detectEdits(
    targets: Array<{ skillDir: string; meta: SkillMeta }>,
    signal: AbortSignal,
  ): Promise<LocalEditState[]>;
  afterUpdate(roots: SkillRoot[]): Promise<void>;
  onSuccessfulFullUpdate(): Promise<void>;
}

export interface SkillUpdateSummary {
  updated: number;
  synchronized: number;
  unchanged: number;
  untracked: number;
  repairNeeded: number;
  checkFailed: number;
  updateFailed: number;
  deferred: number;
  localOnly: number;
  cancelled: boolean;
}

type RootItem = Parameters<typeof resolveCurrentSkillRoot>[0];
type Candidate = SkillUpdateEntry & {
  root: SkillRoot;
  destination: string;
  /** 別スキルへの置き換えを利用者が承認済み。失敗後の再試行で聞き直さない */
  reuseApproved?: boolean;
};
type Planned = Candidate & {
  revision: SkillSourceRevision;
  state: "changed" | "untracked" | "reinstall";
};
type RenameOffer = SkillUpdateEntry & {
  root: SkillRoot;
  name: string;
  revision: SkillSourceRevision;
};

const text = (english: string, japanese: string) =>
  isJapanese() ? japanese : english;

function retryKey(root: SkillRoot, entry: SkillUpdateEntry, index: SkillIndex) {
  const { meta, skill } = entry;
  const source = index.sources.find((source) => source.id === skill?.source);
  return JSON.stringify([
    root.rootUri.toString(),
    meta.relativePath,
    meta.name,
    meta.source,
    meta.remotePath,
    meta.installedAt,
    meta.sourceRevision,
    skill?.source,
    skill?.path,
    skill?.rawUrl,
    skill?.url,
    source?.url,
    source?.branch,
  ]);
}

function matchesSourceRepository(
  sourceUrl: string | undefined,
  revision: SkillSourceRevision,
): boolean {
  if (!sourceUrl) return false;
  try {
    const url = new URL(sourceUrl);
    const [owner, repo] = url.pathname.split("/").filter(Boolean);
    return (
      url.protocol === "https:" &&
      url.hostname === "github.com" &&
      owner?.toLowerCase() === revision.owner.toLowerCase() &&
      repo?.replace(/\.git$/i, "").toLowerCase() === revision.repo.toLowerCase()
    );
  } catch {
    return false;
  }
}

export function registerSkillUpdateCommands(
  deps: SkillUpdateCommandDependencies,
): {
  disposables: vscode.Disposable[];
  updateOnUpgrade(
    workspaceUri: vscode.Uri,
  ): Promise<SkillUpdateSummary | undefined>;
} {
  let running = false;
  let detailsChannel: vscode.OutputChannel | undefined;

  async function run(
    all: boolean,
    item?: RootItem,
    retry?: ReadonlyMap<string, Candidate>,
    upgradeWorkspaceUri?: vscode.Uri,
  ): Promise<SkillUpdateSummary | undefined> {
    if (running) {
      void vscode.window.showInformationMessage(
        text(
          "A skill update is already running.",
          "スキル更新は既に実行中です。",
        ),
      );
      return;
    }
    // 再インストールなど他の一括操作と重ねない
    const releaseBulk = tryStartBulkRun();
    if (!releaseBulk) {
      void vscode.window.showInformationMessage(messages.bulkInstallBusy());
      return;
    }
    running = true;
    const retryAction = messages.updateReinstallFailedAction();
    const failed = new Map<string, Candidate>();
    let activeIndex: SkillIndex | undefined;
    const rememberFailure = (entry: Candidate) => {
      if (entry.root.scope === "workspace" && activeIndex) {
        failed.set(retryKey(entry.root, entry, activeIndex), entry);
      }
    };
    const summary: SkillUpdateSummary = {
      updated: 0,
      synchronized: 0,
      unchanged: 0,
      untracked: 0,
      repairNeeded: 0,
      checkFailed: 0,
      updateFailed: 0,
      deferred: 0,
      localOnly: 0,
      cancelled: false,
    };
    const modified = new Map<string, SkillRoot>();
    const failures = new Map<string, number>();
    const details: string[] = [];
    const completed: Array<{ name: string; detail: string }> = [];
    const localNotes: string[] = [];
    const logLines: string[] = [];
    let ssoFailure:
      | { name: string; error: GitHubResponseError }
      | undefined;
    const entryRoots = new WeakMap<SkillUpdateEntry, SkillRoot>();
    const rootAliases = new Map<string, string>();
    const ambiguousRoots = new Set<string>();
    const rootMappings = new Map<string, string>();
    const renameOffers: RenameOffer[] = [];
    let missingUpstream = false;
    let recoveryNeeded = false;
    let token: string | undefined;
    let tokenLoaded = false;
    let resolveUnindexed:
      | ReturnType<typeof createSkillRevisionResolver>
      | undefined;
    const getToken = async () => {
      if (!tokenLoaded) {
        token = await deps.getToken();
        tokenLoaded = true;
      }
      return token;
    };
    const label = (entry: SkillUpdateEntry) =>
      (
        entry.meta.name ||
        entry.meta.relativePath ||
        entry.meta.remotePath ||
        text("unnamed skill", "名前のないスキル")
      )
        .replace(/\p{Cc}/gu, " ")
        .slice(0, 120);
    const rootLabel = (root: SkillRoot) =>
      rootAliases.get(root.rootUri.toString()) ??
      (root.label || root.scope).replace(/\p{Cc}/gu, " ").slice(0, 120);
    const detailLabel = (entry: SkillUpdateEntry & { root?: SkillRoot }) => {
      const root = entry.root ?? entryRoots.get(entry);
      return root && ambiguousRoots.has(root.rootUri.toString())
        ? `${label(entry)} (${rootLabel(root)})`
        : label(entry);
    };
    const includeRootMapping = (root: SkillRoot) => {
      const key = root.rootUri.toString();
      rootMappings.set(
        key,
        `${rootLabel(root)}: ${root.rootPath.replace(/\p{Cc}/gu, " ")}`,
      );
    };
    const note = (entry: SkillUpdateEntry, reason: string) => {
      details.push(`${detailLabel(entry)}: ${reason}`);
    };
    const defer = (entries: readonly SkillUpdateEntry[], reason: string) => {
      summary.deferred += entries.length;
      for (const entry of entries) {
        note(entry, reason);
      }
    };
    const recordFailure = (
      stage: "check" | "update" | "refresh",
      error?: unknown,
      reportedKinds?: readonly string[],
      entry?: SkillUpdateEntry,
    ) => {
      if (isGitHubResponseError(error)) {
        const source = entry ? label(entry) : "skill update";
        logLines.push(formatGitHubFailureLogLine(source, error));
        if (error.ssoCause?.anonymousLimitReached) {
          ssoFailure ??= {
            name: entry ? label(entry) : error.ssoCause.owner,
            error,
          };
        }
      }
      const kinds = reportedKinds?.length
        ? reportedKinds
        : error instanceof SkillUpdateRecoveryRequiredError
          ? ["recovery-required"]
          : error instanceof SkillUpdateRecoveryStoreError
            ? ["recovery-store"]
            : error instanceof SkillInstallIncompleteError &&
                error.failures.length
              ? error.failures.map((failure) => failure.kind)
              : [classifySkillInstallFailure(error)];
      const safeKinds: string[] = [];
      for (const candidate of new Set(kinds)) {
        const kind = [
          "rate-limit",
          "sso-required",
          "classic-pat-forbidden",
          "auth-required",
          "not-found",
          "server-error",
          "transport",
          "filesystem",
          "policy-limit",
          "cancelled",
          "recovery-required",
          "recovery-store",
          "other",
        ].includes(candidate)
          ? candidate
          : "other";
        const key = `${stage}:${kind}`;
        failures.set(key, Math.min((failures.get(key) ?? 0) + 1, 999999));
        safeKinds.push(kind);
      }
      return safeKinds.join(", ");
    };
    const failureReason = (error: unknown, kinds: string) =>
      describeBlockedSkillFolder(error) ??
      (error instanceof SkillUpdateNestedSkillError
        ? error.reason === "independent"
          ? messages.updateNestedIndependent()
          : error.reason === "modified"
            ? messages.updateNestedModified()
            : messages.updateNestedUnverified()
        : kinds);
    let upstream:
      | {
          inspector: ReturnType<typeof createUpstreamInspector>;
          resolve: ReturnType<typeof createSkillRevisionResolver>;
        }
      | undefined;
    const getUpstream = async (signal: AbortSignal) => {
      if (!upstream) {
        const resolve = createSkillRevisionResolver(await getToken(), signal);
        upstream = {
          resolve,
          inspector: createUpstreamInspector(
            await getToken(),
            signal,
            undefined,
            resolve,
          ),
        };
      }
      return upstream;
    };
    const upstreamLocation = (entry: SkillUpdateEntry, index: SkillIndex) => {
      const source = index.sources.find(
        (candidate) => candidate.id === entry.meta.source,
      );
      const repo = source && parseGitHubRepo(source.url);
      const remotePath = entry.meta.remotePath;
      const previous = entry.meta.sourceRevision;
      if (
        !source ||
        !repo ||
        !remotePath ||
        (previous &&
          (previous.remotePath !== remotePath ||
            !matchesSourceRepository(source.url, previous)))
      ) {
        return undefined;
      }
      return {
        source,
        repo,
        remotePath,
        previous,
        ref: previous?.ref || source.branch || "HEAD",
      };
    };
    type UpstreamLocation = NonNullable<ReturnType<typeof upstreamLocation>>;
    const resolveAt = async (
      location: UpstreamLocation,
      remotePath: string,
      signal: AbortSignal,
    ) => {
      const { resolve } = await getUpstream(signal);
      try {
        return await resolve({
          owner: location.repo.owner,
          repo: location.repo.repo,
          branch: location.ref,
          remotePath,
        });
      } catch (error) {
        if (error instanceof SkillSourcePathMissingError) return undefined;
        throw error;
      }
    };
    const declaredMove = async (
      location: UpstreamLocation,
      entry: SkillUpdateEntry,
      index: SkillIndex,
      signal: AbortSignal,
    ) =>
      (await getUpstream(signal)).inspector.declaredRedirect(
        location.repo,
        location.ref,
        location.source.id,
        index.redirects,
        location.remotePath,
        entry.meta.installedAt,
      );
    /** 移動先を別スキルとして入れるときに、旧コピーや既存フォルダを壊さないか */
    const inspectMoveTarget = async (
      entry: SkillUpdateEntry,
      root: SkillRoot,
      revision: SkillSourceRevision,
    ): Promise<
      | { name: string; blocked?: "same-folder" | "installed" }
      | undefined
    > => {
      const name = revision.remotePath.split("/").at(-1);
      if (!name || !/^[a-zA-Z0-9_.-]+$/.test(name)) return undefined;
      const oldTarget = resolveManagedSkillDirUri(
        root.rootUri,
        entry.meta.relativePath || "",
      );
      const newTarget = resolveManagedSkillDirUri(
        root.rootUri,
        resolveSkillFolderName({
          name,
          source: entry.meta.source,
          path: revision.remotePath,
        }),
      );
      const normalize = (value: string) =>
        process.platform === "win32" ? value.toLowerCase() : value;
      if (normalize(oldTarget.fsPath) === normalize(newTarget.fsPath)) {
        return { name, blocked: "same-folder" };
      }
      try {
        await vscode.workspace.fs.stat(newTarget);
        return { name, blocked: "installed" };
      } catch (error) {
        if (
          !(error instanceof vscode.FileSystemError) ||
          error.code !== "FileNotFound"
        ) {
          throw error;
        }
      }
      return { name };
    };
    const offerRename = async (
      entry: SkillUpdateEntry,
      root: SkillRoot,
      index: SkillIndex,
      signal: AbortSignal,
      pathMissing: boolean,
    ): Promise<boolean> => {
      const location = upstreamLocation(entry, index);
      if (!location) {
        return false;
      }
      try {
        const declared = await declaredMove(location, entry, index, signal);
        let revision = declared
          ? await resolveAt(location, declared.to, signal)
          : undefined;
        if (!revision && location.previous?.kind === "tree") {
          revision = await findRenamedSkillRevision(
            location.previous,
            await getToken(),
            signal,
          );
        }
        let removedUrl: string | undefined;
        if (!revision) {
          const history = await (await getUpstream(signal)).inspector
            .pathHistory(location.repo, location.ref, location.remotePath)
            .catch(() => undefined);
          if (history?.to) {
            revision = await resolveAt(location, history.to, signal);
          } else if (history && pathMissing) {
            removedUrl = buildCommitUrl(location.repo, history.commitSha);
          }
        }
        if (signal.aborted) return false;
        const target = revision
          ? await inspectMoveTarget(entry, root, revision)
          : undefined;
        if (revision && target) {
          if (target.blocked === "same-folder") {
            defer(
              [entry],
              text(
                `moved upstream to ${revision.remotePath}, but the new install would replace the old copy`,
                `配布元で ${revision.remotePath} へ移動しましたが、旧コピーを上書きするため保留しました`,
              ),
            );
          } else if (target.blocked === "installed") {
            defer(
              [entry],
              text(
                `renamed upstream to ${target.name}, which is already installed`,
                `配布元で ${target.name} に名前が変わりましたが、インストール済みです`,
              ),
            );
          } else {
            if (signal.aborted) return false;
            renameOffers.push({ ...entry, root, name: target.name, revision });
            defer(
              [entry],
              text(
                `renamed upstream to ${target.name}; install the new skill separately`,
                `配布元で ${target.name} に名前が変わりました。新しいスキルを別途インストールできます`,
              ),
            );
          }
          return true;
        }
        if (removedUrl) {
          defer(
            [entry],
            text(
              `removed upstream; see ${removedUrl}`,
              `配布元で削除されました。変更内容: ${removedUrl}`,
            ),
          );
          return true;
        }
      } catch (error) {
        if (!signal.aborted) {
          summary.checkFailed++;
          recordFailure("check", error, undefined, entry);
          note(entry, text("rename lookup failed", "名前変更の確認に失敗"));
        }
      }
      return false;
    };
    /** 同じパスに別のスキルが入った疑いがあれば、上書きせず確認する */
    const detectPathReuse = async (
      entry: Candidate,
      index: SkillIndex,
      revision: SkillSourceRevision,
      signal: AbortSignal,
    ): Promise<
      | { reason: string; movedTo?: SkillSourceRevision }
      | undefined
    > => {
      const location = upstreamLocation(entry, index);
      const declared = location
        ? await declaredMove(location, entry, index, signal)
        : undefined;
      if (location && declared) {
        return {
          reason: messages.updatePathReusedMoved(declared.to),
          movedTo: await resolveAt(location, declared.to, signal).catch(
            () => undefined,
          ),
        };
      }
      try {
        const remoteName = readSkillFrontmatterName(
          Buffer.from(
            await readSkillRemoteFile(
              revision,
              "SKILL.md",
              await getToken(),
              signal,
              undefined,
              { truncate: true },
            ),
          ).toString("utf8"),
        );
        if (!remoteName) return undefined;
        const localName = readSkillFrontmatterName(
          Buffer.from(
            await vscode.workspace.fs.readFile(
              vscode.Uri.joinPath(
                resolveManagedSkillDirUri(
                  entry.root.rootUri,
                  entry.meta.relativePath || "",
                ),
                "SKILL.md",
              ),
            ),
          ).toString("utf8"),
        );
        return localName && localName.toLowerCase() !== remoteName.toLowerCase()
          ? { reason: messages.updatePathReusedName(remoteName) }
          : undefined;
      } catch {
        // 読めないだけでは別物と判断しない
        return undefined;
      }
    };
    try {
      const currentRoots = await deps.getRoots();
      const retryRoots =
        retry &&
        new Set([...retry.values()].map(({ root }) => root.rootUri.toString()));
      const upgradeRoots = upgradeWorkspaceUri
        ? await deps.getUpgradeRoots(upgradeWorkspaceUri)
        : undefined;
      const selected = upgradeRoots
        ? upgradeRoots.flatMap((root) => {
            const current = resolveCurrentSkillRoot(
              { skillRoot: root },
              currentRoots,
            );
            if (
              !current ||
              !current.isManaged ||
              current.isReadOnly ||
              current.rootUri.scheme !== "file"
            ) {
              summary.checkFailed++;
              recordFailure("check");
              details.push(
                text(
                  "A skill root is no longer available for the update check",
                  "更新確認の対象ルートを利用できなくなりました",
                ),
              );
              return [];
            }
            return [current];
          })
        : retryRoots
          ? currentRoots.filter(
              (root) =>
                root.scope === "workspace" &&
                retryRoots.has(root.rootUri.toString()),
            )
          : all
            ? currentRoots
            : [resolveCurrentSkillRoot(item, currentRoots)].filter(
                (root): root is SkillRoot => !!root,
              );
      const roots = selected.filter(
        (root) =>
          root.isManaged && !root.isReadOnly && root.rootUri.scheme === "file",
      );
      if (!roots.length) {
        void vscode.window.showWarningMessage(
          text(
            "No current writable skill root was resolved. Select a managed root and try again.",
            "現在の書き込み可能なスキルルートを特定できません。管理対象ルートを選択して再実行してください。",
          ),
        );
        return summary;
      }
      const uniqueRoots = [
        ...new Map(roots.map((root) => [root.rootUri.toString(), root])).values(),
      ];
      const labelCounts = new Map<string, number>();
      for (const root of uniqueRoots) {
        const name = rootLabel(root);
        labelCounts.set(name, (labelCounts.get(name) ?? 0) + 1);
      }
      if ([...labelCounts.values()].some((count) => count > 1)) {
        for (const [position, root] of uniqueRoots.entries()) {
          const name = rootLabel(root);
          const key = root.rootUri.toString();
          rootAliases.set(key, `${name} #${position + 1}`);
          ambiguousRoots.add(key);
          includeRootMapping(root);
        }
      }
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: retry
            ? retryAction
            : text("Update changed skills", "変更されたスキルを更新"),
          cancellable: true,
        },
        async (progress, cancellation) => {
          const abort = new AbortController();
          const listener = cancellation.onCancellationRequested(() =>
            abort.abort(),
          );
          if (cancellation.isCancellationRequested) {
            abort.abort();
          }
          const active = () => !abort.signal.aborted;
          try {
            progress.report({
              message: text(
                "Reading installed skills...",
                "インストール済みスキルを確認中...",
              ),
            });
            const index = await deps.getIndex();
            activeIndex = index;
            if (!active()) {
              summary.cancelled = true;
              return;
            }
            const candidates: Candidate[] = [];
            const seen = new Set<string>();
            const matched = new Set<string>();
            for (const [rootPosition, root] of roots.entries()) {
              if (!active()) {
                summary.cancelled = true;
                defer(candidates, text("cancelled", "中断"));
                return;
              }
              progress.report({
                message: text(
                  `Scanning skill roots (${rootPosition + 1}/${roots.length})`,
                  `スキルルートを確認中 (${rootPosition + 1}/${roots.length})`,
                ),
              });
              const rootKey = root.rootUri.toString();
              if (seen.has(rootKey)) continue;
              seen.add(rootKey);
              try {
                const entries = await deps.getEntries(root, index, {
                  strict: !!upgradeWorkspaceUri,
                });
                for (const entry of entries) entryRoots.set(entry, root);
                if (!active()) {
                  summary.cancelled = true;
                  defer([...candidates, ...entries], text("cancelled", "中断"));
                  return;
                }
                for (const entry of entries) {
                  if (
                    upgradeWorkspaceUri &&
                    !shouldAutoUpdateManagedInstalledSkillFromIndex({
                      root,
                      meta: entry.meta,
                    })
                  ) {
                    continue;
                  }
                  if (retry) {
                    const key = retryKey(root, entry, index);
                    if (!retry.has(key)) continue;
                    matched.add(key);
                  }
                  if (
                    !retry &&
                    (entry.meta.incomplete || entry.meta.repairState)
                  ) {
                    summary.repairNeeded++;
                    note(
                      entry,
                      text(
                        "needs repair; use forced reinstall",
                        "要修復。強制再インストールを使用してください",
                      ),
                    );
                    continue;
                  }
                  if (entry.meta.reinstallDisabled) {
                    defer(
                      [entry],
                      text("reinstall disabled", "再インストールが無効"),
                    );
                    continue;
                  }
                  if (isLocalInstalledSkillMeta(entry.meta)) {
                    summary.localOnly++;
                    localNotes.push(
                      `${detailLabel(entry)}: ${text(
                        "local skill without an upstream; not updated",
                        "配布元のないローカルスキルのため更新対象外",
                      )}`,
                    );
                    continue;
                  }
                  if (!entry.meta.remotePath || !entry.meta.relativePath) {
                    defer(
                      [entry],
                      text(
                        "no upstream or install path",
                        "配布元またはインストール先のパスがありません",
                      ),
                    );
                    continue;
                  }
                  try {
                    await assertNoSkillUpdateRecovery(
                      deps.context,
                      resolveManagedSkillDirUri(
                        root.rootUri,
                        entry.meta.relativePath,
                      ).fsPath,
                    );
                  } catch (error) {
                    if (!active()) {
                      summary.cancelled = true;
                      defer([...candidates, entry], text("cancelled", "中断"));
                      return;
                    }
                    summary.checkFailed++;
                    recordFailure("check", error);
                    if (error instanceof SkillUpdateRecoveryRequiredError) {
                      recoveryNeeded = true;
                      note(entry, messages.updateRecoveryRequired());
                      localNotes.push(error.backupPath);
                    } else if (error instanceof SkillUpdateRecoveryStoreError) {
                      recoveryNeeded = true;
                      note(entry, messages.recoveryStoreUnavailable());
                    } else {
                      note(
                        entry,
                        text("update check failed", "更新確認に失敗"),
                      );
                    }
                    continue;
                  }
                  if (!active()) {
                    summary.cancelled = true;
                    defer([...candidates, entry], text("cancelled", "中断"));
                    return;
                  }
                  if (!entry.skill) {
                    const previous = entry.meta.sourceRevision;
                    const source = index.sources.find(
                      (candidate) => candidate.id === entry.meta.source,
                    );
                    if (
                      previous &&
                      previous.remotePath === entry.meta.remotePath &&
                      matchesSourceRepository(source?.url, previous)
                    ) {
                      try {
                        resolveUnindexed ??= createSkillRevisionResolver(
                          await getToken(),
                          abort.signal,
                        );
                        const current = await resolveUnindexed({
                          owner: previous.owner,
                          repo: previous.repo,
                          branch: previous.ref,
                          remotePath: previous.remotePath,
                        });
                        if (!active()) {
                          summary.cancelled = true;
                          defer(
                            [...candidates, entry],
                            text("cancelled", "中断"),
                          );
                          return;
                        }
                        if (
                          classifySkillUpdate(entry.meta, current) ===
                          "unchanged"
                        ) {
                          summary.unchanged++;
                        } else {
                          defer(
                            [entry],
                            text(
                              "source path exists, but is not in the index; refresh the source index before updating",
                              "配布元のパスは存在しますが索引にありません。更新前にソース索引を更新してください",
                            ),
                          );
                        }
                        continue;
                      } catch (error) {
                        if (!active()) {
                          summary.cancelled = true;
                          defer(
                            [...candidates, entry],
                            text("cancelled", "中断"),
                          );
                          return;
                        }
                        if (!(error instanceof SkillSourcePathMissingError)) {
                          summary.checkFailed++;
                          recordFailure("check", error);
                          note(
                            entry,
                            text("source check failed", "配布元の確認に失敗"),
                          );
                          continue;
                        }
                      }
                    }
                    missingUpstream = true;
                    if (
                      await offerRename(entry, root, index, abort.signal, true)
                    ) {
                      continue;
                    }
                    if (!active()) {
                      summary.cancelled = true;
                      defer([...candidates, entry], text("cancelled", "中断"));
                      return;
                    }
                    defer(
                      [entry],
                      text(
                        "missing upstream entry (removed or renamed); find the new source path",
                        "配布元の項目が見つかりません（削除または名前変更の可能性）。新しい配布元パスを確認してください",
                      ),
                    );
                    continue;
                  }
                  try {
                    const destination = resolveManagedSkillDirUri(
                      root.rootUri,
                      entry.meta.relativePath,
                    ).fsPath;
                    const candidate = {
                      ...entry,
                      root,
                      destination:
                        process.platform === "win32"
                          ? destination.toLowerCase()
                          : destination,
                    };
                    entryRoots.set(candidate, root);
                    candidates.push(candidate);
                  } catch {
                    defer(
                      [entry],
                      text(
                        "invalid install path",
                        "インストール先のパスが無効",
                      ),
                    );
                  }
                }
              } catch (error) {
                if (!active()) {
                  summary.cancelled = true;
                  defer(candidates, text("cancelled", "中断"));
                  return;
                }
                summary.checkFailed++;
                recordFailure("check", error);
                includeRootMapping(root);
                details.push(
                  `${rootLabel(root)}: ${text("skill root scan failed", "スキルルートの確認に失敗")}`,
                );
              }
            }
            if (!active()) {
              summary.cancelled = true;
              defer(candidates, text("cancelled", "中断"));
              return;
            }
            if (retry) {
              defer(
                [...retry]
                  .filter(([key]) => !matched.has(key))
                  .map(([, entry]) => entry),
                messages.updateRetryTargetChanged(),
              );
            }
            if (candidates.length === 0) {
              return;
            }
            const token = await getToken();
            const resolveRevision = createSkillRevisionResolver(
              token,
              abort.signal,
            );
            const overlaps = (left: string, right: string) => {
              const relative = path.relative(left, right);
              return (
                relative === "" ||
                (!relative.startsWith(`..${path.sep}`) &&
                  relative !== ".." &&
                  !path.isAbsolute(relative))
              );
            };
            const planned: Planned[] = [];
            const held: Array<{
              entry: Planned;
              reason: string;
              movedTo?: SkillSourceRevision;
            }> = [];
            for (const [position, candidate] of candidates.entries()) {
              if (!active()) {
                summary.cancelled = true;
                defer(
                  [...planned, ...candidates.slice(position)],
                  text("cancelled", "中断"),
                );
                return;
              }
              if (deps.isQuotaLow?.()) {
                // 残り枠を使い切らず、未確認の分は再実行に回す（他のツールの分を残す）
                defer(
                  candidates.slice(position),
                  text(
                    "GitHub API quota is low; run again after it resets",
                    "GitHub API の残り回数が少ないため確認を止めました。リセット後に再実行してください",
                  ),
                );
                break;
              }
              progress.report({
                message: text(
                  `Checking updates (${position + 1}/${candidates.length})`,
                  `更新の有無を確認中 (${position + 1}/${candidates.length})`,
                ),
              });
              if (
                candidates.some(
                  (other) =>
                    other !== candidate &&
                    (overlaps(candidate.destination, other.destination) ||
                      overlaps(other.destination, candidate.destination)),
                )
              ) {
                defer(
                  [candidate],
                  text("overlapping install paths", "インストール先が重複"),
                );
                continue;
              }
              try {
                const skill = candidate.skill!;
                if (skill.path !== candidate.meta.remotePath) {
                  missingUpstream = true;
                  if (
                    !retry &&
                    (await offerRename(
                      candidate,
                      candidate.root,
                      index,
                      abort.signal,
                      false,
                    ))
                  ) {
                    continue;
                  }
                  if (!active()) {
                    summary.cancelled = true;
                    defer(
                      [...planned, ...candidates.slice(position)],
                      text("cancelled", "中断"),
                    );
                    return;
                  }
                  defer(
                    [candidate],
                    text(
                      "indexed source path changed; verify the new skill",
                      "索引の配布元パスが変わりました。新しいスキルを確認してください",
                    ),
                  );
                  continue;
                }
                const target = await resolveSkillDownloadTarget(
                  skill,
                  index.sources.find((source) => source.id === skill.source),
                  token,
                  abort.signal,
                );
                if (!target) {
                  defer(
                    [candidate],
                    text(
                      "source download target unavailable",
                      "配布元の取得先が見つかりません",
                    ),
                  );
                  continue;
                }
                const revision = await resolveRevision(target);
                if (retry) {
                  const reused = retry.get(
                    retryKey(candidate.root, candidate, index),
                  )?.reuseApproved
                    ? undefined
                    : await detectPathReuse(
                        candidate,
                        index,
                        revision,
                        abort.signal,
                      );
                  if (reused) {
                    defer(
                      [candidate],
                      messages.updatePathReusedKept(reused.reason),
                    );
                    continue;
                  }
                  planned.push({ ...candidate, revision, state: "reinstall" });
                  continue;
                }
                const state = classifySkillUpdate(candidate.meta, revision);
                if (state === "unchanged") {
                  summary.unchanged++;
                } else if (state === "repair") {
                  summary.repairNeeded++;
                  note(
                    candidate,
                    text(
                      "needs repair; use forced reinstall",
                      "要修復。強制再インストールを使用してください",
                    ),
                  );
                } else {
                  if (state === "untracked") {
                    summary.untracked++;
                    if (upgradeWorkspaceUri) {
                      defer([candidate], messages.updateUpgradeLegacyHeld());
                      continue;
                    }
                  }
                  const reused = await detectPathReuse(
                    candidate,
                    index,
                    revision,
                    abort.signal,
                  );
                  if (!active()) {
                    summary.cancelled = true;
                    defer(
                      [...planned, ...candidates.slice(position)],
                      text("cancelled", "中断"),
                    );
                    return;
                  }
                  if (reused) {
                    missingUpstream = true;
                    held.push({ entry: { ...candidate, revision, state }, ...reused });
                    continue;
                  }
                  planned.push({ ...candidate, revision, state });
                }
              } catch (error) {
                if (!active()) {
                  summary.cancelled = true;
                  defer(
                    [...planned, ...candidates.slice(position)],
                    text("cancelled", "中断"),
                  );
                  return;
                }
                if (error instanceof SkillSourcePathMissingError) {
                  missingUpstream = true;
                  if (
                    !retry &&
                    (await offerRename(
                      candidate,
                      candidate.root,
                      index,
                      abort.signal,
                      true,
                    ))
                  ) {
                    continue;
                  }
                  if (!active()) {
                    summary.cancelled = true;
                    defer(
                      [...planned, ...candidates.slice(position)],
                      text("cancelled", "中断"),
                    );
                    return;
                  }
                  defer(
                    [candidate],
                    text(
                      "missing upstream entry (removed or renamed); find the new source path",
                      "配布元の項目が見つかりません（削除または名前変更の可能性）。新しい配布元パスを確認してください",
                    ),
                  );
                  continue;
                }
                summary.checkFailed++;
                const reason = recordFailure(
                  "check",
                  error,
                  undefined,
                  candidate,
                );
                rememberFailure(candidate);
                note(candidate, messages.updateCheckFailedReason(reason));
              }
            }
            if (!active()) {
              summary.cancelled = true;
              defer(
                [...planned, ...held.map(({ entry }) => entry)],
                text("cancelled", "中断"),
              );
              return;
            }
            if (held.length) {
              for (const { entry, movedTo } of held) {
                const target = movedTo
                  ? await inspectMoveTarget(entry, entry.root, movedTo)
                  : undefined;
                if (movedTo && target && !target.blocked) {
                  renameOffers.push({
                    ...entry,
                    name: target.name,
                    revision: movedTo,
                  });
                }
              }
              // アップグレード時の自動更新では聞かずに保留する
              const replaceAction = messages.updatePathReusedReplace();
              const choice = upgradeWorkspaceUri
                ? undefined
                : await vscode.window.showWarningMessage(
                    messages.updatePathReusedConfirm(held.length),
                    {
                      modal: true,
                      detail: held
                        .slice(0, 8)
                        .map(
                          ({ entry, reason }) => `${label(entry)}: ${reason}`,
                        )
                        .join("\n"),
                    },
                    messages.actionKeepCurrent(),
                    replaceAction,
                  );
              if (choice === replaceAction && active()) {
                planned.push(
                  ...held.map(({ entry }) => ({
                    ...entry,
                    reuseApproved: true,
                  })),
                );
              } else {
                for (const { entry, reason } of held) {
                  defer([entry], messages.updatePathReusedKept(reason));
                }
              }
            }
            // ローカルで編集したもの・確認できないものは、選ばない限り上書きしない
            const overwriteApproved = new Set<string>();
            const checkable = planned.filter(
              (entry) =>
                entry.state !== "untracked" && !!entry.meta.sourceRevision,
            );
            if (checkable.length) {
              progress.report({
                message: text(
                  "Checking local edits...",
                  "ローカルの編集を確認中...",
                ),
              });
              let states: LocalEditState[];
              try {
                states = await deps.detectEdits(
                  checkable.map(({ destination, meta }) => ({
                    skillDir: destination,
                    meta,
                  })),
                  abort.signal,
                );
              } catch (error) {
                if (!active()) {
                  summary.cancelled = true;
                  defer(planned, text("cancelled", "中断"));
                  return;
                }
                summary.checkFailed++;
                recordFailure("check", error);
                const reason =
                  isGitHubResponseError(error) &&
                  error.ssoCause?.anonymousLimitReached
                    ? messages.githubSsoAnonymousReason(error.ssoCause.owner)
                    : ((error as { message?: string } | undefined)?.message ??
                      String(error));
                defer(planned, reason);
                void vscode.window.showWarningMessage(reason);
                return;
              }
              const edited = checkable.filter(
                (_, index) => states[index] === "edited",
              );
              const skipped = new Set(
                checkable.filter((_, index) => states[index] !== "clean"),
              );
              if (edited.length && !upgradeWorkspaceUri) {
                const keep = messages.updateKeepEdited();
                const overwrite = messages.updateOverwriteEdited();
                const choice = await vscode.window.showWarningMessage(
                  messages.updateEditedConfirm(edited.length),
                  {
                    modal: true,
                    detail: edited.slice(0, 10).map(label).join("\n"),
                  },
                  keep,
                  overwrite,
                );
                if (!active() || !choice) {
                  summary.cancelled = true;
                  defer(
                    planned,
                    text("update not confirmed", "更新が確認されませんでした"),
                  );
                  return;
                }
                if (choice === overwrite) {
                  for (const entry of edited) {
                    skipped.delete(entry);
                    overwriteApproved.add(entry.destination);
                  }
                }
              }
              for (const [position, entry] of checkable.entries()) {
                if (skipped.has(entry)) {
                  defer(
                    [entry],
                    states[position] === "edited"
                      ? text(
                          "has local edits; not overwritten",
                          "ローカルで編集されているため上書きしていません",
                        )
                      : text(
                          "cannot be compared with the installed version; not overwritten",
                          "インストールした版と比べられないため上書きしていません",
                        ),
                  );
                }
              }
              planned.splice(
                0,
                planned.length,
                ...planned.filter((entry) => !skipped.has(entry)),
              );
            }
            if (!planned.length) {
              return;
            }
            const changed = planned.filter(
              (entry) => entry.state === "changed",
            ).length;
            const changedOnly = text("Update changed only", "変更分のみ更新");
            const includeLegacy = text(
              "Update and sync legacy",
              "更新と初回同期",
            );
            const confirmation = retry
              ? messages.updateConfirmFailedReinstall(planned.length)
              : upgradeWorkspaceUri
                ? messages.updateUpgradeConfirm(changed, summary.untracked)
                : text(
                    `Upstream changed: ${changed}. No comparison baseline: ${summary.untracked}. Legacy sync may overwrite local edits, including skills whose upstream has not changed. Unchanged skills are preserved.`,
                    `配布元の変更: ${changed} 件。比較情報なし: ${summary.untracked} 件。初回同期は、配布元が未変更のスキルもローカルの編集も含めて上書きする可能性があります。変更なしのスキルは保持します。`,
                  );
            const choices = retry
              ? // 比較情報が無いものは編集を確かめられないので、残す方を既定にする
                planned.some((entry) => !entry.meta.sourceRevision)
                ? [messages.actionKeepCurrent(), retryAction]
                : [retryAction]
              : summary.untracked && !upgradeWorkspaceUri
                ? changed
                  ? [changedOnly, includeLegacy]
                  : [messages.actionKeepCurrent(), includeLegacy]
                : [changedOnly];
            const choice = await vscode.window.showWarningMessage(
              confirmation,
              {
                modal: true,
                ...(retry
                  ? {
                      detail: [
                        ...planned
                          .slice(0, 8)
                          .map(
                            (entry) =>
                              `${label(entry)} — ${entry.destination.replace(/\p{Cc}/gu, " ").slice(0, 240)}`,
                          ),
                        ...(planned.length > 8
                          ? [
                              messages.updateRetryMoreTargets(
                                planned.length - 8,
                              ),
                            ]
                          : []),
                      ].join("\n"),
                    }
                  : {}),
              },
              ...choices,
            );
            if (!active() || !choice || (retry && choice !== retryAction)) {
              summary.cancelled = true;
              defer(
                planned,
                text("update not confirmed", "更新が確認されませんでした"),
              );
              return;
            }
            const accepted = planned.filter(
              (entry) =>
                entry.state === "changed" ||
                entry.state === "reinstall" ||
                choice === includeLegacy,
            );
            defer(
              planned.filter(
                (entry) =>
                  entry.state === "untracked" && choice !== includeLegacy,
              ),
              text("first sync not selected", "初回同期が選択されませんでした"),
            );
            for (const [position, entry] of accepted.entries()) {
              if (!active()) {
                summary.cancelled = true;
                defer(accepted.slice(position), text("cancelled", "中断"));
                break;
              }
              progress.report({
                message: text(
                  `Updating skills (${position + 1}/${accepted.length})`,
                  `スキルを更新中 (${position + 1}/${accepted.length})`,
                ),
              });
              try {
                const root = resolveCurrentSkillRoot(
                  { skillRoot: entry.root },
                  await deps.getRoots(),
                );
                if (
                  !root ||
                  !root.isManaged ||
                  root.isReadOnly ||
                  root.rootUri.scheme !== "file"
                ) {
                  defer(
                    [entry],
                    text(
                      "install root no longer writable",
                      "インストール先に書き込めなくなりました",
                    ),
                  );
                  continue;
                }
                // 確認の後に編集されたら上書きしない。確認中の保存も拾えるよう、先に内容を覚える
                const expectedSnapshot = await snapshotSkillDirectory(
                  entry.destination,
                  () => {},
                  { ignoreMetadata: true },
                ).catch(() => undefined);
                if (expectedSnapshot === undefined) {
                  defer(
                    [entry],
                    text(
                      "cannot be verified; not overwritten",
                      "内容を確認できないため上書きしていません",
                    ),
                  );
                  continue;
                }
                if (
                  entry.state !== "untracked" &&
                  entry.meta.sourceRevision &&
                  !overwriteApproved.has(entry.destination) &&
                  (
                    await deps.detectEdits(
                      [{ skillDir: entry.destination, meta: entry.meta }],
                      abort.signal,
                    )
                  )[0] !== "clean"
                ) {
                  defer(
                    [entry],
                    text(
                      "changed after the check; not overwritten",
                      "確認の後に変更されたため上書きしていません",
                    ),
                  );
                  continue;
                }
                const result = await installSkillUpdate(
                  entry.skill!,
                  entry.workspaceUri,
                  deps.context,
                  root,
                  entry.meta,
                  entry.revision,
                  {
                    signal: abort.signal,
                    isCancelled: () => !active(),
                    expectedSnapshot,
                  },
                );
                if (result.status !== "ok") {
                  summary.updateFailed++;
                  const reason = recordFailure(
                    "update",
                    undefined,
                    result.failures?.map((failure) => failure.kind),
                  );
                  note(entry, messages.updateItemFailed(reason));
                  rememberFailure(entry);
                  continue;
                }
                if (entry.state === "untracked") {
                  summary.synchronized++;
                } else {
                  summary.updated++;
                }
                const name = `${label(entry)} (${rootLabel(root)})`;
                completed.push({
                  name,
                  detail: `${name}: ${
                    entry.state === "untracked"
                      ? messages.updateItemSynchronized()
                      : messages.updateItemUpdated()
                  }`,
                });
                modified.set(root.rootUri.toString(), root);
              } catch (error) {
                if (error instanceof SkillUpdateRecoveryRequiredError) {
                  summary.updateFailed++;
                  recordFailure("update", error);
                  recoveryNeeded = true;
                  note(entry, messages.updateRecoveryRequired());
                  localNotes.push(error.backupPath);
                  if (!active()) {
                    summary.cancelled = true;
                    defer(
                      accepted.slice(position + 1),
                      text("cancelled", "中断"),
                    );
                    break;
                  }
                  continue;
                }
                if (error instanceof SkillUpdateRecoveryStoreError) {
                  summary.updateFailed++;
                  recordFailure("update", error);
                  recoveryNeeded = true;
                  note(
                    entry,
                    error.reason === "inside-root"
                      ? messages.recoveryStoreInsideRoot()
                      : messages.recoveryStoreUnavailable(),
                  );
                  continue;
                }
                if (!active()) {
                  summary.cancelled = true;
                  if (
                    classifySkillInstallFailure(error) !== "cancelled" &&
                    !(error instanceof SkillUpdateConflictError)
                  ) {
                    summary.updateFailed++;
                    const kinds = recordFailure(
                      "update",
                      error,
                      undefined,
                      entry,
                    );
                    note(
                      entry,
                      messages.updateItemFailed(failureReason(error, kinds)),
                    );
                    rememberFailure(entry);
                    defer(
                      accepted.slice(position + 1),
                      text("cancelled", "中断"),
                    );
                  } else {
                    defer(accepted.slice(position), text("cancelled", "中断"));
                  }
                  break;
                }
                if (error instanceof SkillUpdateConflictError) {
                  defer([entry], messages.updateLocalConflict());
                  continue;
                }
                summary.updateFailed++;
                const kinds = recordFailure("update", error, undefined, entry);
                note(
                  entry,
                  messages.updateItemFailed(failureReason(error, kinds)),
                );
                rememberFailure(entry);
              }
            }
          } finally {
            listener.dispose();
          }
        },
      );
    } catch (error) {
      summary.checkFailed++;
      recordFailure("check", error);
      details.push(
        text("Skill update setup: check failed", "スキル更新の準備に失敗"),
      );
    } finally {
      if (modified.size) {
        try {
          await deps.afterUpdate([...modified.values()]);
        } catch (error) {
          recordFailure("refresh", error);
          details.push(text("View refresh failed", "表示の更新に失敗"));
          void vscode.window.showWarningMessage(
            text(
              "Skills were updated, but view/instruction refresh failed. Regenerate skill output.",
              "スキルは更新されましたが表示・出力更新に失敗しました。スキル出力を再生成してください。",
            ),
          );
        }
      }
      running = false;
      releaseBulk();
    }
    const counters: Array<[number, string, string]> = [
      [summary.updated, "updated", "更新"],
      [summary.synchronized, "first sync", "初回同期"],
      [summary.unchanged, "unchanged", "変更なし"],
      [summary.untracked, "no baseline", "比較情報なし"],
      [summary.repairNeeded, "needs repair", "要修復"],
      [summary.checkFailed, "check failed", "確認失敗"],
      [summary.updateFailed, "update failed", "更新失敗"],
      [summary.deferred, "deferred", "保留"],
      [summary.localOnly, "local-only (not updated)", "ローカルのみ（対象外）"],
    ];
    const shown = counters.filter(([count]) => count > 0);
    const summaryMessage = text(
      `Skill update: ${
        [
          ...shown.map(([count, en]) => `${en} ${count}`),
          ...(summary.cancelled ? ["cancelled"] : []),
        ].join(", ") || "nothing to update"
      }.`,
      `スキル更新: ${
        [
          ...shown.map(([count, , ja]) => `${ja} ${count}`),
          ...(summary.cancelled ? ["中断"] : []),
        ].join("、") || "更新対象なし"
      }。`,
    );
    const names = completed.slice(0, 3).map((entry) => entry.name);
    if (completed.length > 3) {
      names.push(messages.updateCompletedMore(completed.length - 3));
    }
    const message = [
      summaryMessage,
      ...(names.length
        ? [messages.updateCompletedNames(names.join(", "))]
        : []),
      ...(details.length ? [details[0]] : []),
    ].join(" ");
    const hasDetails =
      completed.length > 0 ||
      details.length > 0 ||
      localNotes.length > 0 ||
      logLines.length > 0;
    const showDetails = text("Show details", "詳細を表示");
    if (hasDetails) {
      if (!detailsChannel) {
        detailsChannel = vscode.window.createOutputChannel(
          "Agent Skills Ninja Skill Updates",
        );
        deps.context.subscriptions.push(detailsChannel);
      }
      detailsChannel.appendLine(summaryMessage);
      for (const detail of [
        ...completed.map((entry) => entry.detail),
        ...details,
        ...localNotes,
        ...rootMappings.values(),
        ...logLines,
      ]) {
        detailsChannel.appendLine(detail);
      }
      detailsChannel.appendLine("");
    }
    const openDetails = () => detailsChannel?.show(true);
    const installRenamed = async () => {
      const offer =
        renameOffers.length === 1
          ? renameOffers[0]
          : (
              await vscode.window.showQuickPick(
                renameOffers.map((candidate) => ({
                  label: candidate.name,
                  description: `${label(candidate)} (${candidate.revision.owner}/${candidate.revision.repo})`,
                  candidate,
                })),
                {
                  placeHolder: text(
                    "Select a renamed skill",
                    "名前が変わったスキルを選択",
                  ),
                },
              )
            )?.candidate;
      if (!offer) return;
      const installAction = text(
        "Install new skill",
        "新しいスキルをインストール",
      );
      const approval = await vscode.window.showWarningMessage(
        text(
          `Upstream renamed ${label(offer)} to ${offer.name} (${offer.revision.owner}/${offer.revision.repo}@${offer.revision.commitSha.slice(0, 7)}). Install ${offer.name} as a separate skill? The old copy will remain unchanged.`,
          `配布元で ${label(offer)} は ${offer.name} に名前が変わりました (${offer.revision.owner}/${offer.revision.repo}@${offer.revision.commitSha.slice(0, 7)})。新しいスキルを別途インストールしますか？旧コピーは残ります。`,
        ),
        { modal: true },
        installAction,
      );
      if (approval !== installAction) return;
      if (running) {
        void vscode.window.showWarningMessage(
          text(
            "A skill update is already running.",
            "スキル更新は既に実行中です。",
          ),
        );
        return;
      }
      running = true;
      try {
        const root = resolveCurrentSkillRoot(
          { skillRoot: offer.root },
          await deps.getRoots(),
        );
        if (
          !root ||
          !root.isManaged ||
          root.isReadOnly ||
          root.rootUri.scheme !== "file"
        ) {
          throw new Error("Skill root is no longer writable");
        }
        const renamedSkill: Skill = {
          name: offer.name,
          source: offer.meta.source,
          path: offer.revision.remotePath,
          categories: offer.meta.categories || [],
          description: offer.meta.description || offer.name,
        };
        const oldTarget = resolveManagedSkillDirUri(
          root.rootUri,
          offer.meta.relativePath || "",
        );
        const newTarget = resolveManagedSkillDirUri(
          root.rootUri,
          resolveSkillFolderName(renamedSkill),
        );
        const normalize = (value: string) =>
          process.platform === "win32" ? value.toLowerCase() : value;
        if (normalize(oldTarget.fsPath) === normalize(newTarget.fsPath)) {
          void vscode.window.showWarningMessage(
            text(
              "The new skill would replace the old copy. Installation was skipped.",
              "新しいスキルが旧コピーを上書きするため、インストールを中止しました。",
            ),
          );
          return;
        }
        try {
          await vscode.workspace.fs.stat(newTarget);
          void vscode.window.showWarningMessage(
            text(
              `${offer.name} is already installed. Installation was skipped.`,
              `${offer.name} は既に存在するため、インストールを中止しました。`,
            ),
          );
          return;
        } catch (error) {
          if (
            !(error instanceof vscode.FileSystemError) ||
            error.code !== "FileNotFound"
          ) {
            throw error;
          }
        }
        const result = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: text(
              `Installing ${offer.name}`,
              `${offer.name} をインストール中`,
            ),
          },
          () =>
            installSkill(renamedSkill, offer.workspaceUri, deps.context, root, {
              downloadTarget: {
                owner: offer.revision.owner,
                repo: offer.revision.repo,
                branch: offer.revision.ref,
                remotePath: offer.revision.remotePath,
              },
              sourceRevision: offer.revision,
            }),
        );
        try {
          await deps.afterUpdate([root]);
        } catch {
          void vscode.window.showWarningMessage(
            result.status === "ok"
              ? text(
                  `${offer.name} installed, but view/instruction refresh failed. Regenerate skill output.`,
                  `${offer.name} をインストールしましたが表示・出力更新に失敗しました。スキル出力を再生成してください。`,
                )
              : text(
                  `${offer.name} installation is incomplete and view/instruction refresh failed. Check installation details and regenerate skill output.`,
                  `${offer.name} のインストールは不完全で、表示・出力更新にも失敗しました。インストール結果を確認し、スキル出力を再生成してください。`,
                ),
          );
          return;
        }
        if (result.status === "ok") {
          void vscode.window.showInformationMessage(
            text(
              `${offer.name} installed; ${label(offer)} was preserved.`,
              `${offer.name} をインストールしました。${label(offer)} は残しています。`,
            ),
          );
        }
      } catch (error) {
        const blocked = describeBlockedSkillFolder(error);
        void vscode.window.showWarningMessage(
          text(
            `Could not install ${offer.name}. The old copy was preserved.`,
            `${offer.name} をインストールできませんでした。旧コピーは保持しています。`,
          ) + (blocked ? ` ${blocked}` : ""),
        );
      } finally {
        running = false;
      }
    };
    const installAction = text(
      "Install renamed skill",
      "名前が変わったスキルを導入",
    );
    if (ssoFailure) {
      // SSO で匿名の上限に当たった場合は、原因と次の操作を示す
      const { name, error } = ssoFailure;
      const retryNow = messages.actionRetryNow();
      const reviewRecovery = messages.recoveryReviewAction();
      const manual = needsSsoSessionRefresh(error)
        ? ""
        : messages.githubUpdateManually();
      void showSsoNotice(
        {
          show: (text_, ...actions) =>
            vscode.window.showWarningMessage(text_, ...actions),
          openExternal: (url) =>
            // Uri を経由すると query の = が %3D になるので、文字列のまま渡す
            vscode.env.openExternal(url as unknown as vscode.Uri),
          copyText: (value) => vscode.env.clipboard.writeText(value),
          resetCredentials: () => {
            resetGitHubSsoCache();
            resetGhCliTokenState();
          },
          messages,
        },
        error,
        [messages.githubSsoLimitNotice(name, error.ssoCause!.owner), manual]
          .filter(Boolean)
          .join(" "),
        {
          retryAction: retryNow,
          actions: [
            showDetails,
            ...(recoveryNeeded ? [reviewRecovery] : []),
            ...(renameOffers.length ? [installAction] : []),
          ],
        },
      )
        .then(async (choice) => {
          if (choice === retryNow) {
            // 失敗した段階（名前変更の確認など）ごと、同じ対象範囲でやり直す
            return run(all, item, undefined, upgradeWorkspaceUri);
          }
          if (choice === showDetails) {
            openDetails();
          }
          if (choice === reviewRecovery && recoveryNeeded) {
            return vscode.commands.executeCommand(
              "skillNinja.reviewInterruptedUpdates",
            );
          }
          if (choice === installAction) {
            return installRenamed();
          }
        })
        .then(undefined, () => undefined);
    } else if (failures.size || summary.repairNeeded || missingUpstream) {
      const report = messages.actionReportBug();
      const reviewRecovery = messages.recoveryReviewAction();
      const diagnostics = `Skill update failures\n${[...failures]
        .map(([kind, count]) => `${kind}=${count}`)
        .join("\n")}`;
      void vscode.window
        .showWarningMessage(
          message,
          ...(failed.size ? [retryAction] : []),
          ...(failures.size ? [report] : []),
          ...(hasDetails ? [showDetails] : []),
          ...(recoveryNeeded ? [reviewRecovery] : []),
          ...(renameOffers.length ? [installAction] : []),
        )
        .then(
          (choice) => {
            if (failed.size && choice === retryAction) {
              return run(false, undefined, failed);
            }
            if (failures.size && choice === report) {
              return vscode.commands.executeCommand(
                "skillNinja.reportBug",
                diagnostics,
              );
            }
            if (choice === showDetails) {
              openDetails();
            }
            if (choice === reviewRecovery && recoveryNeeded) {
              return vscode.commands.executeCommand(
                "skillNinja.reviewInterruptedUpdates",
              );
            }
            if (choice === installAction) {
              return installRenamed();
            }
          },
          () => undefined,
        )
        .then(undefined, () => undefined);
    } else {
      void vscode.window
        .showInformationMessage(
          message,
          ...(hasDetails ? [showDetails] : []),
          ...(renameOffers.length ? [installAction] : []),
        )
        .then(
          (choice) => {
            if (choice === showDetails) {
              openDetails();
            }
            if (choice === installAction) {
              return installRenamed();
            }
          },
          () => undefined,
        );
    }
    return summary;
  }

  return {
    disposables: [
      vscode.commands.registerCommand(
        "skillNinja.updateRoot",
        (item?: RootItem) => run(false, item),
      ),
      vscode.commands.registerCommand("skillNinja.updateAll", async () => {
        const summary = await run(true);
        if (
          summary &&
          !summary.cancelled &&
          summary.checkFailed === 0 &&
          summary.updateFailed === 0
        ) {
          await deps.onSuccessfulFullUpdate();
        }
        return summary;
      }),
    ],
    updateOnUpgrade: (workspaceUri) =>
      run(true, undefined, undefined, workspaceUri),
  };
}
