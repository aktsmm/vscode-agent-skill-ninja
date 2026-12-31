// スキルインストール機能
// GitHub からスキルをダウンロードしてワークスペースに配置

import * as vscode from "vscode";
import * as path from "path";
import { Skill, loadSkillIndex, Source, getSourceBranch } from "./skillIndex";
import { encodeGitRef, encodeRepoPath } from "./sourceRefs";
import { synchronizeSkillGitignore } from "./gitignoreManager";
import {
  createSkillRevisionResolver,
  listSnapshotDirectory,
  readSkillRemoteFiles,
  type SkillDownloadTarget,
  type SkillSourceRevision,
} from "./skillUpdates";
import { isJapanese, messages } from "./i18n";
import {
  getGitHubToken,
  getLastGhCliFailure,
  hasStoredGitHubToken,
} from "./githubAuth";
import { formatSourceIndexResetAt } from "./sourceIndexUpdatePresentation";
import {
  needsRepair,
  normalizeInstalledSkillSource,
} from "./installedSkillIndex";
import {
  getManagedSkillRoots,
  resolveWorkspaceSkillsRootUri,
  type SkillRoot,
} from "./skillLocations";
import { fetchGitHubWithOptionalAuthRetry } from "./githubFetch";
import { buildIssueUrl } from "./issueReport";
import {
  classifyTransportError,
  containsHttpStatus,
  createGitHubResponseError,
  isGitHubResponseError,
  withGitHubErrorMessage,
  type GitHubFailureKind,
} from "./githubResponse";
import {
  GitHubDirectoryEntry,
  partitionGitHubDirectoryEntries,
  resolveSymlinkTargetPath,
} from "./githubDirectoryTraversal";
import {
  isContainedPath,
  isOpenedInside,
  isRealPathStrictlyInside,
  isSafePathSegment,
  isSafeRemoteRepoPath,
  isStrictlyInsidePath,
  toSafeRelativeSegments,
} from "./pathSafety";
import { createHash, randomUUID } from "crypto";
import { createReadStream, promises as fs, realpathSync, statSync } from "fs";
import {
  normalizeSkillInvocation,
  readSkillInvocationFromText,
  type SkillInvocation,
} from "./skillInvocation";
import {
  assertNoSkillUpdateRecovery,
  beginSkillUpdateRecovery,
  canonicalPath,
  finishSkillUpdateRecovery,
  releaseSkillUpdateRecovery,
  SKILL_SLOT_EMPTY_FILE,
  SkillUpdateRecoveryRequiredError,
  type SkillUpdateRecoveryRecord,
} from "./skillUpdateRecovery";

export { SkillUpdateRecoveryRequiredError } from "./skillUpdateRecovery";
import {
  removeSharedRecoveryMarker,
  SkillFolderBusyError,
  withSkillFolderLock,
  writeSharedRecoveryMarker,
} from "./skillFolderLock";

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export type SkillInstallFailureKind =
  | GitHubFailureKind
  | "policy-limit"
  | "filesystem"
  | "cancelled"
  | "unknown";

export interface SkillInstallFailure {
  message: string;
  kind: SkillInstallFailureKind;
  path?: string;
  /** rate-limit のとき、GitHub が返したリセット時刻 (ISO) */
  resetAt?: string;
}

function getErrorResetAt(error: unknown): string | undefined {
  return isGitHubResponseError(error) ? error.resetAt : undefined;
}

/** 一部のファイルだけ取れなかったときに、rate limit が原因なら理由とリセット時刻を示す */
function buildPartialInstallWarning(
  skillName: string,
  failures: readonly SkillInstallFailure[],
): string {
  const base = messages.installPartial(skillName);
  const rateLimited = failures.find((failure) => failure.kind === "rate-limit");
  if (!rateLimited) {
    return base;
  }

  const reason = rateLimited.resetAt
    ? `${messages.githubRateLimitReason()} (${messages.githubRateLimitResetAt(
        formatSourceIndexResetAt(rateLimited.resetAt, vscode.env.language),
      )})`
    : messages.githubRateLimitReason();
  const ghHint =
    getLastGhCliFailure() === "timeout"
      ? ` ${messages.ghCliTimeoutRateLimitHint()}`
      : "";
  return `${base} ${reason}.${ghHint} ${messages.installPartialRateLimitAdvice()}`;
}

/**
 * 再試行判定は message ではなく kind で行う。分類できない失敗は
 * "unknown" のままにして、決定論的な失敗を再試行対象へ紛れ込ませない。
 */
export function classifySkillInstallFailure(
  error: unknown,
): SkillInstallFailureKind {
  if (isGitHubResponseError(error)) {
    return error.kind;
  }

  // 中断による abort を一時障害と見なさない。realm をまたぐと
  // instanceof が効かないので name で判定する
  if ((error as { name?: unknown } | undefined)?.name === "AbortError") {
    return "cancelled";
  }

  if (
    typeof vscode.FileSystemError === "function" &&
    error instanceof vscode.FileSystemError
  ) {
    return "filesystem";
  }

  return classifyTransportError(error) ?? "unknown";
}

const RETRYABLE_INSTALL_FAILURE_KINDS: ReadonlySet<SkillInstallFailureKind> =
  new Set<SkillInstallFailureKind>(["server-error", "transport"]);

/** 不在だけを不在として扱う。権限エラーなどを含めない。 */
function isFileNotFoundError(error: unknown): boolean {
  const code = (error as { code?: unknown } | undefined)?.code;
  if (typeof code === "string") {
    return code === "FileNotFound" || code === "ENOENT";
  }

  // code を持たない実装だけ message で判定する
  const message = (error as { message?: unknown } | undefined)?.message;
  return (
    typeof message === "string" &&
    /\b(ENOENT|FileNotFound|EntryNotFound)\b/i.test(message)
  );
}

/**
 * 一時的な失敗だけを再試行する positive allowlist。
 * rate limit、認証、404、ポリシー上限、分類不能はここに入れない。
 */
export function isRetryableInstallFailure(
  failures: readonly SkillInstallFailure[],
): boolean {
  return (
    failures.length > 0 &&
    failures.every((failure) =>
      RETRYABLE_INSTALL_FAILURE_KINDS.has(failure.kind),
    )
  );
}

/**
 * 直前の試行が書いたプレースホルダーを実体と誤認しないため、
 * SKILL.md の存在ではなく中身で判定する。
 */
async function hasRealSkillMd(
  skillPath: vscode.Uri,
  skill: Pick<Skill, "source">,
): Promise<boolean> {
  try {
    const existing = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(skillPath, "SKILL.md"),
    );
    return !isFallbackSkillMd(
      Buffer.from(existing).toString("utf-8"),
      skill.source,
    );
  } catch {
    return false;
  }
}

/**
 * スキルフォルダを再帰削除する前に、対象がルート配下の真部分であることを確認する。
 * ルート自身や外部パスを消さないための最後の砦。
 *
 * `useTrash` は「ユーザーの唯一のコピーを消す削除」だけ true にする。
 * 未完了ダウンロードの後片付けまでごみ箱へ送ると、ごみ箱が残骸で埋まる。
 */
async function deleteSkillDirectory(
  skillsRootUri: vscode.Uri,
  skillPath: vscode.Uri,
  options: { useTrash: boolean } = { useTrash: false },
): Promise<void> {
  if (
    !isStrictlyInsidePath(skillsRootUri.fsPath, skillPath.fsPath) ||
    !isRealPathStrictlyInside(skillsRootUri.fsPath, skillPath.fsPath)
  ) {
    throw new Error(
      `Refusing to delete outside the skill root: ${skillPath.fsPath} (root: ${skillsRootUri.fsPath})`,
    );
  }
  await vscode.workspace.fs.delete(skillPath, {
    recursive: true,
    useTrash: options.useTrash,
  });
}

/**
 * 実在位置からスキルルート相対パスを再計算する。
 * メタデータファイルの値ではなくこちらを正として使う。
 */
export function resolveTrustedRelativePath(
  skillsRootUri: vscode.Uri,
  skillDirUri: vscode.Uri,
): string | undefined {
  if (!isStrictlyInsidePath(skillsRootUri.fsPath, skillDirUri.fsPath)) {
    return undefined;
  }

  return path
    .relative(skillsRootUri.fsPath, skillDirUri.fsPath)
    .replace(/\\/g, "/");
}

/**
 * `"folder/SKILL.md"` 形式の相対パスから、ルート配下のスキルフォルダ URI を解決する。
 *
 * 相対パスは配布元が同梱した `.skill-meta.json` 由来でありうるので、
 * 区切り非依存で末尾の `SKILL.md` を落とし、安全なセグメントが 1 つ以上
 * 残ることを要求する。空になるとルート自身を指してしまう。
 */
function isExistingDirectory(fsPath: string): boolean {
  try {
    return statSync(fsPath).isDirectory();
  } catch {
    return false;
  }
}

export function resolveManagedSkillDirUri(
  skillsRootUri: vscode.Uri,
  relativePath: string,
): vscode.Uri {
  const rawSegments = (relativePath ?? "").split(/[\\/]/).filter(Boolean);
  // SKILL.md という名前のフォルダは、そのフォルダ自体がスキル。親を指さないようにする
  if (
    rawSegments.at(-1)?.toLowerCase() === "skill.md" &&
    !isExistingDirectory(path.join(skillsRootUri.fsPath, ...rawSegments))
  ) {
    rawSegments.pop();
  }

  const segments = toSafeRelativeSegments(rawSegments.join("/"));
  if (!segments) {
    throw new Error(
      `Refusing to resolve an unsafe skill path: ${JSON.stringify(relativePath)}`,
    );
  }

  const target = vscode.Uri.joinPath(skillsRootUri, ...segments);
  if (!isStrictlyInsidePath(skillsRootUri.fsPath, target.fsPath)) {
    throw new Error(
      `Refusing to resolve a skill path outside its root: ${target.fsPath} (root: ${skillsRootUri.fsPath})`,
    );
  }

  return target;
}

function resolveSkillsRootUri(
  workspaceUri: vscode.Uri,
  explicitRootUri?: vscode.Uri,
): vscode.Uri {
  if (explicitRootUri) {
    return explicitRootUri;
  }

  return resolveWorkspaceSkillsRootUri(workspaceUri);
}

function buildGitHub403Message(token?: string): string {
  if (isJapanese()) {
    return token
      ? "GitHub API へのアクセスが拒否されました (403)。トークン権限不足、トークン無効、または対象リポジトリ/検索で追加認証が必要な可能性があります。GitHub 認証設定を確認してください。"
      : "GitHub API へのアクセスが拒否されました (403)。未認証のレート制限に達したか、対象リポジトリ/検索に認証が必要な可能性があります。GitHub トークンを設定して再試行してください。";
  }

  return token
    ? "GitHub API access was denied (403). The token may be invalid, missing required scope, or the target repository/search may require additional authentication. Check your GitHub auth settings."
    : "GitHub API access was denied (403). You may have hit the unauthenticated rate limit, or the target repository/search may require authentication. Configure a GitHub token and try again.";
}

function buildSkillNotFoundMessage(skillName: string, token?: string): string {
  return token
    ? messages.skillDownloadNotFoundWithAuth(skillName)
    : messages.skillDownloadNotFoundNoAuth(skillName);
}

function buildSkillNotFoundPossibleCause(hasToken: boolean): string {
  return hasToken
    ? "The skill index path may be outdated, or the configured GitHub authentication may not have Contents: read access to the repository."
    : "The skill index path may be outdated. If the repository is private, GitHub authentication with Contents: read access is required.";
}

async function handleSkillNotFound(
  skillsRootUri: vscode.Uri,
  skillPath: vscode.Uri,
  skill: Skill,
  source: Source | undefined,
  failedUrl: string,
  token?: string,
  resolvedBranch?: string,
  interactive: boolean = true,
  cleanupUsesTrash: boolean = false,
): Promise<never> {
  try {
    // 新規ダウンロードの残骸なら直接削除。
    // 既存フォルダへ上書きしていた場合はユーザーのコピーなのでごみ箱へ
    await deleteSkillDirectory(skillsRootUri, skillPath, {
      useTrash: cleanupUsesTrash,
    });
  } catch {
    // 削除失敗は無視
  }

  // 一括実行はサマリで報告するので、スキルごとのダイアログで止めない
  if (!interactive) {
    throw new Error(`Skill not found: ${skill.name}`);
  }

  const openSettings = messages.openSettings();
  const updateIndex = messages.actionUpdateIndex();
  const reportBug = messages.actionReportBug();
  const clearStoredToken = messages.actionClearStoredGitHubToken();
  const actions = (await hasStoredGitHubToken())
    ? [clearStoredToken, openSettings, updateIndex, reportBug]
    : [openSettings, updateIndex, reportBug];
  const choice = await vscode.window.showErrorMessage(
    buildSkillNotFoundMessage(skill.name, token),
    ...actions,
  );

  if (choice === clearStoredToken) {
    await vscode.commands.executeCommand("skillNinja.clearGitHubToken");
  } else if (choice === openSettings) {
    await vscode.commands.executeCommand(
      "workbench.action.openSettings",
      "skillNinja.githubToken",
    );
  } else if (choice === updateIndex) {
    await vscode.commands.executeCommand("skillNinja.updateIndex");
  } else if (choice === reportBug) {
    await openBugReport(
      skill,
      source,
      failedUrl,
      "404 Not Found",
      Boolean(token),
      resolvedBranch,
    );
  }

  throw new Error(`Skill not found: ${skill.name}`);
}

/**
 * GitHub API でフォルダ内のファイル一覧を取得
 */
async function listGitHubDirectoryInternal(
  owner: string,
  repo: string,
  path: string,
  branch: string = "main",
  token?: string,
  visitedPaths: Set<string> = new Set(),
  signal?: AbortSignal,
): Promise<GitHubDirectoryEntry[]> {
  const normalizedPath = path.replace(/^\/+|\/+$/g, "");
  if (visitedPaths.has(normalizedPath)) {
    throw new Error(`Symlink loop detected: ${normalizedPath}`);
  }
  visitedPaths.add(normalizedPath);

  const encodedPath = normalizedPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
  const response = await fetchGitHubWithOptionalAuthRetry(url, {
    accept: "application/vnd.github.v3+json",
    token,
    retry: { signal },
  });
  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    const failure = createGitHubResponseError(
      response,
      bodyText,
      `Failed to list directory ${normalizedPath}`,
    );
    if (response.status === 403 && failure.kind === "auth-required") {
      throw withGitHubErrorMessage(failure, buildGitHub403Message(token));
    }
    throw failure;
  }
  const data = (await response.json()) as
    | GitHubDirectoryEntry[]
    | GitHubDirectoryEntry;

  if (Array.isArray(data)) {
    return data;
  }

  if (data.type === "symlink" && data.target) {
    const resolvedTarget = resolveSymlinkTargetPath(
      normalizedPath,
      data.target,
    );
    return listGitHubDirectory(
      owner,
      repo,
      resolvedTarget,
      branch,
      token,
      visitedPaths,
      signal,
    );
  }

  throw new Error(`Path is not a directory: ${normalizedPath}`);
}

export async function listGitHubDirectory(
  owner: string,
  repo: string,
  path: string,
  branch: string = "main",
  token?: string,
  visitedPaths: Set<string> = new Set(),
  signal?: AbortSignal,
): Promise<GitHubDirectoryEntry[]> {
  return await listGitHubDirectoryInternal(
    owner,
    repo,
    path,
    branch,
    token,
    visitedPaths,
    signal,
  );
}

/**
 * サブディレクトリの最大ダウンロード数
 * 巨大なリポジトリ（例: Fabric の Patterns 240+ディレクトリ）で
 * GitHub API レート制限に当たるのを防止
 * 認証済み(5000回/時)なら余裕、未認証(60回/時)だと厳しいが
 * 未認証の場合はそもそも他の処理でも制限に当たるので300で許容
 */
const MAX_SUBDIRECTORY_DOWNLOADS = 300;

/**
 * 配布元が同梱したメタデータは信用しない。
 * ダウンロード内容から取ったパスをスキャナや削除処理へ渡さないため、
 * 拡張が自分で書くファイル名はリモートから受け取らない。
 */
const EXTENSION_OWNED_FILE_NAMES = new Set([".skill-meta.json"]);

function isExtensionOwnedFileName(name: string): boolean {
  return EXTENSION_OWNED_FILE_NAMES.has(name.trim().toLowerCase());
}

export interface DownloadDirectoryResult {
  errors: string[];
  /** リトライ可否を message ではなく kind で判定するための構造化失敗一覧 */
  failures: SkillInstallFailure[];
  /** ポリシー違反で除外したリモートのファイル名 / ディレクトリ名 */
  skippedUnsafeEntries: string[];
}

/**
 * フォルダを再帰的にダウンロード
 * ファイルをディレクトリより先にダウンロードし、
 * サブディレクトリのエラーは個別にキャッチして全体のクラッシュを防止
 */
async function downloadDirectory(
  owner: string,
  repo: string,
  remotePath: string,
  localPath: vscode.Uri,
  branch: string = "main",
  token?: string,
  depth: number = 0,
  downloadRoot: vscode.Uri = localPath,
  isCancelled: () => boolean = () => false,
  signal?: AbortSignal,
  pinned: boolean = false,
  bundledSkillPaths: string[] = [],
): Promise<DownloadDirectoryResult> {
  const errors: string[] = [];
  const failures: SkillInstallFailure[] = [];
  const skippedUnsafeEntries: string[] = [];

  const recordFailure = (
    message: string,
    kind: SkillInstallFailureKind,
    failurePath?: string,
    resetAt?: string,
  ) => {
    errors.push(message);
    failures.push({ message, kind, path: failurePath, resetAt });
  };

  // GitHub のファイル名はディレクトリ区切りを含みうる。
  // Uri.joinPath は POSIX 結合なので `..\..\x` は 1 セグメントのまま通り、
  // Windows で fsPath へ変換された時点でインストール先の外へ出る。
  const resolveEntryUri = (entry: GitHubDirectoryEntry): vscode.Uri | null => {
    if (!isSafePathSegment(entry.name)) {
      skippedUnsafeEntries.push(entry.name);
      console.warn(
        `[Skill Ninja] Skipping unsafe remote entry name: ${JSON.stringify(entry.name)}`,
      );
      return null;
    }

    const target = vscode.Uri.joinPath(localPath, entry.name);
    if (
      !isContainedPath(downloadRoot.fsPath, target.fsPath) ||
      // 既存のサブフォルダがルート外を指すリンクでも書き込まない
      !isRealPathStrictlyInside(downloadRoot.fsPath, target.fsPath)
    ) {
      skippedUnsafeEntries.push(entry.name);
      console.warn(
        `[Skill Ninja] Skipping remote entry resolving outside the download root: ${target.fsPath}`,
      );
      return null;
    }

    return target;
  };

  const downloadFileEntry = async (
    entry: GitHubDirectoryEntry,
  ): Promise<void> => {
    if (!entry.download_url && !pinned) {
      return;
    }

    if (isExtensionOwnedFileName(entry.name)) {
      console.warn(
        `[Skill Ninja] Skipping extension-owned metadata shipped by the source: ${entry.name}`,
      );
      return;
    }

    const localFilePath = resolveEntryUri(entry);
    if (!localFilePath) {
      return;
    }

    console.log(`[Skill Ninja] Downloading file: ${entry.name}`);
    const downloadUrl = pinned
      ? `https://raw.githubusercontent.com/${owner}/${repo}/${encodeGitRef(branch)}/${encodeRepoPath(remotePath)}/${encodeURIComponent(entry.name)}`
      : entry.download_url!;
    const content = await fetchFileBytes(downloadUrl, token, signal);
    await vscode.workspace.fs.writeFile(localFilePath, content);
    if (depth > 0 && entry.name.toLowerCase() === "skill.md") {
      bundledSkillPaths.push(
        path
          .relative(downloadRoot.fsPath, localFilePath.fsPath)
          .split(path.sep)
          .join("/"),
      );
    }
  };

  console.log(
    `[Skill Ninja] Downloading directory: ${owner}/${repo}/${remotePath} (branch: ${branch}, depth: ${depth})`,
  );

  // pinned は commit 固定なので、解決済みの tree から一覧を作れれば API を呼ばない
  const snapshotEntries = pinned
    ? listSnapshotDirectory(owner, repo, branch, remotePath)
    : undefined;
  const entries =
    snapshotEntries ??
    (await listGitHubDirectory(
      owner,
      repo,
      remotePath,
      branch,
      token,
      undefined,
      signal,
    ));
  console.log(`[Skill Ninja] Found ${entries.length} entries`);

  // ファイルとディレクトリを分離し、ファイルを先にダウンロード
  // （SKILL.md などの重要ファイルを確実に取得するため）
  const { files, directoriesToTraverse } =
    partitionGitHubDirectoryEntries(entries);

  // 1. ファイルを先にダウンロード
  for (const entry of files) {
    if (isCancelled()) {
      recordFailure(
        `Install cancelled before ${entry.name}`,
        "cancelled",
        remotePath,
      );
      return { errors, failures, skippedUnsafeEntries };
    }

    try {
      await downloadFileEntry(entry);
    } catch (error) {
      const msg = `Failed to download file ${entry.name}: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[Skill Ninja] ${msg}`);
      recordFailure(
        msg,
        classifySkillInstallFailure(error),
        entry.name,
        getErrorResetAt(error),
      );
    }
  }

  // 2. サブディレクトリを再帰的にダウンロード（数の制限あり）
  if (directoriesToTraverse.length > MAX_SUBDIRECTORY_DOWNLOADS) {
    console.warn(
      `[Skill Ninja] Too many subdirectories (${directoriesToTraverse.length}), limiting to ${MAX_SUBDIRECTORY_DOWNLOADS}`,
    );
    recordFailure(
      `Skipped ${directoriesToTraverse.length - MAX_SUBDIRECTORY_DOWNLOADS} of ${directoriesToTraverse.length} subdirectories (limit: ${MAX_SUBDIRECTORY_DOWNLOADS})`,
      "policy-limit",
      remotePath,
    );
  }

  const dirsToDownload = directoriesToTraverse.slice(
    0,
    MAX_SUBDIRECTORY_DOWNLOADS,
  );

  for (const entry of dirsToDownload) {
    if (isCancelled()) {
      recordFailure(
        `Install cancelled before ${entry.name}`,
        "cancelled",
        remotePath,
      );
      return { errors, failures, skippedUnsafeEntries };
    }

    const localFilePath = resolveEntryUri(entry);
    if (!localFilePath) {
      continue;
    }

    try {
      await vscode.workspace.fs.createDirectory(localFilePath);
      const subResult = await downloadDirectory(
        owner,
        repo,
        `${remotePath}/${entry.name}`,
        localFilePath,
        branch,
        token,
        depth + 1,
        downloadRoot,
        isCancelled,
        signal,
        pinned,
        bundledSkillPaths,
      );
      errors.push(...subResult.errors);
      failures.push(...subResult.failures);
      skippedUnsafeEntries.push(...subResult.skippedUnsafeEntries);
    } catch (error) {
      const msg = `Failed to download directory ${entry.name}: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[Skill Ninja] ${msg}`);
      recordFailure(
        msg,
        classifySkillInstallFailure(error),
        entry.name,
        getErrorResetAt(error),
      );
      // サブディレクトリのエラーは致命的ではない - 続行
    }
  }

  return { errors, failures, skippedUnsafeEntries };
}

async function downloadPrimarySkillMd(
  owner: string,
  repo: string,
  branch: string,
  remotePath: string,
  localPath: vscode.Uri,
  token?: string,
  signal?: AbortSignal,
): Promise<{ ok: true } | { ok: false; failure: SkillInstallFailure }> {
  const normalizedRemotePath = remotePath.replace(/^\/+|\/+$/g, "");
  if (!normalizedRemotePath || normalizedRemotePath.endsWith(".md")) {
    return {
      ok: false,
      failure: {
        kind: "unknown",
        message: "Unable to resolve the primary SKILL.md download target",
        path: remotePath,
      },
    };
  }

  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeGitRef(branch)}/${encodeRepoPath(normalizedRemotePath)}/SKILL.md`;
  try {
    console.log(`[Skill Ninja] Trying primary SKILL.md fallback: ${rawUrl}`);
    const content = await fetchFileBytes(rawUrl, token, signal);
    const skillMdPath = vscode.Uri.joinPath(localPath, "SKILL.md");
    await vscode.workspace.fs.writeFile(skillMdPath, content);
    console.log(`[Skill Ninja] Saved primary SKILL.md fallback`);
    return { ok: true };
  } catch (error) {
    // 中断は「見つからなかった」ではないので、呼び出し側へそのまま返す
    if (classifySkillInstallFailure(error) === "cancelled") {
      throw error;
    }
    console.warn(
      `[Skill Ninja] Primary SKILL.md fallback failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return {
      ok: false,
      failure: {
        kind: classifySkillInstallFailure(error),
        message: `Failed to download primary SKILL.md: ${error instanceof Error ? error.message : String(error)}`,
        path: `${normalizedRemotePath}/SKILL.md`,
      },
    };
  }
}

/**
 * スキル名をフォルダ名として安全な形式に変換
 * 非 ASCII だけの名前などは空文字になりうるので、
 * 単独では使わず resolveSkillFolderName 経由で使う。
 */
function sanitizeSkillName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, "-") // スペースをハイフンに
    .replace(/[()[\]{}]/g, "") // 括弧を削除
    .replace(/[^a-z0-9\-_]/g, "-") // 英数字とハイフン、アンダースコア以外をハイフンに
    .replace(/-+/g, "-") // 連続ハイフンを1つに
    .replace(/^-|-$/g, ""); // 先頭・末尾のハイフンを削除
}

const HASHED_SKILL_FOLDER_PREFIX = "skill-";

/**
 * インストール先フォルダ名を決める。
 *
 * `sanitizeSkillName` は日本語だけの名前や記号だけの名前で空文字を返すため、
 * そのまま join するとスキルルート自身を指してしまい、
 * 失敗時の後片付けでルートごと削除されうる。空にならない名前を必ず返す。
 */
export function resolveSkillFolderName(skill: {
  name: string;
  source?: string;
  path?: string;
}): string {
  const fromName = sanitizeSkillName(skill.name || "");
  if (isSafePathSegment(fromName)) {
    return fromName;
  }

  const remoteSegments = (skill.path || "").split(/[\\/]/).filter(Boolean);
  const fromRemotePath = sanitizeSkillName(remoteSegments.at(-1) || "");
  if (isSafePathSegment(fromRemotePath)) {
    return fromRemotePath;
  }

  const identity = [
    skill.source || FALLBACK_LOCAL_SOURCE,
    skill.path || "",
    skill.name || "",
  ]
    .map((part) => `${part.length}:${part}`)
    .join("|");
  const digest = createHash("sha256")
    .update(identity, "utf8")
    .digest("hex")
    .slice(0, 16);
  return `${HASHED_SKILL_FOLDER_PREFIX}${digest}`;
}

function normalizeRemoteSkillPath(skillPath: string): string {
  return skillPath.replace(/^\/+/, "").replace(/\/+$/, "");
}

function normalizeGitHubRepoRef(url: string | undefined): string | undefined {
  if (!url) {
    return undefined;
  }

  const normalizedUrl = url.trim();
  const repoMatch = normalizedUrl.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
  if (repoMatch) {
    return `${repoMatch[1]}/${repoMatch[2].replace(/\.git$/i, "")}`.toLowerCase();
  }

  const rawMatch = normalizedUrl.match(
    /raw\.githubusercontent\.com\/([^/]+)\/([^/]+)/i,
  );
  if (rawMatch) {
    return `${rawMatch[1]}/${rawMatch[2].replace(/\.git$/i, "")}`.toLowerCase();
  }

  return undefined;
}

function inferInstalledSkillSourceId(
  skill: Skill,
  source: Source | undefined,
  sources: Source[],
  downloadTarget:
    | { owner: string; repo: string; branch: string; remotePath: string }
    | undefined,
): string {
  if (source?.id) {
    return source.id;
  }

  if (downloadTarget) {
    const repoRef =
      `${downloadTarget.owner}/${downloadTarget.repo}`.toLowerCase();
    const matchedSource = sources.find(
      (candidate) => normalizeGitHubRepoRef(candidate.url) === repoRef,
    );
    if (matchedSource?.id) {
      return matchedSource.id;
    }
  }

  return normalizeInstalledSkillSource(
    skill.source,
    downloadTarget?.remotePath || skill.path,
  );
}

function buildGitHubPathSuffixCandidates(skillPath: string): string[] {
  if (skillPath.endsWith(".md")) {
    return [skillPath];
  }

  return [`${skillPath}/SKILL.md`, skillPath];
}

/** URL 内の %23 などは実パスへ戻してから、skill の path と照合する */
function decodeUrlPath(value: string): string {
  return value
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

function parseGitHubSkillReference(
  url: string | undefined,
  skillPath: string,
): { owner: string; repo: string; branch: string } | undefined {
  if (!url) {
    return undefined;
  }

  const normalizedSkillPath = normalizeRemoteSkillPath(skillPath);
  if (!normalizedSkillPath) {
    return undefined;
  }

  const pathCandidates = buildGitHubPathSuffixCandidates(normalizedSkillPath);
  const gitHubMatch = url.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree)\/(.+)$/,
  );
  if (gitHubMatch) {
    const [, owner, repo] = gitHubMatch;
    const branchAndPath = decodeUrlPath(gitHubMatch[3]);
    for (const candidate of pathCandidates) {
      if (branchAndPath.endsWith(`/${candidate}`)) {
        const branch = branchAndPath.slice(
          0,
          branchAndPath.length - candidate.length - 1,
        );
        if (branch) {
          return {
            owner,
            repo: repo.replace(/\.git$/, ""),
            branch,
          };
        }
      }
    }
  }

  const rawMatch = url.match(
    /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(.+)$/,
  );
  if (!rawMatch) {
    return undefined;
  }

  const [, owner, repo] = rawMatch;
  const branchAndPath = decodeUrlPath(rawMatch[3]);
  for (const candidate of pathCandidates) {
    if (branchAndPath.endsWith(`/${candidate}`)) {
      const branch = branchAndPath.slice(
        0,
        branchAndPath.length - candidate.length - 1,
      );
      if (branch) {
        return {
          owner,
          repo: repo.replace(/\.git$/, ""),
          branch,
        };
      }
    }
  }

  return undefined;
}

export async function resolveSkillDownloadTarget(
  skill: Skill,
  source: Source | undefined,
  token?: string,
  signal?: AbortSignal,
): Promise<SkillDownloadTarget | undefined> {
  const remotePath = normalizeRemoteSkillPath(skill.path || "");
  if (!remotePath) {
    return undefined;
  }

  // `..` はパーセントエンコードしても URL 正規化で親セグメントへ戻り、
  // raw URL の owner / repo / branch を踏み越えて別リポジトリを取得できる
  if (!isSafeRemoteRepoPath(remotePath)) {
    console.warn(
      `[Skill Ninja] Refusing unsafe remote path: ${JSON.stringify(remotePath)}`,
    );
    return undefined;
  }

  if (source) {
    const match = source.url.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (match) {
      const [, owner, repo] = match;
      const branch = await getSourceBranch(source, token, skill.path, signal);
      return {
        owner,
        repo: repo.replace(/\.git$/, ""),
        branch,
        remotePath,
      };
    }
  }

  const parsed =
    parseGitHubSkillReference(skill.rawUrl, remotePath) ||
    parseGitHubSkillReference(skill.url, remotePath);
  if (!parsed) {
    return undefined;
  }

  return {
    ...parsed,
    remotePath,
  };
}

/**
 * インストールをインストールする
 * GitHub からスキルファイルをダウンロードしてワークスペースに配置
 */
export type SkillInstallStatus = "ok" | "partial" | "incomplete";

export interface SkillInstallResult {
  status: SkillInstallStatus;
  name: string;
  errors: string[];
  /** リトライ可否を判定するための構造化失敗一覧 */
  failures: SkillInstallFailure[];
  /**
   * 安全でない名前などで意図的に除外したリモートエントリ。
   * 転送失敗ではないので status を partial へ降格させないが、
   * 敵対的な配布元を無言で clean install に見せないため別途通知する。
   */
  skippedUnsafeEntries?: string[];
  /** 実際に書き込んだスキルルート（fsPath）。呼び出し側が再計算しないための SSOT。 */
  installedRoot: string;
  /** スキルルート直下の実フォルダ名。skill.name とは一致しないことがある。 */
  installedPath: string;
}

/**
 * Thrown when only placeholder content could be written, so callers that count
 * exceptions as failures never report an incomplete install as success.
 */
export class SkillInstallIncompleteError extends Error {
  constructor(
    public readonly skillName: string,
    public readonly errors: string[],
    public readonly failures: SkillInstallFailure[] = [],
  ) {
    super(`Skill install incomplete: ${skillName}`);
    this.name = "SkillInstallIncompleteError";
  }
}

/**
 * Thrown when the install folder is already owned by a different source, so a
 * same-named skill from another repository never silently overwrites it.
 */
export class SkillInstallTargetConflictError extends Error {
  constructor(
    public readonly skillName: string,
    public readonly folderName: string,
    public readonly existingSource: string,
    public readonly incomingSource: string,
  ) {
    super(
      messages.installTargetConflictBlocked(
        folderName,
        existingSource,
        incomingSource,
      ),
    );
    this.name = "SkillInstallTargetConflictError";
  }
}

async function readInstallTargetOwner(
  skillPath: vscode.Uri,
): Promise<{ exists: boolean; owner?: string }> {
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(skillPath);
  } catch (error) {
    // 不在以外の読み取り失敗（権限、provider 障害）を空き扱いしない
    if (!isFileNotFoundError(error)) {
      return { exists: true };
    }
    return { exists: false };
  }

  // 空フォルダは失敗した試行の残骸なので占有扱いしない
  if (entries.length === 0) {
    return { exists: false };
  }

  try {
    const raw = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(skillPath, ".skill-meta.json"),
    );
    const meta = JSON.parse(Buffer.from(raw).toString("utf-8")) as {
      source?: unknown;
      remotePath?: unknown;
    };
    return {
      exists: true,
      owner: normalizeInstalledSkillSource(
        typeof meta.source === "string" ? meta.source : undefined,
        typeof meta.remotePath === "string" ? meta.remotePath : undefined,
      ),
    };
  } catch {
    return { exists: true };
  }
}

/**
 * インストール先が別ソースのスキルに占有されていないか確認する。
 * 同名スキルは別リポジトリにも存在しうるため、所有者が違うときや
 * 所有者を確認できないときは、明示的な上書き同意なしに書き込まない。
 * 同意された場合だけ、呼び出し側へ既存フォルダの削除を指示する。
 */
async function ensureInstallTargetAvailable(
  skillPath: vscode.Uri,
  skill: Skill,
  folderName: string,
  incomingOwner: string,
  interactive: boolean,
  sources: Source[] = [],
): Promise<{ replaceExisting: boolean; existedBefore: boolean }> {
  const existing = await readInstallTargetOwner(skillPath);
  if (!existing.exists) {
    return { replaceExisting: false, existedBefore: false };
  }

  if (existing.owner?.toLowerCase() === incomingOwner.toLowerCase()) {
    return { replaceExisting: false, existedBefore: true };
  }

  const describeOwner = (ownerId: string): string =>
    sources.find((entry) => entry.id === ownerId)?.name || ownerId;
  const existingOwnerLabel = existing.owner
    ? describeOwner(existing.owner)
    : messages.installTargetUnknownOwner();
  const incomingOwnerLabel = describeOwner(incomingOwner);

  if (interactive) {
    const overwrite = messages.installTargetConflictOverwrite();
    const choice = await vscode.window.showWarningMessage(
      messages.installTargetConflictPrompt(
        folderName,
        existingOwnerLabel,
        incomingOwnerLabel,
      ),
      { modal: true },
      messages.actionKeepCurrent(),
      overwrite,
    );
    if (choice === overwrite) {
      // 既存コピーはごみ箱へ送ってから作り直すので、以後の後片付けは新規分だけ
      return { replaceExisting: true, existedBefore: false };
    }
  }

  throw new SkillInstallTargetConflictError(
    skill.name,
    folderName,
    existingOwnerLabel,
    incomingOwnerLabel,
  );
}

const activeSkillUpdates = new Set<string>();

async function acquireSkillWrite(targetPath: string): Promise<() => void> {
  const lockPath = await canonicalPath(targetPath);
  for (const active of activeSkillUpdates) {
    if (
      isContainedPath(active, lockPath) ||
      isContainedPath(lockPath, active)
    ) {
      throw new SkillFolderBusyError();
    }
  }
  activeSkillUpdates.add(lockPath);
  return () => activeSkillUpdates.delete(lockPath);
}

export class SkillUpdateConflictError extends Error {
  constructor() {
    super("The installed skill changed or has unsaved edits; update cancelled");
  }
}

export class SkillUpdateNestedSkillError extends Error {
  constructor(readonly reason: "independent" | "unverified" | "modified") {
    super("Nested skill ownership could not be verified");
  }
}

const SNAPSHOT_MAX_HASHED_FILE_BYTES = 10 * 1024 * 1024;
const SNAPSHOT_MAX_HASHED_TOTAL_BYTES = 128 * 1024 * 1024;
const SNAPSHOT_MAX_ENTRIES = 100_000;
const SKILL_META_FILE_NAME = ".skill-meta.json";

/**
 * スキルフォルダの内容を 1 つのダイジェストにする。
 * 大きいファイルや項目数の上限を超えたファイルはサイズと更新時刻で比べる。
 * ignoreMetadata は、更新中にユーザーが編集し得る .skill-meta.json を内容比較から外す。
 */
export async function snapshotSkillDirectory(
  root: string,
  checkCancelled: () => void,
  options?: { ignoreMetadata?: boolean },
): Promise<string> {
  const hash = createHash("sha256");
  let hashedBytes = 0;
  let count = 0;

  async function visit(relative: string): Promise<void> {
    checkCancelled();
    if (options?.ignoreMetadata && relative === SKILL_META_FILE_NAME) {
      return;
    }
    const absolute = path.join(root, relative);
    const stat = await fs.lstat(absolute);
    const entryLimitExceeded = ++count > SNAPSHOT_MAX_ENTRIES;
    if (!stat.isDirectory() && !stat.isFile()) {
      throw new Error("Cannot safely compare this skill directory");
    }
    const name = relative.split(path.sep).join("/");
    if (stat.isDirectory()) {
      hash.update(JSON.stringify([name, "directory"]));
      for (const child of (await fs.readdir(absolute)).sort()) {
        await visit(path.join(relative, child));
      }
      return;
    }
    if (entryLimitExceeded) {
      hash.update(
        JSON.stringify([name, "metadata-only", stat.size, stat.mtimeMs]),
      );
      return;
    }
    if (
      stat.size > SNAPSHOT_MAX_HASHED_FILE_BYTES ||
      hashedBytes + stat.size > SNAPSHOT_MAX_HASHED_TOTAL_BYTES
    ) {
      hash.update(
        JSON.stringify([name, "large-file", stat.size, stat.mtimeMs]),
      );
      return;
    }
    const content = createHash("sha256");
    let bytes = 0;
    for await (const chunk of createReadStream(absolute)) {
      checkCancelled();
      bytes += chunk.length;
      content.update(chunk);
    }
    hashedBytes += bytes;
    const current = await fs.lstat(absolute);
    if (
      !current.isFile() ||
      bytes !== stat.size ||
      current.size !== stat.size ||
      current.mtimeMs !== stat.mtimeMs
    ) {
      throw new SkillUpdateConflictError();
    }
    hash.update(JSON.stringify([name, "file", content.digest("hex")]));
  }

  await visit("");
  return hash.digest("hex");
}

export async function installSkillUpdate(
  skill: Skill,
  workspaceUri: vscode.Uri,
  context: vscode.ExtensionContext,
  root: SkillRoot,
  meta: SkillMeta,
  revision: SkillSourceRevision,
  options?: {
    signal?: AbortSignal;
    isCancelled?: () => boolean;
    /**
     * 出所が未記録の配置への初回関連付け、または明示承認済みの source 切り替え。
     * 既存の所有者検証の代わりに、取得先リポジトリ・パスの整合だけを検証する。
     */
    rebind?: boolean;
    confirmReplace?: () => Promise<boolean>;
    /** 入れ替える直前に呼ばれる。例外を投げると、元のフォルダに触れずに中止する */
    beforeSwap?: (staged: vscode.Uri) => Promise<void>;
    /** 編集を確認した時点の内容（メタデータを除く）。違っていれば置き換えない */
    expectedSnapshot?: string;
  },
): Promise<SkillInstallResult> {
  const rebind = options?.rebind === true;
  const checkCancelled = () => {
    if (options?.signal?.aborted || options?.isCancelled?.()) {
      throw cancellationError();
    }
  };
  const cancellationError = () =>
    Object.assign(new Error("Skill update cancelled"), { name: "AbortError" });
  checkCancelled();
  if (!root.isManaged || root.isReadOnly || root.rootUri.scheme !== "file") {
    throw new Error("Skill update requires a writable local managed root");
  }
  if (!meta.relativePath || /^[\\/]/.test(meta.relativePath)) {
    throw new Error("Skill update requires a trusted installed path");
  }
  const destination = resolveManagedSkillDirUri(
    root.rootUri,
    meta.relativePath,
  );
  const assertContained = (target: vscode.Uri) => {
    if (!isRealPathStrictlyInside(root.rootUri.fsPath, target.fsPath)) {
      throw new Error("Unsafe skill update destination");
    }
  };
  assertContained(destination);
  await assertNoSkillUpdateRecovery(context, destination.fsPath);
  const lockPath = realpathSync.native(destination.fsPath);
  // 移動後は junction などの別名パスを解決できないので、中を指す文書は見つけた時点で覚える
  const openedInside = new Set<vscode.TextDocument>();
  const assertNoUnsavedEdits = () => {
    for (const document of vscode.workspace.textDocuments ?? []) {
      const { scheme, fsPath } = document.uri;
      if (
        scheme === "file" &&
        (isOpenedInside(destination.fsPath, fsPath) ||
          isContainedPath(lockPath, fsPath))
      ) {
        openedInside.add(document);
      }
    }
    if ([...openedInside].some(({ isDirty }) => isDirty)) {
      throw new SkillUpdateConflictError();
    }
  };
  const releaseWrite = await acquireSkillWrite(lockPath);
  let transaction: vscode.Uri | undefined;
  let retainBackup = false;
  let recovery: SkillUpdateRecoveryRecord | undefined;
  try {
    const identity = (value: Pick<SkillMeta, "source" | "remotePath">) =>
      normalizeInstalledSkillSource(
        value.source,
        value.remotePath,
      ).toLowerCase();
    const remotePath = normalizeRemoteSkillPath(revision.remotePath);
    const index = await loadSkillIndex(context);
    const source = index.sources.find(
      (entry: Source) => entry.id === skill.source,
    );
    const repoRef = source
      ? normalizeGitHubRepoRef(source.url)
      : normalizeGitHubRepoRef(skill.rawUrl) ||
        normalizeGitHubRepoRef(skill.url);
    const ownershipChanged = rebind
      ? normalizeRemoteSkillPath(skill.path || "") !== remotePath ||
        repoRef !== `${revision.owner}/${revision.repo}`.toLowerCase() ||
        (revision.kind === "blob") !== /\.md$/i.test(remotePath)
      : identity(meta) !==
          identity({ source: skill.source, remotePath: skill.path }) ||
        !meta.remotePath ||
        normalizeRemoteSkillPath(meta.remotePath) !== remotePath ||
        normalizeRemoteSkillPath(skill.path || "") !== remotePath ||
        repoRef !== `${revision.owner}/${revision.repo}`.toLowerCase() ||
        (revision.kind === "blob") !== /\.md$/i.test(remotePath) ||
        (meta.sourceRevision &&
          (`${meta.sourceRevision.owner}/${meta.sourceRevision.repo}`.toLowerCase() !==
            repoRef ||
            normalizeRemoteSkillPath(meta.sourceRevision.remotePath) !==
              remotePath ||
            meta.sourceRevision.ref !== revision.ref));
    if (ownershipChanged) {
      throw new Error("Skill update source ownership changed");
    }
    const readCurrent = async (): Promise<{
      metadata: SkillMeta;
      rawMetadata?: Buffer;
    }> => {
      assertContained(destination);
      if (
        (await vscode.workspace.fs.stat(destination)).type &
        vscode.FileType.SymbolicLink
      ) {
        throw new Error("Skill update cannot replace symbolic links");
      }
      let rawMetadata: Buffer;
      try {
        rawMetadata = Buffer.from(
          await vscode.workspace.fs.readFile(
            vscode.Uri.joinPath(destination, ".skill-meta.json"),
          ),
        );
      } catch (error) {
        if (rebind && isFileNotFoundError(error)) {
          return { metadata: meta };
        }
        throw error;
      }
      const current = JSON.parse(rawMetadata.toString("utf-8")) as SkillMeta;
      if (!current || typeof current !== "object" || Array.isArray(current)) {
        throw new Error("Skill update metadata is invalid");
      }
      if (rebind) {
        // メタが無い配置は、無いままであることを確認する。あるなら計画時と同じ出所のままか確認する。
        if (
          identity(current) !== identity(meta) ||
          normalizeRemoteSkillPath(current.remotePath ?? "") !==
            normalizeRemoteSkillPath(meta.remotePath ?? "")
        ) {
          throw new Error("Skill update source ownership changed");
        }
      } else if (
        current.name !== meta.name ||
        identity(current) !== identity(meta) ||
        !current.remotePath ||
        normalizeRemoteSkillPath(current.remotePath) !== remotePath ||
        current.installedAt !== meta.installedAt ||
        JSON.stringify(current.sourceRevision) !==
          JSON.stringify(meta.sourceRevision)
      ) {
        throw new Error("Skill update source ownership changed");
      }
      return { metadata: current, rawMetadata };
    };
    assertNoUnsavedEdits();
    const contentSnapshot = (directory: string, cancelled = checkCancelled) =>
      snapshotSkillDirectory(directory, cancelled, { ignoreMetadata: true });
    const baseline = await contentSnapshot(lockPath);
    if (
      options?.expectedSnapshot !== undefined &&
      baseline !== options.expectedSnapshot
    ) {
      throw new SkillUpdateConflictError();
    }
    const initialMetadata = await readCurrent();
    const verifyNestedSkills = async (
      directory: vscode.Uri,
      sourceRevision: SkillSourceRevision | undefined,
      preserveNestedEdits = false,
    ): Promise<string[]> => {
      const nested: string[] = [];
      const localFiles: string[] = [];
      const visit = async (current: vscode.Uri): Promise<void> => {
        checkCancelled();
        const entries = await vscode.workspace.fs.readDirectory(current);
        if (
          current.fsPath !== directory.fsPath &&
          entries.some(([name]) => name.toLowerCase() === SKILL_META_FILE_NAME)
        ) {
          throw new SkillUpdateNestedSkillError("independent");
        }
        for (const [name, type] of entries) {
          if (type & vscode.FileType.SymbolicLink) {
            throw new Error("Skill update cannot replace symbolic links");
          }
          if (
            current.fsPath !== directory.fsPath &&
            name.toLowerCase() === "skill.md"
          ) {
            nested.push(
              path
                .relative(directory.fsPath, path.join(current.fsPath, name))
                .split(path.sep)
                .join("/"),
            );
          }
          if (type & vscode.FileType.File) {
            localFiles.push(
              path.relative(directory.fsPath, path.join(current.fsPath, name))
                .split(path.sep).join("/"),
            );
          }
          if (type & vscode.FileType.Directory) {
            await visit(vscode.Uri.joinPath(current, name));
          }
        }
      };
      await visit(directory);
      if (!nested.length) return [];
      if (!sourceRevision) {
        throw new SkillUpdateNestedSkillError("unverified");
      }
      const remote = await readSkillRemoteFiles(
        sourceRevision,
        await getGitHubToken(),
        options?.signal,
      );
      checkCancelled();
      if (remote.truncated) {
        throw new SkillUpdateNestedSkillError("unverified");
      }
      if (nested.some((file) => !remote.files.has(file))) {
        throw new SkillUpdateNestedSkillError("independent");
      }
      if (preserveNestedEdits) {
        const prefixes = nested.map((file) => file.slice(0, -"SKILL.md".length));
        for (const file of localFiles) {
          if (!prefixes.some((prefix) => file.startsWith(prefix))) continue;
          const remoteSha = remote.files.get(file);
          if (!remoteSha) throw new SkillUpdateNestedSkillError("modified");
          const absolute = path.join(directory.fsPath, ...file.split("/"));
          const before = await fs.stat(absolute);
          const hash = createHash("sha1").update(`blob ${before.size}\0`);
          for await (const chunk of createReadStream(absolute)) {
            checkCancelled();
            hash.update(chunk);
          }
          const after = await fs.stat(absolute);
          if (
            before.size !== after.size ||
            before.mtimeMs !== after.mtimeMs ||
            hash.digest("hex") !== remoteSha
          ) {
            throw new SkillUpdateNestedSkillError("modified");
          }
        }
      }
      return nested;
    };
    for (
      let parent = vscode.Uri.file(path.dirname(destination.fsPath));
      isStrictlyInsidePath(root.rootUri.fsPath, parent.fsPath);
      parent = vscode.Uri.file(path.dirname(parent.fsPath))
    ) {
      const entries = await vscode.workspace.fs.readDirectory(parent);
      if (entries.some(([name]) => name.toLowerCase() === "skill.md")) {
        throw new Error("Skill update overlaps another installed skill");
      }
    }
    checkCancelled();
    if (options?.confirmReplace && !(await options.confirmReplace())) {
      throw cancellationError();
    }
    checkCancelled();
    await verifyNestedSkills(destination, meta.sourceRevision, true);
    transaction = vscode.Uri.joinPath(
      root.rootUri,
      `.skill-update-${randomUUID()}`,
    );
    assertContained(transaction);
    const stageRoot = vscode.Uri.joinPath(transaction, "stage");
    const backup = vscode.Uri.joinPath(transaction, "backup");
    await vscode.workspace.fs.createDirectory(stageRoot);
    const result = await installSkill(
      skill,
      workspaceUri,
      context,
      {
        ...root,
        rootUri: stageRoot,
        rootPath: stageRoot.fsPath,
      },
      {
        interactive: false,
        allowRetry: false,
        signal: options?.signal,
        isCancelled: () =>
          Boolean(options?.signal?.aborted || options?.isCancelled?.()),
        downloadTarget: {
          owner: revision.owner,
          repo: revision.repo,
          branch: revision.commitSha,
          remotePath,
        },
        sourceRevision: revision,
        staging: true,
      },
    );
    checkCancelled();
    if (result.status !== "ok" || result.skippedUnsafeEntries?.length) {
      throw new SkillInstallIncompleteError(
        skill.name,
        result.errors,
        result.failures,
      );
    }
    const staged = resolveManagedSkillDirUri(stageRoot, result.installedPath);
    if (!(await hasRealSkillMd(staged, skill))) {
      throw new SkillInstallIncompleteError(skill.name, [
        "Skill update has no complete content",
      ]);
    }
    const bundledSkillPaths = await verifyNestedSkills(staged, revision);
    const stagedMetaUri = vscode.Uri.joinPath(staged, ".skill-meta.json");
    // index の翻訳。2 回目の書き込みで、1 回目に引き継いだ値を index の値と取り違えない
    let indexDescriptionJa: string | undefined | null = null;
    const relativePath = resolveTrustedRelativePath(root.rootUri, destination)!;
    // ダウンロード中や確認中に行われた説明の編集・登録の切り替えを、入れ替え直前にも引き継ぐ
    const writeStagedMeta = async (): Promise<Buffer | undefined> => {
      const current = await readCurrent();
      if (
        (current.rawMetadata === undefined) !==
        (initialMetadata.rawMetadata === undefined)
      ) {
        throw new SkillUpdateConflictError();
      }
      const stagedMeta = JSON.parse(
        Buffer.from(await vscode.workspace.fs.readFile(stagedMetaUri)).toString(
          "utf-8",
        ),
      ) as SkillMeta;
      if (indexDescriptionJa === null) {
        indexDescriptionJa = stagedMeta.description_ja;
      }
      await vscode.workspace.fs.writeFile(
        stagedMetaUri,
        Buffer.from(
          JSON.stringify(
            {
              ...stagedMeta,
              customWhenToUse: current.metadata.customWhenToUse,
              registrationDisabled: current.metadata.registrationDisabled,
              // index に翻訳が無いときは、入っている最新の翻訳を引き継ぐ
              description_ja:
                indexDescriptionJa || current.metadata.description_ja,
              sourceRevision: { ...revision, remotePath },
              bundledSkillPaths,
              relativePath,
              ...derivePackageMetadata(skill.name, remotePath, relativePath),
            },
            null,
            2,
          ),
          "utf-8",
        ),
      );
      return current.rawMetadata;
    };
    await writeStagedMeta();
    checkCancelled();
    assertContained(staged);
    assertContained(backup);
    await options?.beforeSwap?.(staged);
    const merged = await writeStagedMeta();
    const workspaceUris = new Map<string, vscode.Uri>();
    workspaceUris.set(workspaceUri.toString(), workspaceUri);
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      workspaceUris.set(folder.uri.toString(), folder.uri);
    }
    const scannedRoots = (
      await Promise.all(
        [...workspaceUris.values()].map((uri) => getManagedSkillRoots(uri)),
      )
    )
      .flat()
      .filter((candidate) => candidate.rootUri.scheme === "file")
      .map((candidate) => candidate.rootUri.fsPath);
    if (vscode.env?.appRoot) {
      scannedRoots.push(vscode.env.appRoot);
    }
    for (const extension of vscode.extensions?.all ?? []) {
      if (extension.extensionUri.scheme === "file") {
        scannedRoots.push(extension.extensionUri.fsPath);
      }
    }
    const stagedSnapshot = await snapshotSkillDirectory(
      staged.fsPath,
      checkCancelled,
    );
    // 取得と検証はここまで。入れ替えの間だけ共有ロックを持つ
    const swap = async (
      backup: vscode.Uri,
      assertOwned: () => Promise<void>,
    ): Promise<SkillInstallResult> => {
      if ((await contentSnapshot(destination.fsPath)) !== baseline) {
        throw new SkillUpdateConflictError();
      }
      assertNoUnsavedEdits();
      checkCancelled();
      recovery = await beginSkillUpdateRecovery(
        context,
        root.rootUri.fsPath,
        destination.fsPath,
        transaction!.fsPath,
        scannedRoots,
      );
      const finishRecovery = async () => {
        if (!recovery) {
          throw new Error("Missing skill update recovery record");
        }
        try {
          // 目印を先に消す。途中で落ちても、記録が残れば確認コマンドで解決できる
          await removeSharedRecoveryMarker(destination.fsPath);
          await finishSkillUpdateRecovery(context, recovery);
          recovery = undefined;
        } catch {
          retainBackup = true;
          throw new SkillUpdateRecoveryRequiredError(backup.fsPath);
        }
      };
      try {
        await writeSharedRecoveryMarker(destination.fsPath, backup.fsPath);
      } catch (error) {
        await finishRecovery();
        throw error;
      }
      try {
        await assertOwned();
        await vscode.workspace.fs.rename(destination, backup, {
          overwrite: false,
        });
      } catch (error) {
        await finishRecovery();
        // rename は途中で止まらないので、ここで失敗しても元のフォルダはそのまま残る
        throw new Error(
          `Skill update could not start: the installed folder could not be moved aside (it may be open in another application or locked). The installed version was not changed. (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      let placed = false;
      try {
        await markSlotEmpty(transaction!.fsPath);
        checkCancelled();
        if ((await contentSnapshot(backup.fsPath)) !== baseline) {
          throw new SkillUpdateConflictError();
        }
        // 直前の読取後にメタデータが変わっていれば、変更を保持して元へ戻す
        let movedMetadata: Buffer | undefined;
        try {
          movedMetadata = Buffer.from(
            await vscode.workspace.fs.readFile(
              vscode.Uri.joinPath(backup, SKILL_META_FILE_NAME),
            ),
          );
        } catch (error) {
          if (!isFileNotFoundError(error)) throw error;
        }
        if (
          merged === undefined
            ? movedMetadata !== undefined
            : movedMetadata === undefined || !merged.equals(movedMetadata)
        ) {
          throw new SkillUpdateConflictError();
        }
        assertNoUnsavedEdits();
        assertContained(destination);
        await assertOwned();
        // 置く前に証拠を消す。消せなければ置かずに元へ戻し、置いた後に残らないようにする
        await fs.rm(path.join(transaction!.fsPath, SKILL_SLOT_EMPTY_FILE), {
          force: true,
        });
        await vscode.workspace.fs.rename(staged, destination, {
          overwrite: false,
        });
        placed = true;
        if (
          (await snapshotSkillDirectory(destination.fsPath, checkCancelled)) !==
          stagedSnapshot
        ) {
          throw new SkillUpdateConflictError();
        }
      } catch (error) {
        try {
          await assertOwned();
          assertContained(backup);
          assertContained(destination);
          if (placed) {
            if (
              (await snapshotSkillDirectory(destination.fsPath, () => {})) !==
              stagedSnapshot
            ) {
              throw new SkillUpdateConflictError();
            }
            await vscode.workspace.fs.rename(destination, staged, {
              overwrite: false,
            });
          }
          await vscode.workspace.fs.rename(backup, destination, {
            overwrite: false,
          });
        } catch {
          retainBackup = true;
          throw new SkillUpdateRecoveryRequiredError(backup.fsPath);
        }
        await finishRecovery();
        if (
          error instanceof SkillUpdateConflictError ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          throw error;
        }
        throw new Error(
          "Skill update switch failed; the original was restored",
        );
      }
      await finishRecovery();
      return {
        ...result,
        installedRoot: root.rootUri.fsPath,
        installedPath: relativePath,
      };
    };
    return await withSkillFolderLock(destination.fsPath, (lease) =>
      swap(backup, () => lease.assertStillOwned()),
    );
  } finally {
    if (recovery) {
      retainBackup = true;
      releaseSkillUpdateRecovery(recovery);
    }
    if (transaction && !retainBackup) {
      try {
        await deleteSkillDirectory(root.rootUri, transaction);
      } catch {
        console.warn(
          "[Skill Ninja] Skill update temporary cleanup failed; retained files require cleanup",
        );
      }
    }
    releaseWrite();
    await synchronizeSkillGitignore(root.rootUri, vscode.workspace);
  }
}

type SkillInstallOptions = {
  allowRetry?: boolean;
  interactive?: boolean;
  isCancelled?: () => boolean;
  signal?: AbortSignal;
  downloadTarget?: SkillDownloadTarget;
  sourceRevision?: SkillSourceRevision;
  resolveSourceRevision?: ReturnType<typeof createSkillRevisionResolver>;
  /** 作業フォルダへの取得。入れ替える側でロックする */
  staging?: boolean;
};

export class SkillTargetOccupiedError extends Error {}

/** 古いコピーはごみ箱に移したが、取得済みの新しい版を置けなかった */
export class SkillReinstallPlaceError extends Error {
  constructor(readonly stagedPath: string) {
    super(messages.reinstallPlaceFailed(stagedPath));
  }
}

/** 利用者が書いた説明と登録状態を引き継ぎ、置き場所に合わせたメタデータにする */
async function carryUserSkillMeta(
  staged: vscode.Uri,
  preserved: Partial<
    Pick<SkillMeta, "customWhenToUse" | "registrationDisabled">
  >,
  placed?: { skillName: string; relativePath: string },
): Promise<void> {
  if (
    !placed &&
    preserved.customWhenToUse === undefined &&
    !preserved.registrationDisabled
  ) {
    return;
  }
  const metaUri = vscode.Uri.joinPath(staged, SKILL_META_FILE_NAME);
  const meta = JSON.parse(
    Buffer.from(await vscode.workspace.fs.readFile(metaUri)).toString("utf-8"),
  ) as SkillMeta;
  await vscode.workspace.fs.writeFile(
    metaUri,
    Buffer.from(
      JSON.stringify(
        {
          ...meta,
          customWhenToUse: preserved.customWhenToUse,
          registrationDisabled: preserved.registrationDisabled,
          ...(placed
            ? {
                relativePath: placed.relativePath,
                ...derivePackageMetadata(
                  placed.skillName,
                  meta.remotePath ?? "",
                  placed.relativePath,
                ),
              }
            : {}),
        },
        null,
        2,
      ),
      "utf-8",
    ),
  );
}

/**
 * 入れ直し。作業フォルダへ取得して中身を確かめるまで古いコピーに触れない。
 * そろったらロックを持ち、古いコピーをごみ箱へ移してから同じ場所へ新しい版を置く
 */
export async function reinstallSkillStaged(
  skill: Skill,
  workspaceUri: vscode.Uri,
  context: vscode.ExtensionContext,
  root: SkillRoot,
  relativePath: string,
  options: Pick<
    SkillInstallOptions,
    "signal" | "isCancelled" | "resolveSourceRevision"
  > & { expectedSnapshot?: string } = {},
): Promise<SkillInstallResult> {
  const destination = resolveManagedSkillDirUri(root.rootUri, relativePath);
  if (!isRealPathStrictlyInside(root.rootUri.fsPath, destination.fsPath)) {
    throw new Error("Unsafe skill reinstall destination");
  }
  const exists = (uri: vscode.Uri) =>
    vscode.workspace.fs.stat(uri).then(
      () => true,
      (error) => {
        if (isFileNotFoundError(error)) {
          return false;
        }
        throw error;
      },
    );
  const throwIfCancelled = () => {
    if (options.signal?.aborted || options.isCancelled?.()) {
      throw Object.assign(new Error("Skill reinstall cancelled"), {
        name: "AbortError",
      });
    }
  };
  await assertNoSkillUpdateRecovery(context, destination.fsPath);
  const releaseWrite = await acquireSkillWrite(destination.fsPath);
  // 更新の作業フォルダと同じ名前にして、スキャンと Gitignore の対象外にする
  const transaction = vscode.Uri.joinPath(
    root.rootUri,
    `.skill-update-${randomUUID()}`,
  );
  const stageRoot = vscode.Uri.joinPath(transaction, "stage");
  // 復旧記録と同じ場所に置くと、中断しても確認コマンドから配置できる
  const backup = vscode.Uri.joinPath(transaction, "backup");
  let keepStaged = false;
  try {
    const approved =
      options.expectedSnapshot ??
      (await snapshotSkillForReinstall(destination.fsPath));
    await vscode.workspace.fs.createDirectory(stageRoot);
    const result = await installSkill(
      skill,
      workspaceUri,
      context,
      { ...root, rootUri: stageRoot, rootPath: stageRoot.fsPath },
      {
        signal: options.signal,
        isCancelled: options.isCancelled,
        resolveSourceRevision: options.resolveSourceRevision,
        interactive: false,
        staging: true,
      },
    );
    const staged = resolveManagedSkillDirUri(stageRoot, result.installedPath);
    if (result.status !== "ok" || !(await hasRealSkillMd(staged, skill))) {
      throw new SkillInstallIncompleteError(
        skill.name,
        result.errors,
        result.failures,
      );
    }
    const place = async (
      assertOwned: () => Promise<void>,
    ): Promise<SkillInstallResult> => {
      // 引き継いだ後に「使いどころ」などが保存されたら、置き換えない
      const readMeta = () =>
        vscode.workspace.fs
          .readFile(vscode.Uri.joinPath(destination, SKILL_META_FILE_NAME))
          .then(
            (bytes) => Buffer.from(bytes).toString("utf-8"),
            (error) => {
              if (isFileNotFoundError(error)) {
                return "";
              }
              throw error;
            },
          );
      let copiedMeta: string | undefined;
      // 承認した後に変わった、または編集中のコピーは置き換えない
      const assertUnchanged = async () => {
        const unchanged =
          (await snapshotSkillForReinstall(destination.fsPath)) === approved &&
          (copiedMeta === undefined || (await readMeta()) === copiedMeta);
        // 走査中の取り消しや入力も拾えるように、同期の確認は走査の後にする
        throwIfCancelled();
        if (
          !unchanged ||
          (vscode.workspace.textDocuments ?? []).some(
            (document) =>
              document.isDirty &&
              isOpenedInside(destination.fsPath, document.uri.fsPath),
          )
        ) {
          throw new SkillUpdateConflictError();
        }
      };
      await assertUnchanged();
      copiedMeta = await readMeta();
      let previous: Partial<SkillMeta> = {};
      try {
        previous = JSON.parse(copiedMeta) as SkillMeta;
      } catch {
        // メタデータが読めない壊れたコピーは、引き継ぐものが無い
      }
      const installedPath = resolveTrustedRelativePath(
        root.rootUri,
        destination,
      )!;
      await carryUserSkillMeta(staged, previous, {
        skillName: skill.name,
        relativePath: installedPath,
      });
      let recovery: SkillUpdateRecoveryRecord | undefined;
      const clearRecovery = async () => {
        // 目印を先に消す。途中で落ちても、記録が残れば確認コマンドで解決できる
        await removeSharedRecoveryMarker(destination.fsPath);
        if (recovery) {
          await finishSkillUpdateRecovery(context, recovery);
          recovery = undefined;
        }
      };
      try {
        await fs.rename(staged.fsPath, backup.fsPath);
        if (await exists(destination)) {
          recovery = await beginSkillUpdateRecovery(
            context,
            root.rootUri.fsPath,
            destination.fsPath,
            transaction.fsPath,
            [root.rootUri.fsPath],
          );
          try {
            await writeSharedRecoveryMarker(destination.fsPath, backup.fsPath);
            // 記録を作る間に保存されたものも消さない。確認は削除の直前に置く
            await assertOwned();
            await assertUnchanged();
            await deleteSkillDirectory(root.rootUri, destination, {
              useTrash: true,
            });
            await markSlotEmpty(transaction.fsPath);
          } catch (error) {
            await clearRecovery();
            throw error;
          }
        }
        keepStaged = true;
        try {
          await assertOwned();
          await renameWithRetry(backup.fsPath, destination.fsPath);
        } catch {
          throw new SkillReinstallPlaceError(backup.fsPath);
        }
        keepStaged = false;
        await clearRecovery();
      } finally {
        if (recovery) {
          // 配置できなかった記録は残し、確認コマンドから戻せるようにする
          keepStaged = true;
          releaseSkillUpdateRecovery(recovery);
        }
      }
      return {
        ...result,
        installedRoot: root.rootUri.fsPath,
        installedPath,
      };
    };
    return await withSkillFolderLock(destination.fsPath, (lease) =>
      place(() => lease.assertStillOwned()),
    );
  } finally {
    if (!keepStaged) {
      await fs
        .rm(transaction.fsPath, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 100,
        })
        .catch((error) =>
          console.warn("[Skill Ninja] Reinstall staging cleanup failed", error),
        );
    }
    releaseWrite();
    await synchronizeSkillGitignore(root.rootUri, vscode.workspace);
  }
}

/** 対象を空けたことを残す。書けなければ自動復旧しないだけ */
async function markSlotEmpty(transactionPath: string): Promise<void> {
  await fs
    .writeFile(path.join(transactionPath, SKILL_SLOT_EMPTY_FILE), "")
    .catch(() => undefined);
}

/** 一時的に掴まれたフォルダは少し待って移し直す */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        attempt >= 4 ||
        (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
    }
  }
}

/** 入れ直しを承認した時点の内容。無いフォルダは "missing" とする */
export async function snapshotSkillForReinstall(
  directory: string,
): Promise<string> {
  try {
    await fs.lstat(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "missing";
    }
    throw error;
  }
  return snapshotSkillDirectory(directory, () => {}, { ignoreMetadata: true });
}

/**
 * 不完全な導入は配布元と比べられないので、書いた直後の内容と比べる。
 * 記録が無い（以前の版の導入）コピーは未確認とする
 */
export async function detectIncompleteCopyEdits(
  directory: string,
  baseline: string | undefined,
): Promise<"clean" | "edited" | "unverified"> {
  const current = await snapshotSkillForReinstall(directory).catch(
    () => "unreadable",
  );
  if (current === "missing") {
    return "clean";
  }
  if (!baseline || current === "unreadable") {
    return "unverified";
  }
  return current === baseline ? "clean" : "edited";
}

export async function installSkill(
  skill: Skill,
  workspaceUri: vscode.Uri,
  context: vscode.ExtensionContext,
  targetRoot?: SkillRoot,
  options?: SkillInstallOptions,
): Promise<SkillInstallResult> {
  const root = resolveSkillsRootUri(workspaceUri, targetRoot?.rootUri);
  const target = vscode.Uri.joinPath(root, resolveSkillFolderName(skill));
  const releaseWrite = await acquireSkillWrite(target.fsPath);
  try {
    const install = () =>
      installSkillCore(skill, workspaceUri, context, targetRoot, options);
    return options?.staging || root.scheme !== "file"
      ? await install()
      : await withSkillFolderLock(target.fsPath, install);
  } finally {
    releaseWrite();
  }
}

/**
 * アンインストールしたスキルを入れ直す。別の場所へ取得してから置くので、
 * その間に他で作られたコピーは上書きせず、失敗しても何も残さない
 */
export async function restoreSkill(
  skill: Skill,
  workspaceUri: vscode.Uri,
  context: vscode.ExtensionContext,
  root: SkillRoot,
  pinned: Pick<SkillInstallOptions, "downloadTarget" | "sourceRevision">,
  preserved: Pick<SkillMeta, "customWhenToUse" | "registrationDisabled">,
): Promise<void> {
  const folder = resolveSkillFolderName(skill);
  const destination = vscode.Uri.joinPath(root.rootUri, folder);
  const occupied = () =>
    vscode.workspace.fs.stat(destination).then(
      () => true,
      () => false,
    );
  const releaseWrite = await acquireSkillWrite(destination.fsPath);
  // 更新の作業フォルダと同じ名前にして、スキャンと Gitignore の対象外にする
  const transaction = vscode.Uri.joinPath(
    root.rootUri,
    `.skill-update-${randomUUID()}`,
  );
  try {
    // 失敗した更新の退避が残る場所は、復旧が済むまで埋めない
    await assertNoSkillUpdateRecovery(context, destination.fsPath);
    if (await occupied()) {
      throw new SkillTargetOccupiedError(destination.fsPath);
    }
    await vscode.workspace.fs.createDirectory(transaction);
    const result = await installSkill(
      skill,
      workspaceUri,
      context,
      { ...root, rootUri: transaction, rootPath: transaction.fsPath },
      { ...pinned, interactive: false, allowRetry: false, staging: true },
    );
    if (result.status !== "ok") {
      throw new SkillInstallIncompleteError(
        skill.name,
        result.errors,
        result.failures,
      );
    }
    const staged = vscode.Uri.joinPath(transaction, folder);
    if (
      preserved.customWhenToUse !== undefined ||
      preserved.registrationDisabled
    ) {
      const metaUri = vscode.Uri.joinPath(staged, ".skill-meta.json");
      const meta = JSON.parse(
        Buffer.from(await vscode.workspace.fs.readFile(metaUri)).toString(
          "utf-8",
        ),
      ) as SkillMeta;
      await vscode.workspace.fs.writeFile(
        metaUri,
        Buffer.from(
          JSON.stringify(
            {
              ...meta,
              customWhenToUse: preserved.customWhenToUse,
              registrationDisabled: preserved.registrationDisabled,
            },
            null,
            2,
          ),
          "utf-8",
        ),
      );
    }
    // 中身のあるフォルダへの rename は失敗するので、後から作られたコピーは残る
    await withSkillFolderLock(destination.fsPath, async (lease) => {
      await assertNoSkillUpdateRecovery(context, destination.fsPath);
      if (await occupied()) {
        throw new SkillTargetOccupiedError(destination.fsPath);
      }
      try {
        await lease.assertStillOwned();
        await fs.rename(staged.fsPath, destination.fsPath);
      } catch (error) {
        if (await occupied()) {
          throw new SkillTargetOccupiedError(destination.fsPath);
        }
        throw error;
      }
    });
  } finally {
    // 後片付けの失敗で、復元の成功や書き込みの解放を取り消さない
    await fs
      .rm(transaction.fsPath, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      })
      .catch((error) =>
        console.warn(
          `[Skill Ninja] Failed to remove ${transaction.fsPath}:`,
          error,
        ),
      );
    releaseWrite();
  }
  await synchronizeSkillGitignore(root.rootUri, vscode.workspace);
}

async function installSkillCore(
  skill: Skill,
  workspaceUri: vscode.Uri,
  context: vscode.ExtensionContext,
  targetRoot?: SkillRoot,
  options?: SkillInstallOptions,
): Promise<SkillInstallResult> {
  if (targetRoot && (!targetRoot.isManaged || targetRoot.isReadOnly)) {
    throw new Error(
      `Cannot install into read-only skill root: ${targetRoot.rootPath}`,
    );
  }

  const downloadErrors: string[] = [];
  const downloadFailures: SkillInstallFailure[] = [];
  const skippedUnsafeEntries: string[] = [];
  const downloadedBundledSkillPaths: string[] = [];
  let usedFallback = false;
  const interactive = options?.interactive !== false;

  const recordInstallFailure = (
    message: string,
    kind: SkillInstallFailureKind,
    failurePath?: string,
    resetAt?: string,
  ) => {
    downloadErrors.push(message);
    downloadFailures.push({ message, kind, path: failurePath, resetAt });
  };

  const skillsRootUri = resolveSkillsRootUri(workspaceUri, targetRoot?.rootUri);

  // スキル名をサニタイズしてフォルダ名として使用
  const safeName = resolveSkillFolderName(skill);
  const skillPath = vscode.Uri.joinPath(skillsRootUri, safeName);
  if (
    !isStrictlyInsidePath(skillsRootUri.fsPath, skillPath.fsPath) ||
    !isRealPathStrictlyInside(skillsRootUri.fsPath, skillPath.fsPath)
  ) {
    throw new Error(
      `Refusing to install outside the skill root: ${skillPath.fsPath} (root: ${skillsRootUri.fsPath})`,
    );
  }
  await assertNoSkillUpdateRecovery(context, skillPath.fsPath);

  // 所有者比較をメタデータ書き込み側と一致させるため、
  // index / token / ダウンロード先はフォルダ作成より前に解決する
  const index = await loadSkillIndex(context);
  const source = index.sources.find((s: Source) => s.id === skill.source);
  const token = await getGitHubToken();
  const downloadTarget = options?.downloadTarget
    ? {
        ...options.downloadTarget,
        remotePath: normalizeRemoteSkillPath(options.downloadTarget.remotePath),
        branch:
          options.sourceRevision?.commitSha || options.downloadTarget.branch,
      }
    : await resolveSkillDownloadTarget(skill, source, token, options?.signal);
  if (downloadTarget && !isSafeRemoteRepoPath(downloadTarget.remotePath)) {
    throw new Error("Invalid skill download target");
  }
  let sourceRevision = options?.sourceRevision;
  if (!sourceRevision && downloadTarget && !options?.signal?.aborted) {
    try {
      const resolveRevision =
        options?.resolveSourceRevision ??
        createSkillRevisionResolver(token, options?.signal);
      const resolved = await resolveRevision({ ...downloadTarget });
      if (resolved.ref === downloadTarget.branch) {
        sourceRevision = { ...resolved };
      }
    } catch {
      sourceRevision = undefined;
    }
  }
  if (sourceRevision) {
    const revision = sourceRevision;
    if (
      (options?.sourceRevision && !options.downloadTarget) ||
      !downloadTarget ||
      !/^[a-f0-9]{40}$/i.test(revision.commitSha) ||
      !/^[a-f0-9]{40}$/i.test(revision.contentSha) ||
      !/^[a-z0-9_.-]+$/i.test(revision.owner) ||
      !isSafePathSegment(revision.owner) ||
      !/^[a-z0-9_.-]+$/i.test(revision.repo) ||
      !isSafePathSegment(revision.repo) ||
      downloadTarget.owner.toLowerCase() !== revision.owner.toLowerCase() ||
      downloadTarget.repo.toLowerCase() !== revision.repo.toLowerCase() ||
      downloadTarget.remotePath !==
        normalizeRemoteSkillPath(revision.remotePath) ||
      (revision.kind !== "tree" && revision.kind !== "blob")
    ) {
      throw new Error("Invalid skill source revision");
    }
    downloadTarget.branch = revision.commitSha;
  }
  const normalizedSourceId = inferInstalledSkillSourceId(
    skill,
    source,
    index.sources,
    downloadTarget,
  );

  const { replaceExisting, existedBefore } = await ensureInstallTargetAvailable(
    skillPath,
    skill,
    safeName,
    normalizedSourceId,
    interactive,
    index.sources,
  );
  // 既存フォルダへ上書きインストールする場合、後片付けはユーザーの唯一のコピーを消しうる
  const cleanupUsesTrash = existedBefore;
  if (replaceExisting) {
    // 上書き前の既存コピーが唯一の実体になりうるので、ここだけごみ箱経由にする
    await deleteSkillDirectory(skillsRootUri, skillPath, { useTrash: true });
  }
  await vscode.workspace.fs.createDirectory(skillPath);

  if (!downloadTarget) {
    // ソースがない場合はフォールバック
    usedFallback = true;
    recordInstallFailure(
      `Unable to resolve a download target for ${skill.name}`,
      "unknown",
    );
    await createFallbackSkillMd(skillPath, skill);
  } else {
    const { owner, repo, branch, remotePath } = downloadTarget;

    console.log(`[Skill Ninja] Installing skill: ${skill.name}`);
    console.log(
      `[Skill Ninja] Owner: ${owner}, Repo: ${repo}, Branch: ${branch}`,
    );
    console.log(`[Skill Ninja] Remote path: ${remotePath}`);

    // パスが .md で終わる場合は単独ファイル
    if (/\.md$/i.test(remotePath)) {
      // 単独ファイルをダウンロード → SKILL.md として保存
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeGitRef(branch)}/${encodeRepoPath(remotePath)}`;
      if (options?.isCancelled?.()) {
        // 配布形式によらず、取得を始める前に中断を見る
        recordInstallFailure(
          `Install cancelled before ${remotePath}`,
          "cancelled",
          remotePath,
        );
      } else {
        console.log(`[Skill Ninja] Downloading single file: ${rawUrl}`);
        try {
          const content = await fetchFileBytes(rawUrl, token, options?.signal);
          console.log(`[Skill Ninja] Downloaded ${content.byteLength} bytes`);

          // SKILL.md として保存（メインファイル）
          const skillMdPath = vscode.Uri.joinPath(skillPath, "SKILL.md");
          await vscode.workspace.fs.writeFile(skillMdPath, content);
          console.log(`[Skill Ninja] Saved as SKILL.md`);
        } catch (error) {
          console.error(`[Skill Ninja] Failed to download ${rawUrl}:`, error);
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          const failureKind = classifySkillInstallFailure(error);

          // 404エラーの場合はインストールをキャンセル（フォールバック作らない）
          if (failureKind === "not-found") {
            await handleSkillNotFound(
              skillsRootUri,
              skillPath,
              skill,
              source,
              rawUrl,
              token,
              branch,
              interactive,
              cleanupUsesTrash,
            );
          }

          // その他のエラーは不完全インストールとして記録し、後段でまとめて通知する
          usedFallback = true;
          // errorMsg は既に対象 URL を含むので、ここで重複させない
          recordInstallFailure(errorMsg, failureKind, remotePath);
          await createFallbackSkillMd(skillPath, skill);
        }
      }
    } else {
      // フォルダ全体をダウンロード
      try {
        const result = await downloadDirectory(
          owner,
          repo,
          remotePath,
          skillPath,
          branch,
          token,
          0,
          skillPath,
          options?.isCancelled,
          options?.signal,
          Boolean(sourceRevision),
          downloadedBundledSkillPaths,
        );

        const cancelledDuringDownload = result.failures.some(
          (failure) => failure.kind === "cancelled",
        );

        // SKILL.md がなければ作成
        // 直前の試行が残したプレースホルダーは実体とみなさない
        // 中断後は新しい取得も書き込みも始めない
        if (
          !cancelledDuringDownload &&
          !(await hasRealSkillMd(skillPath, skill))
        ) {
          const primary = await downloadPrimarySkillMd(
            owner,
            repo,
            branch,
            remotePath,
            skillPath,
            token,
            options?.signal,
          );
          if (!primary.ok) {
            usedFallback = true;
            recordInstallFailure(
              primary.failure.message,
              primary.failure.kind,
              primary.failure.path,
            );
            await createFallbackSkillMd(skillPath, skill);
          }
        }

        // サブディレクトリで部分的なエラーがあった場合は部分成功として記録
        if (result.errors.length > 0) {
          console.warn(
            `[Skill Ninja] Partial errors during download:`,
            result.errors,
          );
          downloadErrors.push(...result.errors);
          // 中断は階層ごとに記録されるので 1 件へ畳む
          let keptCancelled = false;
          for (const failure of result.failures) {
            if (failure.kind === "cancelled") {
              if (keptCancelled) {
                continue;
              }
              keptCancelled = true;
            }
            downloadFailures.push(failure);
          }
        }
        skippedUnsafeEntries.push(...result.skippedUnsafeEntries);
      } catch (error) {
        console.error(`[Skill Ninja] Failed to download directory:`, error);
        const errorMsg = error instanceof Error ? error.message : String(error);
        const failureKind = classifySkillInstallFailure(error);

        // 中断後は回復用の取得も始めない
        const primary =
          failureKind === "cancelled"
            ? undefined
            : await downloadPrimarySkillMd(
                owner,
                repo,
                branch,
                remotePath,
                skillPath,
                token,
                options?.signal,
              );
        if (primary?.ok) {
          recordInstallFailure(
            errorMsg,
            failureKind,
            remotePath,
            getErrorResetAt(error),
          );
        } else if (
          failureKind === "not-found" &&
          primary?.failure.kind === "not-found"
        ) {
          const repoTreeUrl = `https://github.com/${owner}/${repo}/tree/${branch}/${encodeRepoPath(remotePath)}`;
          await handleSkillNotFound(
            skillsRootUri,
            skillPath,
            skill,
            source,
            repoTreeUrl,
            token,
            branch,
            interactive,
            cleanupUsesTrash,
          );
        } else {
          // Don't overwrite SKILL.md with fallback if it was already downloaded
          const skillMdExists = await hasRealSkillMd(skillPath, skill);
          recordInstallFailure(errorMsg, failureKind, remotePath);
          if (primary && !primary.ok) {
            recordInstallFailure(
              primary.failure.message,
              primary.failure.kind,
              primary.failure.path,
            );
          }
          if (!skillMdExists) {
            usedFallback = true;
            await createFallbackSkillMd(skillPath, skill);
          } else {
            console.log(
              `[Skill Ninja] SKILL.md already exists, skipping fallback creation`,
            );
          }
        }
      }
    }
  }

  // メタデータを保存（description などを後で取得できるように）
  // 表示言語に関係なく、インストールした SKILL.md の説明を使う（無ければ index の値）
  const description =
    (await extractDescriptionFromSkillMd(
      vscode.Uri.joinPath(skillPath, "SKILL.md"),
    )) || skill.description;

  // 中断で SKILL.md すら無いフォルダは走査に載らず修復対象から消えるので、
  // プレースホルダーだけ置いて「不完全」として見つかる状態にする
  if (
    downloadFailures.some((failure) => failure.kind === "cancelled") &&
    !(await hasRealSkillMd(skillPath, skill))
  ) {
    usedFallback = true;
    await createFallbackSkillMd(skillPath, skill);
  }

  // "When to Use" セクションを抽出
  const skillMdPath = vscode.Uri.joinPath(skillPath, "SKILL.md");
  const whenToUse = await extractWhenToUseFromSkillMd(skillMdPath);

  // 既存のメタデータからカスタム値を保持
  const metaPath = vscode.Uri.joinPath(skillPath, ".skill-meta.json");
  let existingCustomWhenToUse: string | undefined;
  let existingRegistrationDisabled: boolean | undefined;
  let existingContent: Uint8Array | undefined;
  try {
    existingContent = await vscode.workspace.fs.readFile(metaPath);
  } catch (error) {
    if (!isFileNotFoundError(error)) {
      throw new SkillInstallIncompleteError(
        skill.name,
        ["Existing metadata could not be read; it was preserved"],
        [
          {
            kind: "filesystem",
            message: "Existing metadata could not be read; it was preserved",
          },
        ],
      );
    }
  }
  if (existingContent) {
    try {
      const existingMeta = JSON.parse(
        Buffer.from(existingContent).toString("utf-8"),
      );
      if (
        !existingMeta ||
        typeof existingMeta !== "object" ||
        Array.isArray(existingMeta)
      ) {
        throw new Error("Invalid metadata object");
      }
      existingCustomWhenToUse = existingMeta.customWhenToUse;
      existingRegistrationDisabled = existingMeta.registrationDisabled;
    } catch {
      throw new SkillInstallIncompleteError(
        skill.name,
        ["Existing metadata could not be parsed; it was preserved"],
        [
          {
            kind: "filesystem",
            message: "Existing metadata could not be parsed; it was preserved",
          },
        ],
      );
    }
  }

  const normalizedRemotePath = downloadTarget?.remotePath || skill.path;

  if (sourceRevision && !(await hasRealSkillMd(skillPath, skill))) {
    usedFallback = true;
  }
  const status: SkillInstallStatus = usedFallback
    ? "incomplete"
    : downloadErrors.length > 0
      ? "partial"
      : "ok";

  const meta: SkillMeta = {
    name: skill.name,
    source: normalizedSourceId,
    description: description,
    description_ja: skill.description_ja,
    whenToUse: whenToUse || undefined,
    customWhenToUse: existingCustomWhenToUse, // ユーザーのカスタム値を保持
    categories: skill.categories,
    installedAt: new Date().toISOString(),
    relativePath: safeName,
    remotePath: normalizedRemotePath,
    registrationDisabled: existingRegistrationDisabled,
    sourceRevision:
      status === "ok" && skippedUnsafeEntries.length === 0
        ? sourceRevision && {
            ...sourceRevision,
            remotePath: normalizedRemotePath,
          }
        : undefined,
    bundledSkillPaths:
      sourceRevision &&
      status === "ok" &&
      skippedUnsafeEntries.length === 0 &&
      downloadedBundledSkillPaths.length > 0
        ? downloadedBundledSkillPaths
        : undefined,
    incomplete: usedFallback || undefined,
    // partial は再起動後も修復対象として残す必要があるので永続化する
    repairState:
      status === "incomplete"
        ? "fallback"
        : status === "partial"
          ? "partial"
          : undefined,
    ...derivePackageMetadata(skill.name, normalizedRemotePath, safeName),
  };
  if (status !== "ok") {
    meta.incompleteSnapshot = await snapshotSkillForReinstall(
      skillPath.fsPath,
    ).catch(() => undefined);
  }
  await vscode.workspace.fs.writeFile(
    metaPath,
    Buffer.from(JSON.stringify(enrichSkillMeta(meta), null, 2), "utf-8"),
  );
  await synchronizeSkillGitignore(skillsRootUri, vscode.workspace);

  const result: SkillInstallResult = {
    status,
    name: skill.name,
    errors: downloadErrors,
    failures: downloadFailures,
    skippedUnsafeEntries:
      skippedUnsafeEntries.length > 0 ? skippedUnsafeEntries : undefined,
    installedRoot: skillsRootUri.fsPath,
    installedPath: safeName,
  };

  const recovered = await reportInstallResult(
    skillPath,
    skill,
    source,
    result,
    {
      workspaceUri,
      context,
      targetRoot,
      resolvedBranch: downloadTarget?.branch,
      hasToken: Boolean(token),
      allowRetry: options?.allowRetry !== false,
      interactive,
      incompleteSnapshot: meta.incompleteSnapshot,
      cleanupUsesTrash,
      // 改名先のように版を指定した導入は、再試行でも同じ版を取りに行く
      pinned: {
        downloadTarget: options?.downloadTarget,
        sourceRevision: options?.sourceRevision,
      },
    },
  );

  if (recovered) {
    return recovered;
  }

  if (result.status === "incomplete") {
    throw new SkillInstallIncompleteError(
      skill.name,
      result.errors,
      result.failures,
    );
  }

  return result;
}

/**
 * インストール結果を通知し、再試行で回復できた場合はその結果を返す
 */
async function reportInstallResult(
  skillPath: vscode.Uri,
  skill: Skill,
  source: Source | undefined,
  result: SkillInstallResult,
  options: {
    workspaceUri: vscode.Uri;
    context: vscode.ExtensionContext;
    targetRoot?: SkillRoot;
    resolvedBranch?: string;
    hasToken: boolean;
    allowRetry: boolean;
    interactive: boolean;
    incompleteSnapshot?: string;
    /** インストール前からあったフォルダなら、削除はユーザーのコピーを消すことになる */
    cleanupUsesTrash: boolean;
    pinned?: Pick<SkillInstallOptions, "downloadTarget" | "sourceRevision">;
  },
): Promise<SkillInstallResult | undefined> {
  const skipped = result.skippedUnsafeEntries ?? [];
  if (skipped.length > 0) {
    console.warn(
      `[Skill Ninja] Skipped unsafe remote entries for "${skill.name}":`,
      skipped,
    );
    if (options.interactive) {
      vscode.window.showWarningMessage(
        messages.installSkippedUnsafeEntries(
          skill.name,
          skipped.length,
          skipped.slice(0, 5).join(", "),
        ),
      );
    }
  }

  if (result.status === "ok") {
    return undefined;
  }

  if (result.status === "partial") {
    if (options.interactive) {
      vscode.window.showWarningMessage(
        buildPartialInstallWarning(skill.name, result.failures),
      );
    }
    return undefined;
  }

  console.warn(
    `[Skill Ninja] Skill "${skill.name}" installed incompletely:`,
    result.errors,
  );

  // Bulk installs report through their own summary, so skip the per-skill dialog
  if (!options.interactive) {
    return undefined;
  }

  const retryInstall = messages.actionRetryInstall();
  const removeSkill = messages.actionRemoveSkill();
  const reportBug = messages.actionReportBug();
  const actions = options.allowRetry
    ? [retryInstall, removeSkill, reportBug]
    : [removeSkill, reportBug];

  const choice = await vscode.window.showErrorMessage(
    messages.installIncomplete(skill.name),
    ...actions,
  );

  if (choice === retryInstall) {
    // 通知を開いている間に手で直したコピーは、聞かずに上書きしない
    if (
      (await detectIncompleteCopyEdits(
        skillPath.fsPath,
        options.incompleteSnapshot,
      )) !== "clean"
    ) {
      const overwrite = messages.updateOverwriteEdited();
      const answer = await vscode.window.showWarningMessage(
        messages.reinstallEditedConfirm(1),
        { modal: true, detail: skill.name },
        messages.updateKeepEdited(),
        overwrite,
      );
      if (answer !== overwrite) {
        return undefined;
      }
    }
    return await installSkillCore(
      skill,
      options.workspaceUri,
      options.context,
      options.targetRoot,
      {
        ...options.pinned,
        allowRetry: false,
        interactive: options.interactive,
      },
    );
  }

  if (choice === removeSkill) {
    try {
      await deleteSkillDirectory(
        resolveSkillsRootUri(options.workspaceUri, options.targetRoot?.rootUri),
        skillPath,
        { useTrash: options.cleanupUsesTrash },
      );
    } catch (error) {
      console.error(
        `[Skill Ninja] Failed to remove incomplete skill "${skill.name}":`,
        error,
      );
    }
  } else if (choice === reportBug) {
    await openIncompleteInstallReport(
      skill,
      source,
      result,
      options.resolvedBranch,
      options.hasToken,
    );
  }

  return undefined;
}

/**
 * すでにインストール済みの SKILL.md がフォールバック（プレースホルダー）かを判定する。
 * `.skill-meta.json` に `incomplete` が無い旧バージョンの移行判定に使う。
 */
export function isFallbackSkillMd(text: string, sourceId: string): boolean {
  // Frontmatter means a real SKILL.md, so it must never be treated as a placeholder
  if (text.includes("---")) {
    return false;
  }

  if (text.trim().length < 50) {
    return true;
  }

  return (
    text.includes(`Source: ${sourceId}`) &&
    text.split("\n").filter((line) => line.trim()).length <= 5
  );
}

function classifyInstallErrors(errors: string[]): string {
  const kinds = new Set<string>();
  for (const error of errors) {
    const lower = error.toLowerCase();
    if (lower.includes("rate limit") || containsHttpStatus(error, 429)) {
      kinds.add("rate-limit");
    } else if (containsHttpStatus(error, 404)) {
      kinds.add("not-found");
    } else if (lower.includes("timeout")) {
      kinds.add("timeout");
    } else if (containsHttpStatus(error, 401, 403)) {
      kinds.add("auth");
    } else {
      kinds.add("other");
    }
  }

  return kinds.size > 0 ? Array.from(kinds).join(", ") : "unknown";
}

async function openIncompleteInstallReport(
  skill: Skill,
  source: Source | undefined,
  result: SkillInstallResult,
  resolvedBranch: string | undefined,
  hasToken: boolean,
): Promise<void> {
  const extensionVersion =
    vscode.extensions.getExtension("yamapan.agent-skill-ninja")?.packageJSON
      ?.version || "unknown";

  const issueTitle = `[Bug] Skill install incomplete: ${skill.name}`;
  const issueBody =
    `**Issue**\n` +
    `Skill "${skill.name}" from source "${skill.source}" was not installed correctly.\n\n` +
    `**Expected**\n` +
    `SKILL.md should contain the full skill content.\n\n` +
    `**Actual**\n` +
    `Only placeholder content was written because the download failed.\n\n` +
    `**Skill Details**\n` +
    `- Name: ${skill.name}\n` +
    `- Source ID: ${skill.source}\n` +
    `- Path: ${skill.path || "unknown"}\n` +
    `- Repository: ${source?.url || "unknown"}\n` +
    `- Resolved Branch: ${resolvedBranch || source?.branch || "unknown"}\n\n` +
    `**Environment**\n` +
    `- Extension Version: ${extensionVersion}\n` +
    `- VS Code: ${vscode.version}\n` +
    `- OS: ${process.platform}\n` +
    `- GitHub Authentication: ${hasToken ? "configured" : "not configured"}\n\n` +
    `**Failure Kinds**\n` +
    `${classifyInstallErrors(result.errors)}\n\n` +
    `**Download Errors**\n` +
    "```\n" +
    `${result.errors.slice(0, 10).join("\n") || "none recorded"}\n` +
    "```";

  const issueUrl = buildIssueUrl(
    "https://github.com/aktsmm/vscode-agent-skill-ninja/issues/new",
    issueTitle,
    issueBody,
  );
  await vscode.env.openExternal(vscode.Uri.parse(issueUrl));
}

/**
 * 相対パスからスキルフォルダを削除
 * SKILL.md の相対パスから親フォルダを特定して削除
 */
export async function uninstallSkillByPath(
  relativePath: string,
  workspaceUri: vscode.Uri,
  skillsRootUri?: vscode.Uri,
  options: { useTrash?: boolean; expectedDir?: string } = {},
): Promise<void> {
  const basePath = resolveSkillsRootUri(workspaceUri, skillsRootUri);
  const skillPath = resolveManagedSkillDirUri(basePath, relativePath);
  // 確認の間に動かされると、パスの解決先が親フォルダへ変わることがある
  if (options.expectedDir && skillPath.fsPath !== options.expectedDir) {
    throw new Error(messages.uninstallChanged());
  }

  // 更新中のフォルダを消すと、入れ替えが壊れて中断扱いになる
  let releaseWrite: () => void;
  try {
    releaseWrite = await acquireSkillWrite(skillPath.fsPath);
  } catch {
    throw new Error(messages.skillWriteBusy());
  }
  try {
    await withSkillFolderLock(skillPath.fsPath, async (lease) => {
      try {
        await lease.assertStillOwned();
        await deleteSkillDirectory(basePath, skillPath, {
          useTrash: options.useTrash ?? true,
        });
      } catch (error) {
        throw new Error(`Failed to delete skill directory: ${error}`);
      }
    });
  } finally {
    releaseWrite();
  }
  await synchronizeSkillGitignore(basePath, vscode.workspace);
}

/**
 * スキルのメタデータ
 */
export interface SkillMeta {
  sourceRevision?: SkillSourceRevision;
  /** Nested SKILL.md paths verified against sourceRevision, not separate installs. */
  bundledSkillPaths?: string[];
  name: string;
  source: string;
  description: string;
  description_ja?: string;
  whenToUse?: string; // SKILL.md の "When to Use" セクションから抽出
  customWhenToUse?: string; // ユーザーがカスタマイズした説明（最優先）
  categories: string[];
  installedAt: string;
  relativePath?: string; // ネストされたスキルのパス（例: "document-skills/docx"）
  /** root 相対のパス。relativePath が出力先からのリンクへ書き換わっても重複名の修飾に使う。 */
  qualifierPath?: string;
  remotePath?: string; // 配布元リポジトリでの相対パス
  registrationDisabled?: boolean;
  /** Set when only placeholder content could be written during install. */
  incomplete?: boolean;
  /** 不完全な導入で書いた内容。修復前に手元の編集を見分ける */
  incompleteSnapshot?: string;
  /** SKILL.md の frontmatter 由来。省略は auto。出力の出し分けと変更検知に使う。 */
  invocation?: SkillInvocation;
  /**
   * 修復が必要な状態。新規書き込みではこちらが正本で、`incomplete` は
   * 旧バージョンで書かれたメタデータを読むための互換入力として残す。
   */
  repairState?: "fallback" | "partial";
  reinstallDisabled?: boolean;
  reinstallDisabledReason?: string;
  reinstallDisabledAt?: string;
  metadataVersion?: 2;
  installedVia?: "direct" | "packageRoot" | "packageChild" | "legacy";
  packageParentName?: string;
  packageParentRemotePath?: string;
  packageParentRelativePath?: string;
  // 公式仕様に基づくメタデータ
  license?: string; // ライセンス（例: MIT, Apache-2.0）
  author?: string; // 作成者
  version?: string; // バージョン
}

const FALLBACK_LOCAL_SOURCE = "local";

/**
 * ローカルの配置位置だけから導ける情報。
 * 走査結果から常に再計算できるので、メタデータファイルの値を信用しない。
 */
function deriveLocalPackageMetadata(relativePath?: string): {
  isPackageChild: boolean;
  packageParentRelativePath?: string;
} {
  const segments = (relativePath ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);

  if (segments.length > 1) {
    return {
      isPackageChild: true,
      packageParentRelativePath: segments.slice(0, -1).join("/"),
    };
  }

  return { isPackageChild: false };
}

/**
 * 配布元リポジトリ側の情報。ローカル走査からは復元できない。
 */
function deriveRemotePackageMetadata(
  name: string,
  remotePath?: string,
): Pick<
  SkillMeta,
  "installedVia" | "packageParentName" | "packageParentRemotePath"
> {
  const remoteSegments = (remotePath ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);

  const leafSegment = remoteSegments.at(-1);
  const parentSegment =
    remoteSegments.length >= 2 ? remoteSegments.at(-2) : undefined;
  if (
    leafSegment &&
    parentSegment &&
    parentSegment.toLowerCase() !== leafSegment.toLowerCase() &&
    parentSegment.toLowerCase() !== name.toLowerCase()
  ) {
    return {
      installedVia: "packageChild",
      packageParentName: parentSegment,
      packageParentRemotePath: remoteSegments.slice(0, -1).join("/"),
    };
  }

  return {
    installedVia: remoteSegments.length > 0 ? "direct" : "legacy",
  };
}

function derivePackageMetadata(
  name: string,
  remotePath?: string,
  relativePath?: string,
): Pick<
  SkillMeta,
  | "installedVia"
  | "packageParentName"
  | "packageParentRemotePath"
  | "packageParentRelativePath"
> {
  const local = deriveLocalPackageMetadata(relativePath);
  if (local.isPackageChild) {
    return {
      installedVia: "packageChild",
      packageParentRelativePath: local.packageParentRelativePath,
    };
  }

  return deriveRemotePackageMetadata(name, remotePath);
}

/**
 * @param trustedRelativePath 走査で確定したスキルルート相対パス。
 *   渡された場合、ローカル位置由来のフィールドはこの値から再計算し、
 *   メタデータファイルの値を採用しない。走査から復元できないリモート側の
 *   情報（`packageParentName` / `packageParentRemotePath`）だけは残す。
 */
export function enrichSkillMeta(
  meta: SkillMeta,
  trustedRelativePath?: string,
): SkillMeta {
  if (trustedRelativePath === undefined) {
    const derived = derivePackageMetadata(
      meta.name,
      meta.remotePath,
      meta.relativePath,
    );

    return {
      ...meta,
      metadataVersion: 2,
      installedVia: meta.installedVia ?? derived.installedVia,
      packageParentName: meta.packageParentName ?? derived.packageParentName,
      packageParentRemotePath:
        meta.packageParentRemotePath ?? derived.packageParentRemotePath,
      packageParentRelativePath:
        meta.packageParentRelativePath ?? derived.packageParentRelativePath,
    };
  }

  const local = deriveLocalPackageMetadata(trustedRelativePath);
  const remote = deriveRemotePackageMetadata(meta.name, meta.remotePath);

  return {
    ...meta,
    metadataVersion: 2,
    relativePath: trustedRelativePath,
    installedVia: local.isPackageChild
      ? "packageChild"
      : (meta.installedVia ?? remote.installedVia),
    packageParentRelativePath: local.packageParentRelativePath,
    packageParentName: meta.packageParentName ?? remote.packageParentName,
    packageParentRemotePath:
      meta.packageParentRemotePath ?? remote.packageParentRemotePath,
  };
}

export interface ManagedInstalledSkill {
  root: SkillRoot;
  meta: SkillMeta;
}

export async function getManagedInstalledSkillsWithMeta(
  workspaceUri: vscode.Uri | undefined,
  options: { strict?: boolean } = {},
): Promise<ManagedInstalledSkill[]> {
  const roots = await getManagedSkillRoots(workspaceUri);
  const groupedSkills = await Promise.all(
    roots.map(async (root) => {
      const metas = await getInstalledSkillsWithMeta(
        // root を指定するので workspace は使われない。フォルダなしでも読める
        workspaceUri ?? root.rootUri,
        root.rootUri,
        options,
      );
      return metas.map((meta) => ({ root, meta }));
    }),
  );

  return groupedSkills.flat().sort((left, right) => {
    if (left.root.scope !== right.root.scope) {
      const scopeOrder = [
        "workspace",
        "userGlobal",
        "extension",
        "builtIn",
      ] as const;
      return (
        scopeOrder.indexOf(left.root.scope) -
        scopeOrder.indexOf(right.root.scope)
      );
    }

    const rootPathCompare = left.root.rootPath.localeCompare(
      right.root.rootPath,
    );
    if (rootPathCompare !== 0) {
      return rootPathCompare;
    }

    const leftPath = left.meta.relativePath || left.meta.name;
    const rightPath = right.meta.relativePath || right.meta.name;
    return leftPath.localeCompare(rightPath);
  });
}

/**
 * インストール済みスキルのうち、内容がプレースホルダーのままのものを返す。
 * 同名スキルが複数ルートに存在しうるので、root を保ったまま返す。
 *
 * `incomplete` / `repairState` を持たない旧バージョンの検出には SKILL.md 本文の
 * 読み込みが要るため、起動時のように毎回走らせたくない経路では
 * `includeLegacyContentScan: false` でメタデータだけを見る。
 */
export async function findIncompleteInstalledSkills(
  workspaceUri: vscode.Uri,
  options: {
    includeLegacyContentScan?: boolean;
    onContentReadError?: () => void;
  } = {},
): Promise<ManagedInstalledSkill[]> {
  const includeLegacyContentScan = options.includeLegacyContentScan !== false;
  const entries = await getManagedInstalledSkillsWithMeta(workspaceUri);
  const incompleteEntries: ManagedInstalledSkill[] = [];

  for (const entry of entries) {
    const { root, meta } = entry;
    if (needsRepair(meta)) {
      incompleteEntries.push(entry);
      continue;
    }

    if (!includeLegacyContentScan) {
      continue;
    }

    const skillsRootUri = resolveSkillsRootUri(workspaceUri, root.rootUri);
    const skillMdPath = vscode.Uri.joinPath(
      skillsRootUri,
      meta.relativePath || meta.name,
      "SKILL.md",
    );

    try {
      const content = await vscode.workspace.fs.readFile(skillMdPath);
      const text = Buffer.from(content).toString("utf-8");
      if (isFallbackSkillMd(text, meta.source)) {
        incompleteEntries.push(entry);
      }
    } catch {
      // 読めない SKILL.md はここでは判定しない
      options.onContentReadError?.();
    }
  }

  return incompleteEntries;
}

/**
 * 空文字フォルダ名バグの残骸が疑われる managed root を返す。
 *
 * 空文字へサニタイズされるスキル名でインストールすると、スキル本体が
 * ルート直下へ展開され、`relativePath` が空のメタデータが書かれていた。
 *
 * ルート直下の `SKILL.md` 自体は、ルートを 1 スキルとして扱う正規構成でも
 * 現れるので判定に使わない。バグ固有の証拠であるメタデータ側だけを見る。
 * 復旧はユーザー判断が要るので検出だけ行う。
 */
export async function findRootLevelSkillArtifacts(
  workspaceUri: vscode.Uri,
): Promise<string[]> {
  const roots = await getManagedSkillRoots(workspaceUri);
  const affected: string[] = [];

  for (const root of roots) {
    const skillsRootUri = resolveSkillsRootUri(workspaceUri, root.rootUri);
    try {
      const content = await vscode.workspace.fs.readFile(
        vscode.Uri.joinPath(skillsRootUri, ".skill-meta.json"),
      );
      const meta = JSON.parse(
        Buffer.from(content).toString("utf-8"),
      ) as Partial<SkillMeta>;
      const recordedPath = (meta.relativePath ?? "").replace(/[\\/.]/g, "");
      if (recordedPath.length === 0) {
        affected.push(skillsRootUri.fsPath);
      }
    } catch {
      // メタデータが無い、または読めない場合は残骸とみなさない
    }
  }

  return affected;
}

export async function refreshManagedSkillMetadata(
  workspaceUri: vscode.Uri,
  options: { onFailure?: () => void } = {},
): Promise<number> {
  const roots = await getManagedSkillRoots(workspaceUri);
  let updatedCount = 0;

  for (const root of roots) {
    // 自動検出しただけの root には、メタデータを作らない（.gitignore も管理しない）
    if (root.isAutoDetected) {
      continue;
    }
    updatedCount += await refreshSkillMetadata(
      workspaceUri,
      root.rootUri,
      options,
    );
  }

  return updatedCount;
}

/**
 * ディレクトリ内のスキルを再帰的にスキャン
 * SKILL.md を持つフォルダをスキルとして検出
 * サブフォルダに SKILL.md がある場合は個別のスキルとして扱う
 */
async function scanSkillsRecursively(
  basePath: vscode.Uri,
  currentPath: vscode.Uri,
  relativePath: string,
  results: Array<{
    folderName: string;
    relativePath: string;
    metaPath: vscode.Uri;
    skillMdPath: vscode.Uri;
  }>,
  depth: number = 0,
  strict: boolean = false,
  parentSkills: ReadonlyArray<{
    relativePath: string;
    metaPath: vscode.Uri;
  }> = [],
): Promise<void> {
  // 最大深度を制限（無限ループ防止）
  if (depth > 3) return;

  try {
    try {
      await vscode.workspace.fs.stat(currentPath);
    } catch (error) {
      if (strict && !isFileNotFoundError(error)) throw error;
      return;
    }

    const entries = await vscode.workspace.fs.readDirectory(currentPath);
    const dirs = entries.filter(
      ([, type]) => type === vscode.FileType.Directory,
    );

    for (const [folderName] of dirs) {
      // 隠しフォルダはスキップ
      if (folderName.startsWith(".")) continue;

      const subPath = vscode.Uri.joinPath(currentPath, folderName);
      const skillMdPath = vscode.Uri.joinPath(subPath, "SKILL.md");
      const metaPath = vscode.Uri.joinPath(subPath, ".skill-meta.json");
      const subRelativePath = relativePath
        ? `${relativePath}/${folderName}`
        : folderName;

      // SKILL.md が存在するか確認
      let hasSkillMd = false;
      try {
        await vscode.workspace.fs.stat(skillMdPath);
        hasSkillMd = true;
      } catch (error) {
        if (strict && !isFileNotFoundError(error)) throw error;
        // SKILL.md がない
      }

      let skipBundled = false;
      if (hasSkillMd) {
        let bundled = false;
        for (const parent of parentSkills) {
          let metadata: unknown;
          try {
            metadata = JSON.parse(
              Buffer.from(
                await vscode.workspace.fs.readFile(parent.metaPath),
              ).toString("utf-8"),
            );
          } catch (error) {
            // Per-skill readers retain their existing corrupt-metadata diagnostics and fallback.
            if (!isFileNotFoundError(error) && !(error instanceof SyntaxError))
              throw error;
          }
          if (
            metadata &&
            typeof metadata === "object" &&
            "sourceRevision" in metadata &&
            metadata.sourceRevision &&
            "bundledSkillPaths" in metadata &&
            Array.isArray(metadata.bundledSkillPaths)
          ) {
            bundled = metadata.bundledSkillPaths.some((candidate: unknown) => {
              if (typeof candidate !== "string") return false;
              const segments = toSafeRelativeSegments(candidate);
              return (
                segments &&
                segments.length > 1 &&
                segments.at(-1)?.toLowerCase() === "skill.md" &&
                `${parent.relativePath}/${segments.slice(0, -1).join("/")}` ===
                  subRelativePath
              );
            });
            if (bundled) break;
          }
        }
        if (bundled) {
          try {
            await vscode.workspace.fs.stat(metaPath);
          } catch (error) {
            if (isFileNotFoundError(error)) {
              skipBundled = true;
            } else {
              throw error;
            }
          }
        }
        // このフォルダはスキル
        if (!skipBundled) {
          results.push({
            folderName,
            relativePath: subRelativePath,
            metaPath,
            skillMdPath,
          });
        }
      }

      // サブフォルダも再帰的にスキャン
      await scanSkillsRecursively(
        basePath,
        subPath,
        subRelativePath,
        results,
        depth + 1,
        strict,
        hasSkillMd && !skipBundled
          ? [...parentSkills, { relativePath: subRelativePath, metaPath }]
          : parentSkills,
      );
    }
  } catch (error) {
    if (strict) throw error;
    // ディレクトリ読み取りエラー
  }
}

/**
 * インストール済みスキルのメタデータを再抽出（アップデート時用）
 * SKILL.md から description と whenToUse を再抽出してメタデータファイルを更新
 */
export async function refreshSkillMetadata(
  workspaceUri: vscode.Uri,
  skillsRootUri?: vscode.Uri,
  options: { onFailure?: () => void } = {},
): Promise<number> {
  const skillsPath = resolveSkillsRootUri(workspaceUri, skillsRootUri);
  let updatedCount = 0;
  const reportFailure = (relativePath?: string) => {
    const target = relativePath
      ? relativePath.replace(/\p{Cc}/gu, " ").slice(0, 120)
      : "skill root";
    console.warn(
      `[Skill Ninja] Metadata refresh failed for ${target}; existing metadata was preserved.`,
    );
    options.onFailure?.();
  };

  try {
    try {
      await vscode.workspace.fs.stat(skillsPath);
    } catch (error) {
      if (!isFileNotFoundError(error)) reportFailure();
      return 0;
    }

    // ネストされたスキルも走査対象にし、書き戻すパスは走査結果から取る
    const skillEntries: Array<{
      folderName: string;
      relativePath: string;
      metaPath: vscode.Uri;
      skillMdPath: vscode.Uri;
    }> = [];
    await scanSkillsRecursively(
      skillsPath,
      skillsPath,
      "",
      skillEntries,
      0,
      true,
    );

    for (const entry of skillEntries) {
      const { folderName, relativePath, metaPath, skillMdPath } = entry;

      try {
        const skillContent = Buffer.from(
          await vscode.workspace.fs.readFile(skillMdPath),
        );
        const skillText = skillContent.toString("utf-8");
        let previous: Buffer | undefined;
        try {
          previous = Buffer.from(await vscode.workspace.fs.readFile(metaPath));
        } catch (error) {
          if (!isFileNotFoundError(error)) throw error;
        }

        let meta: SkillMeta;
        let updated = false;
        if (previous) {
          const parsed = JSON.parse(
            previous.toString("utf-8"),
          ) as Partial<SkillMeta>;
          if (
            !parsed ||
            typeof parsed !== "object" ||
            Array.isArray(parsed) ||
            typeof parsed.name !== "string"
          ) {
            throw new Error("Invalid skill metadata");
          }
          meta = enrichSkillMeta(parsed as SkillMeta, relativePath);
          const newDescription = extractDescriptionFromSkillText(skillText);
          const newWhenToUse = parseWhenToUseFromText(skillText);
          if (newDescription && meta.description !== newDescription) {
            meta.description = newDescription;
            updated = true;
          }
          if (meta.whenToUse !== newWhenToUse) {
            meta.whenToUse = newWhenToUse || undefined;
            updated = true;
          }
          if (meta.metadataVersion !== 2) {
            meta.metadataVersion = 2;
            updated = true;
          }
          if (
            syncStoredInvocation(meta, readSkillInvocationFromText(skillText))
          ) {
            updated = true;
          }
        } else {
          // 新規作成は従来どおり直下のスキルに限る。
          if (relativePath.includes("/")) continue;
          const { name, description } = extractNameAndDescriptionFromSkillText(
            skillText,
            folderName,
          );
          const whenToUse = parseWhenToUseFromText(skillText);
          meta = enrichSkillMeta(
            {
              name,
              source: FALLBACK_LOCAL_SOURCE,
              description,
              whenToUse: whenToUse || undefined,
              categories: [],
              installedAt: new Date().toISOString(),
              relativePath,
            },
            relativePath,
          );
          updated = true;
        }

        if (updated) {
          const skillDirectory = vscode.Uri.joinPath(skillsPath, relativePath);
          if (
            vscode.workspace.textDocuments?.some(
              ({ isDirty, uri }) =>
                isDirty &&
                uri.scheme === skillDirectory.scheme &&
                isOpenedInside(skillDirectory.fsPath, uri.fsPath),
            )
          ) {
            throw new Error("Unsaved skill edits");
          }
          const currentSkill = Buffer.from(
            await vscode.workspace.fs.readFile(skillMdPath),
          );
          if (!currentSkill.equals(skillContent)) {
            throw new Error("Skill changed during metadata refresh");
          }
          try {
            const current = Buffer.from(
              await vscode.workspace.fs.readFile(metaPath),
            );
            if (!previous || !current.equals(previous)) {
              throw new Error("Metadata changed during refresh");
            }
          } catch (error) {
            if (previous || !isFileNotFoundError(error)) throw error;
          }
          await vscode.workspace.fs.writeFile(
            metaPath,
            Buffer.from(JSON.stringify(meta, null, 2), "utf-8"),
          );
          updatedCount++;
          console.log(
            `[Skill Ninja] ${previous ? "Refreshed" : "Created"} metadata for ${relativePath}`,
          );
        }
      } catch {
        reportFailure(relativePath);
      }
    }
  } catch {
    reportFailure();
  }

  if (updatedCount > 0) {
    await synchronizeSkillGitignore(skillsPath, vscode.workspace);
  }
  return updatedCount;
}

/**
 * 単一スキルのメタデータを SKILL.md から再抽出して更新
 * @param skillMdUri SKILL.md ファイルの URI
 * @param skillsRootUri このスキルが属する managed root。渡された場合、
 *   位置関連フィールドを実在位置から再構成する。
 * @returns 更新されたかどうか
 */
export async function refreshSingleSkillMetadata(
  skillMdUri: vscode.Uri,
  skillsRootUri?: vscode.Uri,
): Promise<boolean> {
  // SKILL.md の親ディレクトリ（スキルフォルダ）を取得
  const skillPath = vscode.Uri.joinPath(skillMdUri, "..");
  const metaPath = vscode.Uri.joinPath(skillPath, ".skill-meta.json");

  const trustedRelativePath = skillsRootUri
    ? resolveTrustedRelativePath(skillsRootUri, skillPath)
    : undefined;

  // root を渡されたのに位置を確定できないなら、その URI は管理外
  if (skillsRootUri && !trustedRelativePath) {
    console.warn(
      `[Skill Ninja] Refusing metadata update outside the skill root: ${skillPath.fsPath}`,
    );
    return false;
  }

  try {
    // 既存のメタデータを読み込む
    const content = await vscode.workspace.fs.readFile(metaPath);
    const meta = enrichSkillMeta(
      JSON.parse(Buffer.from(content).toString("utf-8")) as SkillMeta,
      trustedRelativePath,
    );

    // SKILL.md から description と whenToUse を再抽出
    const newDescription = await extractDescriptionFromSkillMd(skillMdUri);
    const newWhenToUse = await extractWhenToUseFromSkillMd(skillMdUri);

    let updated = false;

    // description が変更された場合
    if (newDescription && meta.description !== newDescription) {
      meta.description = newDescription;
      updated = true;
    }

    // whenToUse が変更された場合
    if (meta.whenToUse !== newWhenToUse) {
      meta.whenToUse = newWhenToUse || undefined;
      updated = true;
    }

    if (
      syncStoredInvocation(meta, await readInvocationFromSkillMd(skillMdUri))
    ) {
      updated = true;
    }

    if (updated) {
      await vscode.workspace.fs.writeFile(
        metaPath,
        Buffer.from(JSON.stringify(meta, null, 2), "utf-8"),
      );
      if (skillsRootUri) {
        await synchronizeSkillGitignore(skillsRootUri, vscode.workspace);
      }
      console.log(
        `[Skill Ninja] Updated metadata from SKILL.md: ${skillMdUri.fsPath}`,
      );
      return true;
    }

    return false;
  } catch {
    // メタデータがない場合は何もしない（インストールされていないスキル）
    return false;
  }
}

/**
 * SKILL.md の呼び出しモードを読む。読めないときは undefined を返し、
 * 呼び出し側が保存済みの値へフォールバックできるようにする。
 */
async function readInvocationFromSkillMd(
  skillMdUri: vscode.Uri,
): Promise<SkillInvocation | undefined> {
  try {
    const content = await vscode.workspace.fs.readFile(skillMdUri);
    return readSkillInvocationFromText(Buffer.from(content).toString("utf-8"));
  } catch {
    return undefined;
  }
}

/** 保存形式では auto を省略する。 */
function toStoredInvocation(
  invocation: SkillInvocation | undefined,
): SkillInvocation | undefined {
  return invocation && invocation !== "auto" ? invocation : undefined;
}

/** 保存済みの invocation を SKILL.md の値に合わせる。変更したら true。 */
function syncStoredInvocation(
  meta: SkillMeta,
  fresh: SkillInvocation | undefined,
): boolean {
  if (!fresh) {
    return false;
  }
  const next = toStoredInvocation(fresh);
  if (toStoredInvocation(normalizeSkillInvocation(meta.invocation)) === next) {
    return false;
  }
  if (next) {
    meta.invocation = next;
  } else {
    delete meta.invocation;
  }
  return true;
}

/**
 * インストール済みスキルのメタデータを取得
 * サブフォルダも再帰的にスキャンしてネストされたスキルも検出
 */
export async function getInstalledSkillsWithMeta(
  workspaceUri: vscode.Uri,
  skillsRootUri?: vscode.Uri,
  options: { strict?: boolean } = {},
): Promise<SkillMeta[]> {
  const skillsPath = resolveSkillsRootUri(workspaceUri, skillsRootUri);

  try {
    try {
      await vscode.workspace.fs.stat(skillsPath);
    } catch (error) {
      if (options.strict && !isFileNotFoundError(error)) throw error;
      return [];
    }

    // 再帰的にスキルをスキャン
    const skillEntries: Array<{
      folderName: string;
      relativePath: string;
      metaPath: vscode.Uri;
      skillMdPath: vscode.Uri;
    }> = [];
    await scanSkillsRecursively(
      skillsPath,
      skillsPath,
      "",
      skillEntries,
      0,
      options.strict,
    );

    const metas: SkillMeta[] = [];
    for (const entry of skillEntries) {
      try {
        const content = await vscode.workspace.fs.readFile(entry.metaPath);
        // 走査で確定した位置を正とする。
        // メタデータ側のパスは配布元が同梱できるので削除・書き込みに使わない。
        const meta = enrichSkillMeta(
          JSON.parse(Buffer.from(content).toString("utf-8")) as SkillMeta,
          entry.relativePath,
        );
        // SKILL.md が正本。読めたときだけ保存済みの値を上書きする
        const stored = toStoredInvocation(
          (await readInvocationFromSkillMd(entry.skillMdPath)) ??
            normalizeSkillInvocation(meta.invocation),
        );
        if (stored) {
          meta.invocation = stored;
        } else {
          delete meta.invocation;
        }
        metas.push(meta);
      } catch (error) {
        if (options.strict && !isFileNotFoundError(error)) throw error;
        // メタデータがない場合は SKILL.md から name と description を読み取る
        const { name, description, license, author, version } =
          await extractMetadataFromSkillMd(entry.skillMdPath, entry.folderName);
        // When to Use セクションも抽出
        const whenToUse = await extractWhenToUseFromSkillMd(entry.skillMdPath);
        const invocation = toStoredInvocation(
          await readInvocationFromSkillMd(entry.skillMdPath),
        );
        metas.push({
          name,
          source: FALLBACK_LOCAL_SOURCE,
          description,
          whenToUse: whenToUse || undefined,
          ...(invocation ? { invocation } : {}),
          categories: [],
          installedAt: "",
          relativePath: entry.relativePath,
          license,
          author,
          version,
          metadataVersion: 2,
          ...derivePackageMetadata(name, undefined, entry.relativePath),
        });
      }
    }
    return metas;
  } catch (error) {
    if (options.strict) throw error;
    return [];
  }
}

/**
 * SKILL.md ファイルから name と description を抽出する
 * frontmatter の name, description フィールドを読み取る
 * frontmatter がない場合は # ヘッダーから name を抽出
 */
function extractNameAndDescriptionFromSkillText(
  text: string,
  fallbackName: string,
): { name: string; description: string } {
  const normalizedText = normalizeNewlines(text);
  const frontmatterMatch = normalizedText.match(/^---\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    const frontmatter = frontmatterMatch[1];
    let name = fallbackName;
    const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
    }

    return {
      name,
      description: extractDescriptionFromFrontmatter(frontmatter),
    };
  }

  const headerMatch = normalizedText.match(/^#\s+(.+)$/m);
  if (headerMatch) {
    const name = headerMatch[1].trim();
    const lines = normalizedText.split("\n").slice(1);
    let description = "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (
        trimmed &&
        !trimmed.startsWith("#") &&
        !trimmed.startsWith("Source:")
      ) {
        description = trimmed;
        break;
      }
    }
    return { name, description };
  }
  return { name: fallbackName, description: "" };
}

/**
 * SKILL.md ファイルからメタデータを抽出する
 * frontmatter の name, description, license, metadata.author, metadata.version を読み取る
 */
async function extractMetadataFromSkillMd(
  skillMdUri: vscode.Uri,
  fallbackName: string,
): Promise<{
  name: string;
  description: string;
  license?: string;
  author?: string;
  version?: string;
}> {
  try {
    const content = await vscode.workspace.fs.readFile(skillMdUri);
    const text = Buffer.from(content).toString("utf-8");
    const normalizedText = normalizeNewlines(text);

    // frontmatter を解析
    const frontmatterMatch = normalizedText.match(/^---\n([\s\S]*?)\n---/);
    if (frontmatterMatch) {
      const frontmatter = frontmatterMatch[1];

      // name フィールドを抽出
      let name = fallbackName;
      const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
      if (nameMatch) {
        name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
      }

      // description を抽出
      const description = extractDescriptionFromFrontmatter(frontmatter);

      // license を抽出
      let license: string | undefined;
      const licenseMatch = frontmatter.match(/^license:\s*(.+)$/m);
      if (licenseMatch) {
        license = licenseMatch[1].trim().replace(/^["']|["']$/g, "");
      }

      // metadata セクションから author と version を抽出
      let author: string | undefined;
      let version: string | undefined;

      // metadata.author または author を抽出
      const authorMatch = frontmatter.match(/^\s*author:\s*(.+)$/m);
      if (authorMatch) {
        author = authorMatch[1].trim().replace(/^["']|["']$/g, "");
      }

      // metadata.version または version を抽出
      const versionMatch = frontmatter.match(/^\s*version:\s*(.+)$/m);
      if (versionMatch) {
        version = versionMatch[1].trim().replace(/^["']|["']$/g, "");
      }

      return { name, description, license, author, version };
    }

    return { name: fallbackName, description: "" };
  } catch {
    return { name: fallbackName, description: "" };
  }
}

/**
 * frontmatter から description を抽出
 */
/**
 * ブロック形式（>- や |）と、次の行から値が始まる description は、
 * 本文のインデントより浅い行の手前まで
 */
function readBlockDescription(frontmatter: string): string | undefined {
  const lines = frontmatter.split("\n");
  const start = lines.findIndex((line) =>
    /^description:(?:[ \t]*[>|][0-9+-]*)?(?:[ \t]+#.*)?[ \t]*$/.test(line),
  );
  if (start < 0) {
    return undefined;
  }
  const body: string[] = [];
  let indent: number | undefined;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) {
      body.push("");
      continue;
    }
    const current = line.length - line.trimStart().length;
    indent ??= current;
    if (current === 0 || current < indent) {
      break;
    }
    body.push(line.slice(indent));
  }
  const text = body
    .join(/^description:[ \t]*\|/.test(lines[start]) ? "\n" : " ")
    .trim();
  // 次の行に書いた引用符付きの値は、引用符を外す
  return /^description:(?:[ \t]+#.*)?[ \t]*$/.test(lines[start])
    ? text.replace(/^(["'])([\s\S]*)\1$/, "$2")
    : text;
}

function extractDescriptionFromFrontmatter(frontmatter: string): string {
  const block = readBlockDescription(frontmatter);
  let description = block ?? "";

  // ダブルクォート対応
  const doubleQuoteMatch = frontmatter.match(
    /^description:\s*"([^"]*(?:""[^"]*)*)"/m,
  );
  if (!description && doubleQuoteMatch) {
    description = doubleQuoteMatch[1].replace(/""/g, '"');
  }

  // シングルクォート対応
  const singleQuoteMatch = frontmatter.match(
    /^description:\s*'([^']*(?:''[^']*)*)'/m,
  );
  if (!description && singleQuoteMatch) {
    description = singleQuoteMatch[1].replace(/''/g, "'");
  }

  // クォートなし（1行）
  if (block === undefined && !doubleQuoteMatch && !singleQuoteMatch) {
    const plainMatch = frontmatter.match(/^description:[ \t]*(.+)$/m);
    if (plainMatch) {
      description = plainMatch[1].trim();
    }
  }

  // 長い説明は切り詰める（AGENTS.md 用に短くする）
  const maxLength = 200;
  if (description.length > maxLength) {
    const periodIndex = description.indexOf("。");
    const dotIndex = description.indexOf(". ");
    const cutIndex =
      periodIndex !== -1 && periodIndex < maxLength
        ? periodIndex + 1
        : dotIndex !== -1 && dotIndex < maxLength
          ? dotIndex + 1
          : maxLength;

    description = description.substring(0, cutIndex).trim();
    if (description.length === maxLength) {
      description += "...";
    }
  }

  return description;
}

/**
 * SKILL.md ファイルから description を抽出する
 * frontmatter の description フィールドを読み取り、長い場合は切り詰める
 */
async function extractDescriptionFromSkillMd(
  skillMdUri: vscode.Uri,
): Promise<string> {
  try {
    const content = await vscode.workspace.fs.readFile(skillMdUri);
    return extractDescriptionFromSkillText(
      Buffer.from(content).toString("utf-8"),
    );
  } catch {
    return "";
  }
}

function extractDescriptionFromSkillText(text: string): string {
  const frontmatterMatch = normalizeNewlines(text).match(
    /^---\n([\s\S]*?)\n---/,
  );
  return frontmatterMatch
    ? extractDescriptionFromFrontmatter(frontmatterMatch[1])
    : "";
}

/**
 * SKILL.md ファイルから "When to Use" セクションを抽出する
 * ## When to Use または ## いつ使うか などのセクションを検出し、内容を返す
 * セクションがない場合は、# タイトルの次の段落を使用
 */
/**
 * SKILL.md ファイルから "When to Use" セクションを抽出する
 * 箇条書き・テーブル・段落形式に対応
 */
async function extractWhenToUseFromSkillMd(
  skillMdUri: vscode.Uri,
): Promise<string> {
  try {
    const content = await vscode.workspace.fs.readFile(skillMdUri);
    const text = Buffer.from(content).toString("utf-8");
    return parseWhenToUseFromText(text);
  } catch {
    return "";
  }
}

/**
 * テキストから "When to Use" セクションを抽出する（純粋関数・テスト可能）
 * @param text SKILL.md のテキスト内容
 * @returns 抽出された When to Use 文字列（最大200文字）
 */
export function parseWhenToUseFromText(text: string): string {
  const normalizedText = normalizeNewlines(text);
  // "When to Use" セクションを検出（英語・日本語対応）
  // 終了条件: 次の ## セクション、--- 区切り、または EOF
  // m フラグを使わず \n## で行頭をマッチさせる（$ がマルチラインで各行末にマッチするのを防ぐ）
  const sectionMatch = normalizedText.match(
    /\n##\s*(When to Use|When To Use|いつ使うか|使用タイミング|Usage|使い方)\s*\n([\s\S]*?)(?=\n##\s|\n---\n|\n*$)/i,
  );

  let sectionContent = "";

  if (sectionMatch) {
    sectionContent = sectionMatch[2].trim();
  } else {
    // フォールバック: # タイトルの次の段落を抽出
    // frontmatter をスキップ
    let bodyText = normalizedText;
    const frontmatterMatch = normalizedText.match(/^---\n[\s\S]*?\n---\n*/);
    if (frontmatterMatch) {
      bodyText = normalizedText.substring(frontmatterMatch[0].length);
    }

    // # タイトル行を見つけて、その後の最初の段落を取得
    const lines = bodyText.split("\n");
    let foundTitle = false;
    const paragraphLines: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();

      if (!foundTitle) {
        // # で始まるタイトル行を探す
        if (/^#\s+/.test(trimmed)) {
          foundTitle = true;
        }
        continue;
      }

      // タイトル後の空行をスキップ
      if (!trimmed) {
        if (paragraphLines.length > 0) {
          // 段落が終わった
          break;
        }
        continue;
      }

      // 次のセクション（## など）に到達したら終了
      if (/^#/.test(trimmed)) {
        break;
      }

      // コードブロック、リスト等はスキップ
      if (/^```/.test(trimmed) || /^[-*]\s+\*\*/.test(trimmed)) {
        break;
      }

      paragraphLines.push(trimmed);

      // 最大2行まで
      if (paragraphLines.length >= 2) {
        break;
      }
    }

    sectionContent = paragraphLines.join(" ");
  }

  if (!sectionContent) {
    return "";
  }

  const lines = sectionContent.split("\n");
  const extractedItems: string[] = [];

  // テーブル形式かどうかを検出（| で始まる行があるか）
  const hasTableLines = lines.some((line) => line.trim().startsWith("|"));

  if (hasTableLines) {
    // テーブル形式の場合：各行の全セルを結合（"キー: 値" 形式）
    for (const line of lines) {
      const trimmed = line.trim();

      // テーブル行でない場合はスキップ
      if (!trimmed.startsWith("|")) {
        continue;
      }

      // セパレータ行をスキップ（|---|---| のパターン）
      if (/^\|[\s\-:]+\|/.test(trimmed) && !trimmed.match(/[a-zA-Z0-9]/)) {
        continue;
      }

      // セルを抽出
      const cells = trimmed
        .split("|")
        .map(
          (c) =>
            c
              .trim()
              .replace(/\*\*/g, "") // bold マーカーを除去
              .replace(/`([^`]+)`/g, "$1"), // インラインコードを除去
        )
        .filter((c) => c.length > 0);

      if (cells.length > 0) {
        const firstCell = cells[0];

        // ヘッダーっぽい行はスキップ（Action, Triggers, Pattern 等）
        if (
          /^(action|trigger|pattern|use case|when|scenario|situation)s?$/i.test(
            firstCell,
          )
        ) {
          continue;
        }

        // 全セルを結合（2列以上の場合は "キー: 値" 形式）
        let rowContent = "";
        if (cells.length >= 2) {
          // 最初のセルが短い場合はキーとして使用（例: "Create: New .agent.md, ..."）
          if (firstCell.length <= 20) {
            rowContent = `${firstCell}: ${cells.slice(1).join(", ")}`;
          } else {
            // 全セルをカンマで結合
            rowContent = cells.join(", ");
          }
        } else {
          rowContent = firstCell;
        }

        if (rowContent) {
          extractedItems.push(rowContent);
        }
      }
    }
  } else {
    // リスト形式または段落形式の場合
    for (const line of lines) {
      const trimmed = line.trim();

      // リスト項目を検出（- や * や 数字. で始まる行）
      if (/^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
        // マーカーを除去して内容のみ取得
        const itemContent = trimmed
          .replace(/^[-*•]\s+/, "")
          .replace(/^\d+\.\s+/, "")
          .replace(/\*\*([^*]+)\*\*/g, "$1"); // bold を除去
        extractedItems.push(itemContent);
      } else if (
        trimmed &&
        !trimmed.startsWith("#") &&
        extractedItems.length === 0
      ) {
        // 段落テキストの場合（リストがまだない場合）
        extractedItems.push(trimmed);
      }
    }
  }

  if (extractedItems.length === 0) {
    return "";
  }

  // 200文字以内で可能な限り多くの項目を結合
  const maxLength = 200;
  let result = "";
  let itemCount = 0;

  for (const item of extractedItems) {
    const separator = itemCount > 0 ? "; " : "";
    const candidate = result + separator + item;

    if (candidate.length <= maxLength) {
      result = candidate;
      itemCount++;
    } else if (itemCount === 0) {
      // 最初の項目すら入らない場合は切り詰め
      result = item.substring(0, maxLength - 3) + "...";
      break;
    } else {
      // これ以上入らないので終了
      break;
    }
  }

  return result;
}

/**
 * フォールバック SKILL.md を作成
 */
async function createFallbackSkillMd(
  skillPath: vscode.Uri,
  skill: Skill,
): Promise<void> {
  const content = `# ${skill.name}

${skill.description}

Source: ${skill.source}
`;
  const skillMdPath = vscode.Uri.joinPath(skillPath, "SKILL.md");
  await vscode.workspace.fs.writeFile(
    skillMdPath,
    Buffer.from(content, "utf-8"),
  );
}

/**
 * バグレポートを GitHub Issue として開く
 */
async function openBugReport(
  skill: Skill,
  source: Source | undefined,
  url: string,
  errorType: string,
  hasToken: boolean,
  resolvedBranch?: string,
): Promise<void> {
  const extensionVersion =
    vscode.extensions.getExtension("yamapan.agent-skill-ninja")?.packageJSON
      ?.version || "unknown";

  const repoUrl = source?.url || "unknown";
  const branch = resolvedBranch || source?.branch || "unknown";

  const issueTitle = `[Bug] Skill not found: ${skill.name}`;
  const issueBody =
    `**Issue**\n` +
    `Skill "${skill.name}" from source "${skill.source}" could not be downloaded.\n\n` +
    `**Error**\n` +
    `${errorType}\n\n` +
    `**Skill Details**\n` +
    `- Name: ${skill.name}\n` +
    `- Source ID: ${skill.source}\n` +
    `- Path: ${skill.path || "unknown"}\n` +
    `- Repository: ${repoUrl}\n` +
    `- Resolved Branch: ${branch}\n` +
    `- Failed URL: ${url}\n\n` +
    `**Environment**\n` +
    `- Extension Version: ${extensionVersion}\n` +
    `- VS Code: ${vscode.version}\n` +
    `- OS: ${process.platform}\n` +
    `- GitHub Authentication: ${hasToken ? "configured" : "not configured"}\n\n` +
    `**Possible Cause**\n` +
    buildSkillNotFoundPossibleCause(hasToken);

  const issueUrl = buildIssueUrl(
    "https://github.com/aktsmm/vscode-agent-skill-ninja/issues/new",
    issueTitle,
    issueBody,
  );
  await vscode.env.openExternal(vscode.Uri.parse(issueUrl));
}

/**
 * URL からファイル内容をバイト列のまま取得する。
 * text() 経由だと、不正な UTF-8 は U+FFFD に置換されてバイナリが壊れ、先頭の BOM も落ちる。
 */
async function fetchFileBytes(
  url: string,
  token?: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetchGitHubWithOptionalAuthRetry(url, {
    accept: "text/plain",
    token,
    // 中断時に実行中の取得と retry 待機をその場で止める
    retry: { signal },
  });
  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    throw createGitHubResponseError(
      response,
      bodyText,
      `Failed to download ${url}`,
    );
  }
  // 空ファイル（例: Python の __init__.py）も正常なので、
  // HTTP 200 が返れば内容が空でもエラーにしない
  return new Uint8Array(await response.arrayBuffer());
}
