// Agent Skills Ninja - VS Code Extension

import * as path from "path";
import * as os from "os";
import * as vscode from "vscode";
import {
  SkillIndex,
  Skill,
  Source,
  buildGitHubContentUrl,
  normalizeGitHubRepoUrl,
  loadSkillIndex,
  setSkillIndexOutputChannel,
  getLocalizedDescription,
  getSkillGitHubUrl,
  getSkillGitHubUrlAsync,
} from "./skillIndex";
import { encodeGitRef, encodeRepoPath } from "./sourceRefs";
import {
  synchronizeSkillGitignore,
  reconcileSkillGitignores,
  observeGitignoreSynchronization,
  setSkillGitignoreRootPolicy,
  createGitignoreInventory,
  formatGitignoreFailure,
  GITIGNORE_LOCK_NAME,
  GITIGNORE_SETTING,
  STAGING_FOLDER,
  type GitignoreSyncResult,
} from "./gitignoreManager";
import {
  mergeInstalledSkills,
  searchInstalledSkills,
  searchSkills,
  SkillQuickPickItem,
} from "./skillSearch";
import {
  installSkill,
  restoreSkill,
  installSkillUpdate,
  uninstallSkillByPath,
  getInstalledSkillsWithMeta,
  getManagedInstalledSkillsWithMeta,
  enrichSkillMeta,
  refreshManagedSkillMetadata,
  refreshSingleSkillMetadata,
  findIncompleteInstalledSkills,
  findRootLevelSkillArtifacts,
  resolveManagedSkillDirUri,
  resolveSkillDownloadTarget,
  resolveSkillFolderName,
  SkillInstallIncompleteError,
  SkillUpdateConflictError,
  SkillTargetOccupiedError,
  reinstallSkillStaged,
  SkillReinstallPlaceError,
  snapshotSkillForReinstall,
  detectIncompleteCopyEdits,
  SkillUpdateRecoveryRequiredError,
  classifySkillInstallFailure,
  isRetryableInstallFailure,
  type SkillInstallStatus,
  type SkillMeta,
} from "./skillInstaller";
import {
  describeBlockedSkillFolder,
  SkillFolderBusyError,
  SkillRecoveryPendingError,
} from "./skillFolderLock";
import { buildIssueUrl } from "./issueReport";
import {
  updateAllInstructionFiles,
  updateInstructionFileForRoot,
  removeSkillSectionFromFile,
  withOutputWriteLock,
  writeOutputGroups,
  observeOutputWrites,
} from "./instructionManager";
import {
  createOutputWriteFeedback,
  summarizeOutputWrites,
} from "./outputWriteFeedback";
import { runBulkInstallPlan, type BulkAttemptResult } from "./bulkInstall";
import { showBulkFailureActions } from "./bulkRetry";
import { resolveReinstallEntries } from "./reinstallPlanner";
import {
  registerSkillUpdateCommands,
  type SkillUpdateSummary,
} from "./skillUpdateCommands";
import {
  createSkillRevisionResolver,
  primeSkillSnapshot,
  readSkillRemoteFiles,
  SkillSourcePathMissingError,
  type SkillRemoteFiles,
} from "./skillUpdates";
import {
  assertNoSkillUpdateRecovery,
  SKILL_RECOVERY_RECORD_DIRECTORY,
  SkillUpdateRecoveryStoreError,
} from "./skillUpdateRecovery";
import {
  notifyInterruptedSkillUpdates,
  recoverInterruptedSkillSwaps,
  registerSkillRecoveryCommand,
} from "./skillUpdateRecoveryCommands";
import {
  BrowseSkillsProvider,
  getInvocationLabel,
  getSkillRootFromTreeItem,
  getSkillViewOptions,
  resolveCurrentSkillRoot,
  getSkillRootGroupLabel,
  setSkillViewOptions,
  SkillTreeItem,
  setViewRegistrationContext,
  UserGlobalSkillsProvider,
  WorkspaceSkillsProvider,
  type SkillViewScope,
} from "./treeProvider";
import type { SkillViewOptions } from "./skillListOptions";
import { createSkillViewOptionsState } from "./skillViewOptionsState";
import {
  describeViewOptions,
  describeViewOptionsParts,
  showSkillViewOptionsPicker,
} from "./skillViewOptionsPicker";
import {
  BULK_INSTALL_LARGE_THRESHOLD,
  collectSkillsFromTreeArgs,
  isSkillRootLike,
  keepSelectable,
  listBulkCandidates,
  planBulkInstall,
  type BulkInstallPlan,
} from "./skillBulkSelection";
import {
  getInvocationIconId,
  getInvocationLabelText,
  normalizeExplicitOnlyHandling,
  normalizeSkillInvocation,
  setSkillInvocationInText,
  type SkillInvocation,
} from "./skillInvocation";
import {
  updateIndexFromSources,
  updateIndexFromSingleSource,
  addSource,
  removeSource,
  searchGitHub,
  showAuthHelp,
} from "./indexUpdater";
import { messages, isJapanese } from "./i18n";
import {
  buildInstalledSkillKey,
  findIndexedSkillForInstalledMeta,
  isLocalInstalledSkillMeta,
  resolveSingleAffectedSourceId,
  summarizeBatchOutcome,
  shouldAutoUpdateManagedInstalledSkillFromIndex,
  shouldCheckManagedInstalledSkillAgainstIndex,
  shouldWarnManagedInstalledSkillMissingFromIndex,
} from "./installedSkillIndex";
import {
  claimMissingSkillNotice,
  inspectMissingSkill,
  openUpstreamChange,
  runMissingSkillWarning,
  summarizeMissingSkills,
} from "./missingSkillWarning";
import { createUpstreamInspector } from "./upstreamSkillStatus";
import {
  describeSourceUnreachable,
  detectInstallTargetEdits,
  detectLocalEdits,
  detectLocalEditsForAll,
  installTargetHoldsSource,
  isSourceUnreachableError,
  type LocalEditState,
  type LocalEditTarget,
} from "./localEdits";
import { runExclusiveBulk, tryStartBulkRun } from "./bulkRunLock";
import {
  assessUninstall,
  normalizeUninstallConfirmation,
  pinnedRevision,
  runUninstall,
  type UninstallDeps,
  type UninstallTarget,
} from "./uninstallFlow";
import {
  showSkillPreview,
  getSkillId,
  setInstalledSkillResolver,
} from "./skillPreview";
import {
  LocalSkill,
  invalidateVisibleSkillsCache,
  registerLocalSkill,
  scanVisibleSkills,
  unregisterLocalSkill,
} from "./localSkillScanner";
import {
  getManagedSkillRoots,
  isInsidePath,
  LEGACY_COPILOT_GLOBAL_INSTRUCTION_FILE_NAME,
  normalizeFileSystemPath,
  pathToDisplayPath,
  resolveConfiguredPathToUri,
  resolveWorkspaceSkillRootUris,
  resolveWorkspaceSkillsRootUri,
  SkillRoot,
} from "./skillLocations";
import { isOpenedInside } from "./pathSafety";
import {
  buildOutputInventory,
  deriveTargetId,
  findUndecidedTargetIds,
  getOutputDefaults,
  getOutputTargetsMode,
  isAutoLoadedInstructionPath,
  OutputCleanupPlan,
  OutputPathBucket,
  OutputTargetConfig,
  parseOutputPathBuckets,
  parseOutputTargets,
  planOutputCleanup,
  ResolvedOutputGroup,
  resolveOutputGroups,
  resolveRefCatalogPath,
} from "./outputTargets";
import { resolveOutputFormat } from "./toolDetector";
import { MAX_SEARCH_RESULTS } from "./skillSearch";
import { createChatParticipant } from "./chatParticipant";
import { registerMcpTools } from "./mcpTools";
import {
  clearStoredGitHubTokenWithFeedback,
  deleteStoredGitHubToken,
  getGitHubToken,
  getLastGhCliFailure,
  initializeGitHubAuth,
  offerToRemoveLegacyPlaintextGitHubToken,
  removeLegacyConfiguredGitHubTokens,
  resetGhCliTokenState,
  resetLegacyPlaintextPrompt,
  resolveGitHubToken,
} from "./githubAuth";
import {
  needsSsoSessionRefresh,
  showSsoNotice,
  type SsoNoticeSeams,
} from "./ssoNotice";
import {
  decideStaleSourceIndexAction,
  getSourceIndexAgeDays,
  getStaleSources,
  MAX_STALE_SOURCE_UPDATES_PER_RUN,
  selectStaleSourcesForRun,
  type StaleSourceInfo,
} from "./sourceIndexFreshness";
import {
  createRateLimitResumeState,
  decideResumeRun,
  getDueSourceIds,
  getNextRetryTime,
  isRateLimitResumeExpired,
  RATE_LIMIT_RESUME_FALLBACK_DELAY_MS,
  shouldResumeRateLimitedUpdate,
  type RateLimitResumeState,
} from "./rateLimitResume";
import {
  formatGitHubFailureLogLine,
  isGitHubResponseError,
  type GitHubResponseError,
} from "./githubResponse";
import { claimDailyNotice, getFailureNoticeKey } from "./failureNotices";
import { createAuthRecovery } from "./authRecovery";
import {
  resetGitHubSsoCache,
  resetGitHubSsoCauses,
  fetchGitHubWithOptionalAuthRetry,
  setGitHubApiFallback,
} from "./githubFetch";
import { createSourceResumeStore } from "./sourceResumeStore";
import { createGitApiFallback } from "./gitFallback";
import {
  formatGitHubUsageSummary,
  getGitHubQuotaResetAt,
  isGitHubQuotaLow,
  setGitHubApiFallbackAvailable,
} from "./githubUsage";
import {
  getOwnerLimit,
  getSourceIndexUpdateRetryEntries,
  getSourceOwner,
  runSourceIndexUpdateBatch,
  type SourceIndexUpdateBatchResult,
} from "./sourceIndexUpdateBatch";
import {
  addOwnerDeferrals,
  buildResumeState,
  findBatchRateLimit,
} from "./sourceResumeState";
import {
  SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE,
  withLockFile,
} from "./shared-store-lock";
import {
  formatSourceIndexResetAt,
  getSourceIndexUpdateNotificationKind,
  scaleSourceIndexProgressIncrement,
} from "./sourceIndexUpdatePresentation";
import {
  SOURCE_INDEX_FAILURES_KEY,
  classifyPersistentFailure,
  clearFailure,
  clearRecoveredSources,
  filterEligibleEntries,
  muteSource,
  normalizeFailureState,
  pruneFailureState,
  recordPersistentFailure,
  type SourceFailureState,
} from "./sourceIndexFailures";
import type { SourceScanFailureKind } from "./sourceUpdateReconcile";
import {
  publishBeacon,
  clearBeacon,
  buildExtensionApi,
  getPublishedSelfBeacon,
  getEffectiveOwnership,
  subscribeOwnershipChanges,
  SELF_EXTENSION_ID,
  SIBLING_EXTENSION_ID,
  MIGRATION_GUARD_DELAY_MS,
  AgentNinjaExtensionApi,
} from "./coexistence";
import {
  getLastRejectedSharedSources,
  readSharedSourcesManifest,
} from "./shared-sources-manifest-store";

// 現在の拡張機能バージョン
const EXTENSION_VERSION =
  vscode.extensions.getExtension("yamapan.agent-skill-ninja")?.packageJSON
    ?.version || "0.0.0";
const UPGRADE_METADATA_PENDING_KEY = "skillNinja.upgradeMetadataPending";
const UPGRADE_METADATA_REMINDER_KEY =
  "skillNinja.upgradeMetadataPendingReminderShown";

// activation 時に保存し、deactivate で beacon をクリアするために使用。
let activeContext: vscode.ExtensionContext | undefined;
let extensionShuttingDown = false;

const LAST_MANAGED_INSTRUCTION_PATHS_KEY =
  "skillNinja.lastManagedInstructionPaths";
// v1 は単一配列で multi-root を表現できなかった。旧キーは downgrade 時の互換のため触らない。
const LAST_MANAGED_OUTPUT_PATHS_KEY = "skillNinja.lastManagedOutputPaths.v2";
const VIEW_FILTER_CONTEXT_KEYS: Record<SkillViewScope, string> = {
  local: "skillNinja.invocationFilterActive",
  browse: "skillNinja.browseFilterActive",
};
const GLOBAL_OUTPUT_BUCKET_KEY = "__global__";
const LAST_STALE_SOURCE_INDEX_PROMPT_DATE_KEY =
  "skillNinja.lastStaleSourceIndexPromptDate";
/** rate limit で中断した source 更新の再開待ち state */
const SOURCE_INDEX_RATE_LIMIT_RESUME_KEY =
  "skillNinja.sourceIndexRateLimitResume";
/** 自動の失敗通知を同じ原因で 1 日 1 回にするための記録 */
const SOURCE_FAILURE_NOTICE_DAYS_KEY = "skillNinja.sourceFailureNoticeDays";
/** 持ち越した source の再開を window 間で重ねないロック */
const SOURCE_RESUME_LOCK_NAME = "source-resume.lock";
const MAX_SSO_OWNER_NOTICES = 3;
/** メタに書けなかったスキルの分まで「今後確認しない」を効かせるための退避先 */
const MISSING_INDEX_WARNING_DISMISSED_KEY =
  "skillNinja.missingIndexWarningDismissed";

type StaleSourceIndexUpdateMode = "always" | "prompt" | "never";
/** 一度の更新で出す「source を更新できません」通知の上限。バッチ上限と同じにして、通常は溜めない。 */
const MAX_SOURCE_UNAVAILABLE_NOTICES = MAX_STALE_SOURCE_UPDATES_PER_RUN;

async function resolveSkillGitHubUrl(
  skill: Skill,
  sources: Source[],
): Promise<string | undefined> {
  const token = await getGitHubToken();
  return (
    (await getSkillGitHubUrlAsync(skill, sources, token)) ||
    getSkillGitHubUrl(skill, sources)
  );
}

function getSearchResultGitHubUrl(result: {
  repoUrl: string;
  path: string;
  defaultBranch?: string;
}): string {
  return buildGitHubContentUrl(
    result.repoUrl,
    result.defaultBranch || "main",
    result.path,
  );
}

function normalizeStaleSourceIndexUpdateMode(
  value: unknown,
): StaleSourceIndexUpdateMode {
  switch (value) {
    case "always":
    case "prompt":
    case "never":
      return value;
    default:
      return "prompt";
  }
}

function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().split("T")[0];
}

function getSourceDisplayName(source: Source): string {
  return source.name || source.id;
}

/**
 * 一括インストールは skill ごとのダイアログを出さないので、
 * 除外した安全でない名前はサマリで集約して伝える。
 */
function formatUnsafeSkipSuffix(count: number): string {
  if (count <= 0) {
    return "";
  }

  return isJapanese()
    ? `（安全でない名前 ${count} 件を除外）`
    : ` (${count} unsafe name(s) excluded)`;
}

/**
 * 一括インストールで partial になったスキルは失敗にはならないが、
 * 成功件数だけを見せると欠損ファイルに気付けないのでサマリへ出す。
 */
function formatPartialInstallSuffix(count: number): string {
  if (count <= 0) {
    return "";
  }

  return isJapanese()
    ? `（${count} 個は一部ファイル未取得）`
    : ` (${count} installed with missing file(s))`;
}

function formatRateLimitStoppedSuffix(
  count: number,
  rateLimitReached: boolean,
): string {
  if (!rateLimitReached) {
    return "";
  }

  const cause =
    getLastGhCliFailure() === "timeout"
      ? ` ${messages.ghCliTimeoutRateLimitHint()}`
      : "";
  const resetAt = getGitHubQuotaResetAt();
  const resetNote = resetAt
    ? ` ${
        isJapanese()
          ? `リセット時刻: ${formatSourceIndexResetAt(resetAt, vscode.env.language)}。`
          : `The limit resets at ${formatSourceIndexResetAt(resetAt, vscode.env.language)}.`
      }`
    : "";

  if (count <= 0) {
    return `${
      isJapanese()
        ? "（GitHub の rate limit に達しました。リセット後に再実行してください）"
        : " (GitHub rate limit reached; retry after it resets)"
    }${resetNote}${cause}`;
  }

  return `${
    isJapanese()
      ? `（GitHub の rate limit に達したため残り ${count} 件は未試行です。リセット後に再実行してください）`
      : ` (${count} remaining skill(s) not attempted because the GitHub rate limit was reached; retry after it resets)`
  }${resetNote}${cause}`;
}

interface BulkInstallItem {
  skill: Skill;
  root: SkillRoot;
  label: string;
  /** 明示的な入れ直しのときだけ設定する。自動リトライでは削除しない。 */
  uninstallRelativePath?: string;
  /** 入れ直し前のローカル編集の確認に使う */
  installedMeta?: SkillMeta;
  /** 承認した時点の内容。これと違っていれば置き換えない */
  approvedSnapshot?: string;
}

/**
 * 編集済み・未確認のスキルがあれば、上書きするか除外するかを聞く。false は中止。
 * 配布元に届かないときは聞かずに投げる
 */
async function confirmEditedReinstall(
  items: BulkInstallItem[],
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
  detect?: (targets: LocalEditTarget[]) => Promise<LocalEditState[]>,
): Promise<boolean> {
  const checked = items.filter(
    (item) => item.installedMeta && item.uninstallRelativePath,
  );
  // 編集の確認より前の内容を覚え、確認中や承認後の変更を上書きしない
  for (const item of items) {
    if (item.uninstallRelativePath) {
      item.approvedSnapshot = await snapshotSkillForReinstall(
        resolveManagedSkillDirUri(item.root.rootUri, item.uninstallRelativePath)
          .fsPath,
      ).catch(() => "unreadable");
    }
  }
  const targets = checked.map((item) => ({
    skillDir: resolveManagedSkillDirUri(
      item.root.rootUri,
      item.uninstallRelativePath!,
    ).fsPath,
    meta: item.installedMeta!,
  }));
  const states = detect
    ? await detect(targets)
    : await detectLocalEditsForAll(targets, await getGitHubToken(), {
        signal,
        onProgress,
      });
  const flagged = new Map<BulkInstallItem, LocalEditState>();
  checked.forEach((item, index) => {
    if (states[index] !== "clean") {
      flagged.set(item, states[index]);
    }
  });
  if (flagged.size === 0) {
    return true;
  }
  const overwrite = messages.reinstallOverwriteEdited();
  const skip = messages.reinstallSkipEdited();
  const choice = await vscode.window.showWarningMessage(
    messages.reinstallEditedConfirm(flagged.size),
    {
      modal: true,
      detail: [...flagged]
        .slice(0, 10)
        .map(([item, state]) =>
          state === "edited"
            ? item.label
            : messages.reinstallUnverifiedItem(item.label),
        )
        .join("\n"),
    },
    // 先頭が既定（Enter）になるので、編集を残す方を先に置く
    skip,
    overwrite,
  );
  if (choice === skip) {
    items.splice(
      0,
      items.length,
      ...items.filter((item) => !flagged.has(item)),
    );
    if (items.length === 0) {
      void vscode.window.showInformationMessage(
        messages.reinstallAllKept(flagged.size),
      );
    }
    return items.length > 0;
  }
  return choice === overwrite;
}

/**
 * バンドル導入で、同じ配布元の編集済み（未確認を含む）コピーは既定で残す。
 * 残した数を返し、undefined は中止。配布元に届かないときは投げる
 */
async function keepEditedBundleItems(
  items: BulkInstallItem[],
  isCancelled: () => boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<number | undefined> {
  const token = await getGitHubToken();
  const flagged = new Map<BulkInstallItem, LocalEditState>();
  for (const [index, item] of items.entries()) {
    if (isCancelled()) {
      return undefined;
    }
    onProgress?.(index + 1, items.length);
    // 導入までの間に変わったフォルダは上書きしないよう、調べる前の内容を覚える
    const folderName = resolveSkillFolderName(item.skill);
    item.approvedSnapshot = await snapshotSkillForReinstall(
      path.join(item.root.rootUri.fsPath, folderName),
    ).catch(() => "unreadable");
    // 同じ配布元の上書きは、取得して確かめてから置き換える経路にする（取得中の保存も守る）
    if (
      await installTargetHoldsSource(
        item.root.rootUri.fsPath,
        folderName,
        item.skill.source,
      )
    ) {
      item.uninstallRelativePath = folderName;
    }
    const state = await detectInstallTargetEdits(
      item.root.rootUri.fsPath,
      resolveSkillFolderName(item.skill),
      item.skill.source,
      token,
    );
    if (isCancelled()) {
      return undefined;
    }
    if (state !== "clean") {
      flagged.set(item, state);
    }
  }
  if (flagged.size === 0) {
    return 0;
  }
  const keep = messages.updateKeepEdited();
  const overwrite = messages.updateOverwriteEdited();
  const choice = await vscode.window.showWarningMessage(
    messages.reinstallEditedConfirm(flagged.size),
    {
      modal: true,
      detail: [...flagged]
        .slice(0, 10)
        .map(([item, state]) =>
          state === "edited"
            ? item.label
            : messages.reinstallUnverifiedItem(item.label),
        )
        .join("\n"),
    },
    keep,
    overwrite,
  );
  if (choice === keep) {
    items.splice(
      0,
      items.length,
      ...items.filter((item) => !flagged.has(item)),
    );
    return flagged.size;
  }
  return choice === overwrite ? 0 : undefined;
}

/** リトライ後の instruction 更新とビュー更新は activate スコープにしかないので注入する。 */
let applyBulkInstallSideEffects:
  | ((roots: SkillRoot[]) => Promise<void>)
  | undefined;

interface BulkInstallOutcome {
  item: BulkInstallItem;
  status: "ok" | "partial" | "failed";
  retryable: boolean;
  unsafeSkips: number;
  failureKinds?: string[];
  previousFailureKinds?: string[];
  attempts?: number;
}

async function installBulkItem(
  item: BulkInstallItem,
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri,
  isCancelled: () => boolean = () => false,
  signal?: AbortSignal,
  resolveSourceRevision?: ReturnType<typeof createSkillRevisionResolver>,
): Promise<BulkAttemptResult> {
  try {
    if (item.uninstallRelativePath) {
      const installedDir = resolveManagedSkillDirUri(
        item.root.rootUri,
        item.uninstallRelativePath,
      ).fsPath;
      await assertNoSkillUpdateRecovery(context, installedDir);
      // 再試行でも最初に見た内容だけを置き換える。読めなければ置き換えない
      item.approvedSnapshot ??= await snapshotSkillForReinstall(
        installedDir,
      ).catch(() => "unreadable");
    }
    // 取得元に届かない・配布元から消えたなら、取得せずに古いコピーを残す
    if (item.uninstallRelativePath && resolveSourceRevision) {
      const index = await loadSkillIndex(context);
      const target = await resolveSkillDownloadTarget(
        item.skill,
        index.sources.find((source) => source.id === item.skill.source),
        await getGitHubToken(),
        signal,
      );
      let unreachable: unknown;
      await (target &&
        resolveSourceRevision(target).catch((error) => {
          if (
            isSourceUnreachableError(error) ||
            isGitHubResponseError(error) ||
            error instanceof SkillSourcePathMissingError
          ) {
            unreachable = error;
          }
        }));
      if (unreachable) {
        console.warn(`[Skill Ninja] Kept ${item.label}:`, unreachable);
        return {
          status: "failed",
          retryable: false,
          failureKinds: [classifySkillInstallFailure(unreachable)],
          unsafeSkips: 0,
        };
      }
    }
    // 入れ直しは、取得して確かめてから古いコピーを置き換える
    const options = {
      isCancelled,
      signal,
      resolveSourceRevision,
    };
    // 上書き導入は、開始前に確かめた内容のままのフォルダだけを書き換える
    const target =
      !item.uninstallRelativePath && item.approvedSnapshot !== undefined
        ? path.join(
            item.root.rootUri.fsPath,
            resolveSkillFolderName(item.skill),
          )
        : undefined;
    const readTarget = () =>
      snapshotSkillForReinstall(target!).catch(() => "unreadable");
    if (target) {
      const current = await readTarget();
      if (
        current === "unreadable" ||
        current !== item.approvedSnapshot ||
        vscode.workspace.textDocuments.some(
          (document) =>
            document.isDirty && isOpenedInside(target, document.uri.fsPath),
        )
      ) {
        return {
          status: "failed",
          retryable: false,
          failureKinds: ["unsaved"],
          unsafeSkips: 0,
        };
      }
    }
    const result = item.uninstallRelativePath
      ? await reinstallSkillStaged(
          item.skill,
          workspaceUri,
          context,
          item.root,
          item.uninstallRelativePath,
          { ...options, expectedSnapshot: item.approvedSnapshot },
        )
      : await installSkill(item.skill, workspaceUri, context, item.root, {
          ...options,
          interactive: false,
        }).finally(async () => {
          // 自分の書き込みは、再試行を止める変更に数えない
          if (target) {
            item.approvedSnapshot = await readTarget();
          }
        });

    return {
      status: result.status === "partial" ? "partial" : "ok",
      failureKinds: result.failures.map((failure) => failure.kind),
      retryable:
        result.status === "partial" &&
        isRetryableInstallFailure(result.failures),
      unsafeSkips: result.skippedUnsafeEntries?.length ?? 0,
    };
  } catch (error) {
    console.error(`Failed to install ${item.label}:`, error);
    if (error instanceof SkillReinstallPlaceError) {
      vscode.window.showErrorMessage(`${item.label}: ${error.message}`);
    }
    const blocked =
      error instanceof SkillFolderBusyError
        ? "busy"
        : error instanceof SkillRecoveryPendingError
          ? "sibling-recovery"
          : error instanceof SkillUpdateConflictError
            ? "unsaved"
            : error instanceof SkillReinstallPlaceError
              ? "filesystem"
              : undefined;
    if (blocked) {
      return {
        status: "failed",
        retryable: false,
        failureKinds: [blocked],
        unsafeSkips: 0,
      };
    }
    if (
      error instanceof SkillUpdateRecoveryRequiredError ||
      error instanceof SkillUpdateRecoveryStoreError
    ) {
      return {
        status: "failed",
        retryable: false,
        failureKinds: [
          error instanceof SkillUpdateRecoveryRequiredError
            ? "recovery-required"
            : "recovery-store",
        ],
        unsafeSkips: 0,
      };
    }
    const failures =
      error instanceof SkillInstallIncompleteError
        ? error.failures
        : [
            {
              message: String(error),
              kind: classifySkillInstallFailure(error),
            },
          ];
    return {
      status: "failed",
      retryable: isRetryableInstallFailure(failures),
      failureKinds: failures.map((failure) => failure.kind),
      unsafeSkips: 0,
    };
  }
}

/**
 * 一括インストールを実行し、一時的な失敗だけを 1 回だけ入れ直す。
 * リトライ制御そのものは bulkInstall.ts の純粋関数が持つ。
 */
async function runBulkInstall(
  items: BulkInstallItem[],
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri,
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  options: {
    autoRetry: boolean;
    token?: vscode.CancellationToken;
    allowUninstall?: boolean;
  },
): Promise<BulkInstallOutcome[]> {
  // Cancel を押した瞬間に、実行中の HTTP 取得も止める
  const abortController = new AbortController();
  const cancelBridge = options.token?.onCancellationRequested(() =>
    abortController.abort(),
  );
  if (options.token?.isCancellationRequested) {
    abortController.abort();
  }

  try {
    // 後の項目や再試行でも、開始時の内容だけを置き換える。読めなければ置き換えない
    for (const item of items) {
      if (item.uninstallRelativePath) {
        item.approvedSnapshot ??= await snapshotSkillForReinstall(
          resolveManagedSkillDirUri(
            item.root.rootUri,
            item.uninstallRelativePath,
          ).fsPath,
        ).catch(() => "unreadable");
      }
    }
    const resolveSourceRevision = createSkillRevisionResolver(
      await getGitHubToken(),
      abortController.signal,
    );
    const outcomes = await runBulkInstallPlan(
      items,
      async (item, { isCancelled }) =>
        installBulkItem(
          item,
          context,
          workspaceUri,
          isCancelled,
          abortController.signal,
          resolveSourceRevision,
        ),
      {
        autoRetry: options.autoRetry,
        allowUninstall: options.allowUninstall,
        label: (item) => item.label,
        reportProgress: (message, increment) =>
          progress.report({ message, increment }),
        retryMessage: (label) => messages.retryingFailedInstalls(label),
        isCancelled: () => options.token?.isCancellationRequested === true,
        isQuotaLow: () => isGitHubQuotaLow(),
        stopOnTransportFailure:
          options.allowUninstall !== false &&
          items.some((item) => item.uninstallRelativePath),
      },
    );

    // 取り消した入れ直しは古いコピーに触れていないので、処理した件数にも失敗にも数えない
    const untouchedByCancel = (outcome: (typeof outcomes)[number]) =>
      options.token?.isCancellationRequested === true &&
      !!outcome.item.uninstallRelativePath &&
      outcome.status === "failed" &&
      !!outcome.failureKinds?.length &&
      outcome.failureKinds.every((kind) => kind === "cancelled");
    return outcomes.filter((outcome) => !untouchedByCancel(outcome)).map((outcome) => ({
      item: outcome.item,
      status: outcome.status,
      retryable: outcome.retryable,
      unsafeSkips: outcome.unsafeSkips,
      failureKinds: outcome.failureKinds,
      attempts: outcome.attempts,
    }));
  } finally {
    cancelBridge?.dispose();
  }
}

function summarizeBulkInstall(outcomes: BulkInstallOutcome[]): {
  failedCount: number;
  partialCount: number;
  rateLimitedNotAttemptedCount: number;
  rateLimitReached: boolean;
  unsafeSkips: number;
  failedItems: BulkInstallItem[];
} {
  return {
    failedCount: outcomes.filter((outcome) => outcome.status === "failed")
      .length,
    partialCount: outcomes.filter((outcome) => outcome.status === "partial")
      .length,
    rateLimitedNotAttemptedCount: outcomes.filter(
      (outcome) =>
        outcome.attempts === 0 &&
        outcome.failureKinds?.includes("rate-limit"),
    ).length,
    rateLimitReached: outcomes.some((outcome) =>
      outcome.failureKinds?.includes("rate-limit"),
    ),
    unsafeSkips: outcomes.reduce(
      (total, outcome) => total + outcome.unsafeSkips,
      0,
    ),
    failedItems: outcomes
      .filter((outcome) => outcome.status !== "ok")
      .map((outcome) => outcome.item),
  };
}

/**
 * 失敗分だけを手動で入れ直す導線。自動リトライは入れ子にしない。
 *
 * 応答待ちで呼び出し元を止めない。upgrade 時の一括再インストールはこの関数を
 * await するので、通知を放置されると更新完了通知や migration notice まで
 * 到達しなくなる。リトライ自体は通知に答えた時点で走る。
 */
async function showBulkInstallSummary(
  summaryText: string,
  outcomes: BulkInstallOutcome[],
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri,
  manualRetries = 0,
): Promise<void> {
  const { failedItems } = summarizeBulkInstall(outcomes);
  if (failedItems.length === 0) {
    vscode.window.showInformationMessage(summaryText);
    return;
  }
  const networkSkipped = outcomes.filter(
    (outcome) =>
      outcome.attempts === 0 && outcome.failureKinds?.includes("transport"),
  ).length;
  if (networkSkipped > 0) {
    summaryText += messages.bulkNetworkStopped(networkSkipped);
  }
  for (const [kind, note] of [
    ["busy", messages.bulkBusySkipped],
    ["sibling-recovery", messages.bulkSiblingRecovery],
    ["unsaved", messages.bulkUnsavedSkipped],
  ] as const) {
    if (outcomes.some((outcome) => outcome.failureKinds?.includes(kind))) {
      summaryText += note();
    }
  }

  const recoveryNeeded = outcomes.some((outcome) =>
    outcome.failureKinds?.some(
      (kind) => kind === "recovery-required" || kind === "recovery-store",
    ),
  );
  const recoveryStoreUnavailable = outcomes.some((outcome) =>
    outcome.failureKinds?.includes("recovery-store"),
  );
  showBulkFailureActions(
    recoveryNeeded
      ? `${summaryText} ${
          recoveryStoreUnavailable
            ? messages.recoveryStoreUnavailable()
            : messages.updateRecoveryRequired()
        }`
      : summaryText,
    outcomes,
    manualRetries,
    {
      retryLabel: messages.retryFailedInstallsAction,
      reportLabel: messages.actionReportBug(),
      recoveryLabel: messages.recoveryReviewAction(),
      stoppedText: isJapanese()
        ? "（再試行を停止しました。バグ報告から診断情報を確認できます）"
        : " (retry stopped; report a bug to review diagnostics)",
      showWarning: (message, ...actions) =>
        vscode.window.showWarningMessage(message, ...actions),
      retry: (items) =>
        runExclusiveBulk(
          () => {
            // 再試行ボタンは通知と一緒に消えるので、同じ内容をもう一度出す
            showBulkBusy();
            void showBulkInstallSummary(
              summaryText,
              outcomes,
              context,
              workspaceUri,
              manualRetries,
            );
          },
          () => retryFailedBulkInstalls(items, context, workspaceUri, outcomes),
        ),
      report: async (details) => {
        await vscode.commands.executeCommand("skillNinja.reportBug", details);
      },
      reviewRecovery: async () => {
        await vscode.commands.executeCommand(
          "skillNinja.reviewInterruptedUpdates",
        );
      },
      onError: () => {
        console.error("[Skill Ninja] Bulk failure action failed");
      },
    },
  );
}

async function retryFailedBulkInstalls(
  failedItems: BulkInstallItem[],
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri,
  previousOutcomes: BulkInstallOutcome[] = [],
): Promise<void> {
  let retryCancelled = false;
  const retriedOutcomes = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: messages.retryingFailedInstallsTitle(),
      cancellable: true,
    },
    async (progress, token) => {
      const result = await runBulkInstall(
        failedItems,
        context,
        workspaceUri,
        progress,
        { autoRetry: false, token, allowUninstall: false },
      );
      retryCancelled = token.isCancellationRequested;
      return result;
    },
  );

  await applyBulkInstallSideEffects?.(
    retriedOutcomes.map((outcome) => outcome.item.root),
  );

  // 中断で手をつけられなかった分も次の再試行対象に残す
  const previousKinds = (item: BulkInstallItem) =>
    previousOutcomes.find((outcome) => outcome.item === item)?.failureKinds;
  const retainedOutcomes = previousOutcomes
    .filter(
      (outcome) =>
        outcome.status !== "ok" && !failedItems.includes(outcome.item),
    )
    .map((outcome) => ({
      ...outcome,
      attempts: 0,
      previousFailureKinds: outcome.failureKinds,
    }));
  const pendingOutcomes: BulkInstallOutcome[] = failedItems
    .slice(retriedOutcomes.length)
    .map((item) => ({
      item,
      status: "failed",
      retryable: false,
      unsafeSkips: 0,
      failureKinds: ["cancelled"],
      previousFailureKinds: previousKinds(item),
      attempts: 0,
    }));
  const nextOutcomes = [
    ...retriedOutcomes.map((outcome) => ({
      ...outcome,
      previousFailureKinds: previousKinds(outcome.item),
    })),
    ...pendingOutcomes,
    ...retainedOutcomes,
  ];

  const retriedSummary = summarizeBulkInstall(retriedOutcomes);
  await showBulkInstallSummary(
    messages.retryFailedInstallsSummary(
      retriedOutcomes.length - retriedSummary.failedCount,
      failedItems.length,
    ) +
      formatPartialInstallSuffix(retriedSummary.partialCount) +
      formatRateLimitStoppedSuffix(
        retriedSummary.rateLimitedNotAttemptedCount,
        retriedSummary.rateLimitReached,
      ) +
      formatCancelledSuffix(
        retriedOutcomes.length,
        failedItems.length,
        retryCancelled,
      ) +
      (retainedOutcomes.length > 0
        ? isJapanese()
          ? `（再試行対象外の失敗 ${retainedOutcomes.length} 件が残っています）`
          : ` (${retainedOutcomes.length} failure(s) outside this retry remain)`
        : ""),
    nextOutcomes,
    context,
    workspaceUri,
    1,
  );
}

/**
 * 中断されたときは、要求件数ではなく実際に処理した件数を示す。
 */
function formatCancelledSuffix(
  processedCount: number,
  requestedCount: number,
  cancelled: boolean = processedCount < requestedCount,
): string {
  if (!cancelled && processedCount >= requestedCount) {
    return "";
  }

  return isJapanese()
    ? `（中断: ${processedCount}/${requestedCount} 件を処理）`
    : ` (cancelled: processed ${processedCount}/${requestedCount})`;
}

/** 一括インストールが activate スコープの関数へ依存する分。遅延参照で渡し、起動時の処理に含めない。 */
interface BulkInstallDeps {
  context: vscode.ExtensionContext;
  browseProvider: BrowseSkillsProvider;
  resolveInstallTargetRoot: (
    workspaceUri: vscode.Uri,
  ) => Promise<SkillRoot | undefined>;
  markRecentlyInstalled: (skill: Skill) => void;
  updateInstructionFilesForRoots: (roots: SkillRoot[]) => Promise<unknown>;
  refreshAllViews: () => void;
}

interface BulkInstallRequest {
  skills: Skill[];
  label: string;
  /** 実行前の確認。false を返すと何もせず終える（入口が確認を求めるときだけ渡す） */
  confirm?: (plan: BulkInstallPlan<Skill>) => Promise<boolean>;
}

function showBulkBusy(): void {
  void vscode.window.showInformationMessage(messages.bulkInstallBusy());
}

/**
 * 複数スキルの一括インストール。入口（ツリーの複数選択 / ピッカー / ソース行）が違っても、
 * 重複・インストール済み・フォルダ衝突の除外、進捗とキャンセル、リトライ、まとめ表示を共通にする。
 * 操作中にもう一度起動されたときは、並行して走らせず案内する。
 */
async function installSkillsBulk(
  deps: BulkInstallDeps,
  request: BulkInstallRequest,
): Promise<void> {
  await runExclusiveBulk(showBulkBusy, () =>
    runSkillsBulkInstall(deps, request),
  );
}

async function runSkillsBulkInstall(
  deps: BulkInstallDeps,
  request: BulkInstallRequest,
): Promise<void> {
  const wsFolder = vscode.workspace.workspaceFolders?.[0];
  if (!wsFolder) {
    vscode.window.showErrorMessage(messages.noWorkspace());
    return;
  }

  if (request.skills.length === 0) {
    vscode.window.showInformationMessage(messages.bulkInstallNothing(0, 0));
    return;
  }

  await deps.browseProvider.ensureInstalledSkillKeys();

  // 上書きになるのは選んだインストール先のルートだけなので、先に選んでからそのルートで判定する。
  // 全件で 1 回だけ選ぶ（バンドルのインストールと同じ）
  const targetRoot = await deps.resolveInstallTargetRoot(wsFolder.uri);
  if (!targetRoot) {
    return;
  }

  const plan = planBulkInstall(
    request.skills,
    (skill) => deps.browseProvider.isSkillInstalled(skill),
    (folder) =>
      deps.browseProvider.isInstallFolderTaken(folder, targetRoot.rootPath),
    (skill) => resolveSkillFolderName(skill),
  );
  if (plan.toInstall.length === 0) {
    vscode.window.showInformationMessage(
      messages.bulkInstallNothing(
        plan.alreadyInstalled,
        plan.nameConflicts + plan.installedNameConflicts,
      ),
    );
    return;
  }

  if (request.confirm && !(await request.confirm(plan))) {
    return;
  }

  const items: BulkInstallItem[] = plan.toInstall.map((skill) => ({
    skill,
    root: targetRoot,
    label: skill.name,
  }));

  let cancelled = false;
  const outcomes = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: messages.bulkInstallingTitle(request.label),
      cancellable: true,
    },
    async (progress, token) => {
      const result = await runBulkInstall(
        items,
        deps.context,
        wsFolder.uri,
        progress,
        { autoRetry: true, token },
      );
      cancelled = token.isCancellationRequested;
      return result;
    },
  );

  for (const outcome of outcomes) {
    if (outcome.status !== "failed") {
      deps.markRecentlyInstalled(outcome.item.skill);
    }
  }

  const summary = summarizeBulkInstall(outcomes);
  const suffix = [
    plan.alreadyInstalled > 0
      ? messages.bulkInstallSkippedInstalled(plan.alreadyInstalled)
      : "",
    plan.nameConflicts + plan.installedNameConflicts > 0
      ? messages.bulkInstallNameConflict(
          plan.nameConflicts + plan.installedNameConflicts,
        )
      : "",
    formatUnsafeSkipSuffix(summary.unsafeSkips),
    formatPartialInstallSuffix(summary.partialCount),
    formatRateLimitStoppedSuffix(
      summary.rateLimitedNotAttemptedCount,
      summary.rateLimitReached,
    ),
    // 中断した分を成功件数へ入れないよう、処理した件数を分母にする
    formatCancelledSuffix(outcomes.length, items.length, cancelled),
  ].join("");

  await showBulkInstallSummary(
    summary.failedCount > 0
      ? messages.bulkInstallSomeFailed(
          request.label,
          outcomes.length - summary.failedCount,
          outcomes.length,
          summary.failedCount,
          suffix,
        )
      : messages.bulkInstallAllOk(request.label, outcomes.length, suffix),
    outcomes,
    deps.context,
    wsFolder.uri,
  );

  await deps.updateInstructionFilesForRoots([targetRoot]);
  deps.refreshAllViews();
}

function formatStaleSourceSummary(staleSources: StaleSourceInfo[]): string {
  const labels = staleSources.slice(0, 3).map((entry) => {
    const suffix = Number.isFinite(entry.daysOld)
      ? `, ${messages.staleSourceIndexAgeDays(entry.daysOld)}`
      : "";
    return `${getSourceDisplayName(entry.source)}${suffix}`;
  });

  return `${labels.join(", ")}${staleSources.length > 3 ? "..." : ""}`;
}

function formatStaleSourceFailureReason(error: unknown): string {
  if (!isGitHubResponseError(error)) {
    return error instanceof Error ? error.message : String(error);
  }
  if (error.ssoCause?.anonymousLimitReached) {
    return messages.githubSsoAnonymousReason(error.ssoCause.owner);
  }

  switch (error.kind) {
    case "not-found":
      return error.request?.repository
        ? messages.sourceIndexFailureNotFound(error.request.repository)
        : error.message;
    case "rate-limit": {
      const reason = error.resetAt
        ? `${messages.githubRateLimitReason()} (${messages.githubRateLimitResetAt(
            formatSourceIndexResetAt(error.resetAt, vscode.env.language),
          )})`
        : messages.githubRateLimitReason();
      return getLastGhCliFailure() === "timeout"
        ? `${reason} ${messages.ghCliTimeoutRateLimitHint()}`
        : reason;
    }
    case "sso-required":
      return messages.githubSsoRequiredReason();
    case "classic-pat-forbidden":
      return messages.githubClassicPatForbiddenReason();
    case "auth-required":
      return messages.githubAuthRequiredReason();
    default:
      return error.message;
  }
}

/** 認可や gh のトークン更新を、次の要求で反映する */
function resetSsoCredentials(): void {
  resetGitHubSsoCache();
  resetGhCliTokenState();
}

const ssoNoticeSeams: SsoNoticeSeams = {
  show: (message, ...actions) =>
    vscode.window.showWarningMessage(message, ...actions),
  openExternal: async (url) => {
    // Uri を経由すると query の = が %3D になるので、文字列のまま渡す
    await vscode.env.openExternal(url as unknown as vscode.Uri);
  },
  copyText: (text) => vscode.env.clipboard.writeText(text),
  resetCredentials: resetSsoCredentials,
  messages,
};

// 再入防止フラグを 1 つに保つため、factory は module scope で 1 回だけ生成する。
// command ハンドラ内で作ると retry 中の再試行を止められなくなる。
const authRecovery = createAuthRecovery({
  showAuthHelp,
  showWarningMessage: ssoNoticeSeams.show,
  openExternal: async (url) => {
    await ssoNoticeSeams.openExternal(url);
  },
  copyText: ssoNoticeSeams.copyText,
  messages,
  resetGitHubSsoCache: resetSsoCredentials,
  formatStaleSourceFailureReason,
});

const {
  shouldOfferGitHubAuth,
  isGitHubAuthFailure,
  showAuthHelpWithRetry,
  offerGitHubFailureRecovery,
} = authRecovery;

export function activate(
  context: vscode.ExtensionContext,
): AgentNinjaExtensionApi {
  console.log("Agent Skills Ninja is now active!");
  activeContext = context;
  extensionShuttingDown = false;
  initializeGitHubAuth(context);
  resetGitHubSsoCache();
  offerToRemoveLegacyPlaintextGitHubToken().catch((err) => {
    console.warn(
      "[Skill Ninja] Failed to migrate GitHub token to SecretStorage:",
      err,
    );
  });

  // Coexistence beacon を publish。Resource NINJA とのオーナー判定で使われる。
  publishBeacon(context).catch((err) => {
    console.error("[Skill Ninja] publishBeacon failed:", err);
  });

  // Output channel for coexistence diagnostics
  const coexistenceChannel = vscode.window.createOutputChannel(
    "Agent Skills Ninja: Coexistence",
  );
  const skillStateChannel = vscode.window.createOutputChannel(
    "Agent Skills Ninja: Skill State",
  );
  const reportReinstallRecovery = (backupPath: string): void => {
    skillStateChannel.appendLine(`[Reinstall recovery] ${backupPath}`);
    const details = messages.actionShowDetails();
    const review = messages.recoveryReviewAction();
    void vscode.window
      .showErrorMessage(messages.reinstallRecoveryRequired(), details, review)
      .then((choice) => {
        if (choice === details) {
          skillStateChannel.show(true);
        } else if (choice === review) {
          void vscode.commands.executeCommand("skillNinja.reviewInterruptedUpdates");
        }
      });
  };
  const reportRecoveryStore = (error: SkillUpdateRecoveryStoreError): void => {
    const review = messages.recoveryReviewAction();
    void vscode.window
      .showErrorMessage(
        error.reason === "inside-root"
          ? messages.recoveryStoreInsideRoot()
          : messages.recoveryStoreUnavailable(),
        review,
      )
      .then((choice) => {
        if (choice === review) {
          void vscode.commands.executeCommand("skillNinja.reviewInterruptedUpdates");
        }
      });
  };
  const sourceIndexChannel = vscode.window.createOutputChannel(
    "Agent Skills Ninja: Source Index",
  );
  setSkillIndexOutputChannel(sourceIndexChannel);
  // API が使えないとき、公開リポジトリは匿名の git で読む
  setGitHubApiFallback(
    createGitApiFallback({
      // git.path は machine スコープ。workspace の値は使わない
      gitPath: () => {
        const configured = vscode.workspace
          .getConfiguration("git")
          .inspect<unknown>("path")?.globalValue;
        return typeof configured === "string" && configured
          ? configured
          : "git";
      },
      expectedRepoId: async (owner, repo) => {
        const index = await loadSkillIndex(context);
        const repository = `github.com/${owner}/${repo}`.toLowerCase();
        return index.sources.find((source) =>
          normalizeGitHubRepoUrl(source.url)
            .toLowerCase()
            .replace(/\.git$/, "")
            .endsWith(repository),
        )?.repoId;
      },
      log: (line) =>
        sourceIndexChannel.appendLine(`[${new Date().toISOString()}] ${line}`),
      onGitMissing: () => setGitHubApiFallbackAvailable(false),
    }),
  );
  setGitHubApiFallbackAvailable(true);
  context.subscriptions.push({
    dispose: () => {
      setGitHubApiFallback(undefined);
      setGitHubApiFallbackAvailable(false);
    },
  });
  context.subscriptions.push(
    coexistenceChannel,
    skillStateChannel,
    sourceIndexChannel,
    registerSkillRecoveryCommand(context, skillStateChannel),
  );
  const outputWriteFeedback = createOutputWriteFeedback({
    log: (key, result) =>
      skillStateChannel.appendLine(`[Output ${result}] ${key}`),
    detailsAction: messages.actionShowDetails,
    warn: async (action, _key, _result, results) => {
      const causes = [
        results.includes("locked") && messages.outputCauseLockBusy(),
        results.includes("lease-lost") && messages.outputCauseLockLost(),
        (results.includes("unreadable") || results.includes("failed")) &&
          messages.outputCauseFileAccess(),
      ].filter(Boolean);
      const regenerate = messages.actionRegenerateOutput();
      const choice = await vscode.window.showWarningMessage(
        messages.outputWriteWarning(causes.join(isJapanese() ? "、" : "; ")),
        action,
        ...(vscode.workspace.workspaceFolders?.length ? [regenerate] : []),
      );
      if (choice === regenerate) {
        await vscode.commands.executeCommand("skillNinja.updateInstruction");
      }
      return choice;
    },
    showDetails: () => skillStateChannel.show(true),
  });
  const storedGitignoreRoots = context.workspaceState.get<unknown>(
    "gitignoreManagedRoots",
    [],
  );
  const initialGitignoreRoots = [
    ...(Array.isArray(storedGitignoreRoots) ? storedGitignoreRoots : [])
      .filter((value) => typeof value === "string" && path.isAbsolute(value))
      .map((value) => vscode.Uri.file(value)),
    ...currentGitignoreRoots(),
  ];
  // 自動検出しただけの workspace root は、.gitignore の管理ブロックを書く対象にしない
  setSkillGitignoreRootPolicy((rootUri) => {
    const key = normalizeFileSystemPath(rootUri.fsPath);
    return currentGitignoreRoots().some(
      (candidate) => normalizeFileSystemPath(candidate.fsPath) === key,
    );
  });
  context.subscriptions.push({
    dispose: () => setSkillGitignoreRootPolicy(undefined),
  });
  const gitignoreInventory = createGitignoreInventory({
    initialRoots: initialGitignoreRoots,
    currentRoots: currentGitignoreRoots,
    reconcile: (current, previous) =>
      reconcileSkillGitignores(current, previous, vscode.workspace),
    save: (roots) =>
      context.workspaceState.update(
        "gitignoreManagedRoots",
        roots.map((root) => root.fsPath),
      ),
    onFailure: () =>
      skillStateChannel.appendLine("[Gitignore] inventory-update-failed"),
  });
  const gitignoreFailures = new Map<
    string,
    { root: vscode.Uri; result: GitignoreSyncResult }
  >();
  /** cleanup は管理ブロックを外す側の失敗。自動管理オフ、または現在の root ではない場合。 */
  function describeGitignoreRoot(root: vscode.Uri): {
    enabled: boolean;
    isCurrent: boolean;
    cleanup: boolean;
  } {
    const enabled = vscode.workspace
      .getConfiguration("skillNinja", root)
      .get<boolean>(GITIGNORE_SETTING, true);
    const key = normalizeFileSystemPath(root.fsPath);
    const isCurrent = currentGitignoreRoots().some(
      (candidate) => normalizeFileSystemPath(candidate.fsPath) === key,
    );
    return { enabled, isCurrent, cleanup: !enabled || !isCurrent };
  }
  async function disableGitignoreManagement(root: vscode.Uri): Promise<void> {
    const japanese = isJapanese();
    try {
      await vscode.workspace
        .getConfiguration("skillNinja", root)
        .update(
          GITIGNORE_SETTING,
          false,
          vscode.ConfigurationTarget.WorkspaceFolder,
        );
    } catch {
      // 下の実効値の確認で失敗として扱う
    }
    // resource スコープの設定は、書き込んだ場所より優先度の高い値で上書きされ得る
    const stillEnabled = vscode.workspace
      .getConfiguration("skillNinja", root)
      .get<boolean>(GITIGNORE_SETTING, true);
    if (stillEnabled) {
      void vscode.window.showWarningMessage(
        japanese
          ? "skillNinja.autoManageGitignore をオフにできませんでした。より優先度の高い設定を確認してください。"
          : "Could not turn off skillNinja.autoManageGitignore. Check for a higher-priority setting.",
      );
    }
  }
  const gitignoreFeedback = createOutputWriteFeedback({
    log: (_key, result) =>
      skillStateChannel.appendLine(`[Gitignore ${result}]`),
    detailsAction: messages.actionShowDetails,
    warn: async (action, key) => {
      const failure = gitignoreFailures.get(key);
      if (!failure) {
        return undefined;
      }
      const { root, result } = failure;
      const japanese = isJapanese();
      const { enabled, isCurrent, cleanup } = describeGitignoreRoot(root);
      const lockAction = japanese ? "ロックを表示" : "Reveal Lock File";
      const disableAction = japanese
        ? "自動管理をオフ"
        : "Turn Off Auto-manage";
      const actions = [action];
      if (result.reason === "busy" || result.warning === "cleanup-failed") {
        actions.push(lockAction);
      }
      if (enabled && isCurrent) {
        actions.push(disableAction);
      }
      const choice = await vscode.window.showWarningMessage(
        formatGitignoreFailure(result, {
          rootLabel: vscode.workspace.asRelativePath(root, true),
          japanese,
          cleanup,
        }),
        ...actions,
      );
      if (choice === lockAction) {
        const lockUri = vscode.Uri.joinPath(root, GITIGNORE_LOCK_NAME);
        try {
          await vscode.workspace.fs.stat(lockUri);
          await vscode.commands.executeCommand("revealFileInOS", lockUri);
        } catch {
          await vscode.commands.executeCommand("revealFileInOS", root);
        }
      } else if (choice === disableAction) {
        await disableGitignoreManagement(root);
      }
      return choice;
    },
    showDetails: () => skillStateChannel.show(true),
  });
  context.subscriptions.push(
    new vscode.Disposable(
      observeGitignoreSynchronization((root, result) => {
        if (!isContextActive()) {
          return;
        }
        if (
          (result.status === "updated" || result.status === "unchanged") &&
          result.managedBlock
        ) {
          void gitignoreInventory.remember(root);
        }
        const failed = result.status === "failed" || !!result.warning;
        const gitignoreKey = normalizeFileSystemPath(root.fsPath);
        if (failed) {
          skillStateChannel.appendLine(
            `[Gitignore] ${result.warning || result.reason || "io-failure"}`,
          );
          gitignoreFailures.set(gitignoreKey, { root, result });
        } else {
          gitignoreFailures.delete(gitignoreKey);
        }
        gitignoreFeedback.record(
          gitignoreKey,
          failed ? "failed" : "updated",
          failed
            ? `${describeGitignoreRoot(root).cleanup ? "cleanup" : "sync"}|${result.reason ?? ""}|${result.warning ?? ""}`
            : "",
        );
      }),
    ),
  );
  context.subscriptions.push(
    new vscode.Disposable(
      observeOutputWrites(context, (entries) => {
        if (isContextActive()) {
          outputWriteFeedback.recordBatch(
            entries.map(({ uri, result }) => ({
              key: normalizeFileSystemPath(uri.fsPath),
              result,
            })),
          );
        }
      }),
    ),
  );

  // 設定値のマイグレーション（旧フォーマット名 → 新フォーマット名）
  const formatMigrated = migrateOutputFormatSetting();

  let skillIndex: SkillIndex | undefined;

  // 最近インストールしたスキル（🆕 表示用）
  const recentlyInstalled = new Set<string>();
  const recentInstallTimeouts = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  // ステータスバーアイテム
  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  context.subscriptions.push(statusBarItem);
  context.subscriptions.push(
    new vscode.Disposable(() => {
      for (const timeout of recentInstallTimeouts.values()) {
        clearTimeout(timeout);
      }
      recentInstallTimeouts.clear();
      recentlyInstalled.clear();
    }),
  );

  // バージョンアップ時のメタデータ再抽出
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  let initialSyncSettled = false;
  let initialSyncTimer: ReturnType<typeof setTimeout> | undefined;
  const deferredInstructionRoots = new Set<string>();
  let staleSourceIndexCheckCompletedThisSession = false;
  let rateLimitResumeTimer: ReturnType<typeof setTimeout> | undefined;
  let scheduledResumeAttempts = 0;
  let resumeInFlight: Promise<SkillIndex> | undefined;
  let staleUpdateQueue: Promise<unknown> = Promise.resolve();
  const MAX_SCHEDULED_RESUME_ATTEMPTS = 3;
  context.subscriptions.push({
    dispose: () => clearTimeout(rateLimitResumeTimer),
  });

  function isContextActive(): boolean {
    return activeContext === context && !extensionShuttingDown;
  }

  async function flushDeferredInstructionUpdates(): Promise<void> {
    if (!workspaceFolder || !isContextActive()) {
      deferredInstructionRoots.clear();
      return;
    }

    if (deferredInstructionRoots.size === 0) {
      return;
    }

    const roots = await getManagedSkillRoots(workspaceFolder.uri);
    const pendingRootPaths = [...deferredInstructionRoots];
    deferredInstructionRoots.clear();

    for (const rootPath of pendingRootPaths) {
      const root = roots.find(
        (candidate) =>
          normalizeFileSystemPath(candidate.rootPath) ===
          normalizeFileSystemPath(rootPath),
      );
      if (!root) {
        continue;
      }

      await updateInstructionFileForRoot(root, context);
    }
  }

  async function settleInitialSync(): Promise<void> {
    if (initialSyncSettled) {
      return;
    }

    initialSyncSettled = true;
    if (initialSyncTimer) {
      clearTimeout(initialSyncTimer);
      initialSyncTimer = undefined;
    }

    setViewRegistrationContext({ initialSyncPending: false });
    await flushDeferredInstructionUpdates();
    if (isContextActive()) {
      refreshInstalledViews();
    }
  }

  setViewRegistrationContext({ initialSyncPending: true });
  initialSyncTimer = setTimeout(() => {
    void settleInitialSync();
  }, 3000);
  context.subscriptions.push(
    new vscode.Disposable(() => {
      if (initialSyncTimer) {
        clearTimeout(initialSyncTimer);
        initialSyncTimer = undefined;
      }
      deferredInstructionRoots.clear();
    }),
  );

  async function refreshViewRegistrationContext(): Promise<void> {
    if (!isContextActive()) {
      return;
    }
    const decision = await getEffectiveOwnership(context);
    if (!isContextActive()) {
      return;
    }
    setViewRegistrationContext({
      owner: decision.owner,
      ownerReason: decision.reason,
    });
  }

  void refreshViewRegistrationContext();

  void notifyIncompleteSkillsOnce(context, workspaceFolder?.uri);
  void notifyRootLevelArtifactsOnce(context, workspaceFolder?.uri);

  loadSkillIndex(context).then(async (index: SkillIndex) => {
    skillIndex = index;
    console.log(`Loaded ${index.skills.length} skills from index`);

    // インストール済みスキルのインデックス整合性チェック
    if (workspaceFolder) {
      const installedEntries = await getManagedInstalledEntries(
        workspaceFolder.uri,
      );
      const missingEntries: ReinstallEntry[] = [];
      for (const entry of installedEntries) {
        if (!shouldWarnManagedInstalledSkillMissingFromIndex(entry)) {
          continue;
        }
        const skill = findIndexedSkillForInstalledMeta(
          index.skills,
          entry.meta,
        );
        if (!skill) {
          missingEntries.push(entry);
        }
      }

      if (
        missingEntries.length > 0 &&
        !context.workspaceState.get<boolean>(
          MISSING_INDEX_WARNING_DISMISSED_KEY,
        )
      ) {
        // 応答を待つ間も起動時の鮮度チェックは進める
        void warnMissingSkills(index, missingEntries).catch((error) => {
          console.warn(
            "[Skill Ninja] Failed to warn about missing skills:",
            error,
          );
        });
      }
    }

    skillIndex = await checkStaleSourceIndexesOnStartup(skillIndex || index);
  });

  // 統合ワークスペーススキルビュー
  const workspaceProvider = new WorkspaceSkillsProvider(
    workspaceFolder?.uri,
    recentlyInstalled,
  );
  const userGlobalProvider = new UserGlobalSkillsProvider(
    workspaceFolder?.uri,
    recentlyInstalled,
  );
  const browseProvider = new BrowseSkillsProvider(context);

  function refreshInstalledViews(): void {
    const activeWorkspaceUri = getActiveWorkspaceUri();
    invalidateVisibleSkillsCache();
    workspaceProvider.setWorkspaceUri(activeWorkspaceUri);
    userGlobalProvider.setWorkspaceUri(activeWorkspaceUri);
    workspaceProvider.refresh();
    userGlobalProvider.refresh();
  }

  function refreshAllViews(): void {
    refreshInstalledViews();
    browseProvider.refresh();
  }

  /** 絞り込み・並べ替えをビューへ反映する。既定から外れている間はタイトルのアイコンを塗りつぶしにする。 */
  function applyViewOptions(
    scope: SkillViewScope,
    options: SkillViewOptions,
  ): void {
    setSkillViewOptions(scope, options);
    void vscode.commands.executeCommand(
      "setContext",
      VIEW_FILTER_CONTEXT_KEYS[scope],
      options.filter !== "all" || options.sort !== "default",
    );
    // 絞り込み中であることをビュー上に出す。忘れたまま「スキルが無い」と誤解しないため
    const message = describeViewOptions(scope, options);
    if (scope === "local") {
      installedTreeView.message = message;
      userGlobalTreeView.message = message;
      workspaceProvider.refresh();
      userGlobalProvider.refresh();
    } else {
      browseTreeView.message = message;
      browseProvider.refreshView();
    }
  }

  applyBulkInstallSideEffects = async (roots: SkillRoot[]) => {
    await updateInstructionFilesForRoots(roots);
    refreshAllViews();
  };

  function isSharedSourcesManifestEnabled(): boolean {
    return vscode.workspace
      .getConfiguration("skillNinja")
      .get<boolean>("useSharedSourcesManifest", false);
  }

  async function getRemoteSourceIndex(
    forceReload: boolean = false,
  ): Promise<SkillIndex> {
    if (forceReload || isSharedSourcesManifestEnabled() || !skillIndex) {
      skillIndex = await loadSkillIndex(context);
    }

    if (!skillIndex) {
      throw new Error("Skill index is not available.");
    }

    return skillIndex;
  }

  async function checkStaleSourceIndexesOnStartup(
    index: SkillIndex,
  ): Promise<SkillIndex> {
    if (staleSourceIndexCheckCompletedThisSession) {
      return index;
    }

    staleSourceIndexCheckCompletedThisSession = true;

    try {
      const config = vscode.workspace.getConfiguration("skillNinja");
      const mode = normalizeStaleSourceIndexUpdateMode(
        config.get<string>("staleSourceIndexUpdateMode"),
      );

      // 持ち越し中の source は再開側が扱うので、同じ起動でもう一度聞かない。
      // すぐ再開するものか、再開を予約できるものだけで、それ以外は通常の「古い」確認に残す
      const pendingResume = readRateLimitResumeState();
      const resumable =
        pendingResume &&
        !isRateLimitResumeExpired(pendingResume) &&
        decideResumeRun(pendingResume, { mode }) !== "skip"
          ? pendingResume
          : undefined;
      const armed = resumable ? armRateLimitResume(resumable) : false;
      const carriedOver = new Set(
        resumable
          ? armed
            ? resumable.sourceIds
            : getDueSourceIds(resumable)
          : [],
      );
      const resumedIndex = await resumeRateLimitedSourceIndexUpdate(index);

      // 再試行しても結果が変わらない失敗を起動のたびに繰り返さない
      const staleSources = filterEligibleEntries(
        getStaleSources(resumedIndex),
        pruneFailureState(readSourceFailureState(), resumedIndex.sources),
      ).filter((entry) => !carriedOver.has(entry.source.id));
      const today = getUtcDateKey();
      const decision = decideStaleSourceIndexAction({
        mode,
        staleSourceCount: staleSources.length,
        lastPromptDate: context.globalState.get<string>(
          LAST_STALE_SOURCE_INDEX_PROMPT_DATE_KEY,
        ),
        today,
      });

      if (decision.kind === "skip") {
        return resumedIndex;
      }

      if (decision.kind === "prompt") {
        await context.globalState.update(
          LAST_STALE_SOURCE_INDEX_PROMPT_DATE_KEY,
          today,
        );

        const action = await vscode.window.showWarningMessage(
          messages.staleSourceIndexPrompt(
            staleSources.length,
            formatStaleSourceSummary(staleSources),
          ),
          messages.actionUpdateNow(),
          messages.actionLater(),
        );
        if (action !== messages.actionUpdateNow()) {
          // 確認中にタイマーが更新していても、古い内容へ戻さない
          return skillIndex ?? resumedIndex;
        }
      }

      // 「今すぐ更新」を選んだ場合は利用者の操作として、失敗を毎回知らせる
      return await updateStaleSourceIndexes(
        skillIndex ?? resumedIndex,
        staleSources,
        { automatic: decision.kind !== "prompt" },
      );
    } catch (error) {
      console.warn("[Skill Ninja] Stale source index check failed:", error);
      return index;
    }
  }

  const sourceResumeStore = createSourceResumeStore({
    directory: () => context.globalStorageUri.fsPath,
    legacy: () =>
      context.globalState.get<unknown>(SOURCE_INDEX_RATE_LIMIT_RESUME_KEY),
  });

  function readRateLimitResumeState(): RateLimitResumeState | undefined {
    return sourceResumeStore.read();
  }

  function formatRateLimitResetAt(resetAt: string | undefined): string {
    return resetAt
      ? formatSourceIndexResetAt(resetAt, vscode.env.language)
      : "-";
  }

  function formatRateLimitNextRetry(state: RateLimitResumeState): string {
    const next = getNextRetryTime(state);
    return formatRateLimitResetAt(
      next === undefined ? state.resetAt : new Date(next).toISOString(),
    );
  }

  /** 別 window の分を消さないよう、最新の記録に対して変更する */
  async function changeRateLimitResumeState(
    mutate: (
      current: RateLimitResumeState | undefined,
    ) => RateLimitResumeState | undefined,
  ): Promise<RateLimitResumeState | undefined> {
    let state: RateLimitResumeState | undefined;
    try {
      state = await sourceResumeStore.update(mutate);
    } catch (error) {
      console.warn("[Skill Ninja] Could not save the resume record:", error);
      return readRateLimitResumeState();
    }
    if (!state) {
      scheduledResumeAttempts = 0;
    }
    armRateLimitResume(state);
    return state;
  }

  /**
   * rate limit の reset 後に、この window のうちに再開する。
   * 予約できたときだけ「{time} 以降に再試行します」と言える
   */
  function armRateLimitResume(
    state: RateLimitResumeState | undefined,
  ): boolean {
    clearTimeout(rateLimitResumeTimer);
    rateLimitResumeTimer = undefined;
    if (
      !state ||
      state.reason !== "rate-limit" ||
      decideResumeRun(state, {
        mode: normalizeStaleSourceIndexUpdateMode(
          vscode.workspace
            .getConfiguration("skillNinja")
            .get<string>("staleSourceIndexUpdateMode"),
        ),
      }) === "skip"
    ) {
      return false;
    }

    // まだ来ていない最も早い再試行時刻で予約する
    const due = getNextRetryTime(state);
    if (due === undefined) {
      return false;
    }
    // 解除直後の失敗で回り続けないよう、間を空けて回数も限る
    const delay = Math.max(due - Date.now() + 5000, 60_000);
    if (
      delay > 2 * RATE_LIMIT_RESUME_FALLBACK_DELAY_MS ||
      scheduledResumeAttempts >= MAX_SCHEDULED_RESUME_ATTEMPTS
    ) {
      return false;
    }
    rateLimitResumeTimer = setTimeout(() => {
      rateLimitResumeTimer = undefined;
      if (!isContextActive()) {
        return;
      }
      scheduledResumeAttempts += 1;
      void (async () => {
        const index = await getRemoteSourceIndex();
        if (!isContextActive()) {
          return;
        }
        skillIndex = await resumeRateLimitedSourceIndexUpdate(index);
        browseProvider.setIndex(skillIndex);
      })().catch((error) =>
        console.warn("[Skill Ninja] Scheduled resume failed:", error),
      );
    }, delay);
    return true;
  }

  async function notifySsoLimit(
    name: string,
    error: GitHubResponseError,
    options: { retryAt?: string; retry?: () => unknown },
  ): Promise<void> {
    const retryNow = messages.actionRetryNow();
    const details = messages.actionShowDetails();
    // gh の token は手順の中で再試行を案内するので「手動で」は重ねない
    const next = options.retryAt
      ? messages.githubRetriesAfter(options.retryAt)
      : needsSsoSessionRefresh(error) && options.retry
        ? ""
        : messages.githubUpdateManually();
    const action = await showSsoNotice(
      ssoNoticeSeams,
      error,
      [messages.githubSsoLimitNotice(name, error.ssoCause!.owner), next]
        .filter(Boolean)
        .join(" "),
      {
        retryAction: options.retry ? retryNow : undefined,
        actions: [details],
      },
    );
    if (action === retryNow) {
      await options.retry?.();
    } else if (action === details) {
      sourceIndexChannel.show(true);
    }
  }

  /** 自動の通知は同じ原因につき 1 日 1 回。利用者の操作では毎回 true */
  async function shouldShowFailureNotice(
    error: unknown,
    automatic: boolean,
  ): Promise<boolean> {
    if (!automatic) {
      return true;
    }
    const claim = claimDailyNotice(
      context.globalState.get<unknown>(SOURCE_FAILURE_NOTICE_DAYS_KEY),
      getFailureNoticeKey(error),
      getUtcDateKey(),
    );
    await context.globalState.update(
      SOURCE_FAILURE_NOTICE_DAYS_KEY,
      claim.days,
    );
    return claim.notify;
  }

  function toStaleSourceInfos(
    index: SkillIndex,
    sourceIds: readonly string[],
  ): StaleSourceInfo[] {
    const sourcesById = new Map(
      index.sources.map((source) => [source.id, source]),
    );

    return sourceIds
      .map((sourceId) => sourcesById.get(sourceId))
      .filter((source): source is Source => Boolean(source))
      .map((source) => ({ source, ...getSourceIndexAgeDays(source) }));
  }

  /**
   * rate limit で中断した更新を、reset 後に再開する。
   * バックグラウンドで約束した action なので、成功も失敗も可視面へ出す。
   */
  /** タイマー・起動・手動が同じ持ち越し分を二重に走査しないようにする */
  function resumeRateLimitedSourceIndexUpdate(
    index: SkillIndex,
    options: { manual?: boolean } = {},
  ): Promise<SkillIndex> {
    if (options.manual) {
      scheduledResumeAttempts = 0;
      if (resumeInFlight) {
        vscode.window.showInformationMessage(
          messages.staleSourceIndexUpdating(),
        );
      }
    }
    resumeInFlight ??= runRateLimitedResume(index, options).finally(() => {
      resumeInFlight = undefined;
    });
    return resumeInFlight;
  }

  async function runRateLimitedResume(
    index: SkillIndex,
    options: { manual?: boolean },
  ): Promise<SkillIndex> {
    const state = readRateLimitResumeState();
    if (!state) {
      if (options.manual) {
        vscode.window.showInformationMessage(
          messages.sourceIndexRateLimitResumeNothing(),
        );
      }
      return index;
    }

    // 期限切れを残すと、手動再開が永久に not ready のままになる
    if (isRateLimitResumeExpired(state)) {
      await changeRateLimitResumeState((current) =>
        current && !isRateLimitResumeExpired(current) ? current : undefined,
      );
      if (options.manual) {
        vscode.window.showInformationMessage(
          messages.sourceIndexRateLimitResumeNothing(),
        );
      }
      return index;
    }

    const run = decideResumeRun(state, {
      mode: normalizeStaleSourceIndexUpdateMode(
        vscode.workspace
          .getConfiguration("skillNinja")
          .get<string>("staleSourceIndexUpdateMode"),
      ),
      manual: options.manual,
    });
    if (run === "skip") {
      return index;
    }

    if (!shouldResumeRateLimitedUpdate(state)) {
      armRateLimitResume(state);
      if (options.manual) {
        vscode.window.showWarningMessage(
          messages.sourceIndexRateLimitResumeNotReady(
            formatRateLimitNextRetry(state),
          ),
        );
      }
      return index;
    }

    // 別の window の再開と重ねて走査しない
    try {
      return await withLockFile(
        {
          lockPath: path.join(
            context.globalStorageUri.fsPath,
            SOURCE_RESUME_LOCK_NAME,
          ),
        },
        "yamapan.agent-skill-ninja",
        () => resumeDueSources(index, run, options),
      );
    } catch (error) {
      if (
        (error as { message?: unknown }).message !==
        SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE
      ) {
        throw error;
      }
      armRateLimitResume(readRateLimitResumeState());
      if (options.manual) {
        vscode.window.showInformationMessage(
          messages.staleSourceIndexUpdating(),
        );
      }
      return index;
    }
  }

  async function resumeDueSources(
    staleIndex: SkillIndex,
    run: "silent" | "notify",
    options: { manual?: boolean },
  ): Promise<SkillIndex> {
    // 待っている間に別の window が済ませた分は扱わない。
    // 別の window が足した source を消さないよう、index も読み直す
    const index = await loadSkillIndex(context).catch(() => staleIndex);
    const state = readRateLimitResumeState();
    const dueIds = state ? getDueSourceIds(state) : [];
    const allPending = toStaleSourceInfos(index, dueIds);
    const pending = options.manual
      ? allPending
      : filterEligibleEntries(
          allPending,
          pruneFailureState(readSourceFailureState(), index.sources),
        );
    if (!state || pending.length === 0) {
      if (state) {
        const due = new Set(dueIds);
        await changeRateLimitResumeState((current) => {
          if (!current) {
            return undefined;
          }
          // 評価した後に別の window が持ち越し直した分は残す
          const stillDue = new Set(getDueSourceIds(current));
          return createRateLimitResumeState(
            current.sourceIds.filter(
              (id) => !due.has(id) || !stillDue.has(id),
            ),
            current,
            new Date(current.savedAt),
          );
        });
      }
      if (options.manual) {
        vscode.window.showInformationMessage(
          messages.sourceIndexRateLimitResumeNothing(),
        );
      }
      return index;
    }

    sourceIndexChannel.appendLine(
      `[${new Date().toISOString()}] ${messages.sourceIndexRateLimitResumeStarted(
        pending.length,
      )}`,
    );
    if (options.manual) {
      vscode.window.showInformationMessage(
        messages.sourceIndexRateLimitResumeStarted(pending.length),
      );
    }

    return await updateStaleSourceIndexes(index, pending, {
      silent: run === "silent",
      automatic: !options.manual,
    });
  }

  function readSourceFailureState(): SourceFailureState {
    return normalizeFailureState(
      context.globalState.get<unknown>(SOURCE_INDEX_FAILURES_KEY),
    );
  }

  async function writeSourceFailureState(
    state: SourceFailureState,
  ): Promise<void> {
    await context.globalState.update(SOURCE_INDEX_FAILURES_KEY, state);
  }

  /** 手動更新は成功した source だけ lastIndexedAt が進むので、前後を比べて失敗記録と持ち越しを解除する。 */
  async function forgetRecoveredSourceFailures(
    before: SkillIndex,
    after: SkillIndex,
  ): Promise<void> {
    const pending = readRateLimitResumeState();
    if (pending) {
      const previous = new Map(
        before.sources.map((source) => [source.id, source.lastIndexedAt]),
      );
      const updated = new Set(
        after.sources
          .filter((source) => source.lastIndexedAt !== previous.get(source.id))
          .map((source) => source.id),
      );
      if (pending.sourceIds.some((id) => updated.has(id))) {
        await changeRateLimitResumeState((current) =>
          current
            ? createRateLimitResumeState(
                current.sourceIds.filter((id) => !updated.has(id)),
                current,
                new Date(current.savedAt),
              )
            : undefined,
        );
      }
    }
    const current = readSourceFailureState();
    const next = clearRecoveredSources(current, before.sources, after.sources);
    if (next !== current) {
      await writeSourceFailureState(next);
    }
  }

  function describeSourceScanFailure(
    kind: SourceScanFailureKind,
    source: Source,
  ): string {
    switch (kind) {
      case "empty-scan":
        return messages.sourceIndexFailureEmptyScan();
      case "not-found": {
        const repository = /github\.com\/([^/]+\/[^/#?]+)/.exec(source.url);
        return messages.sourceIndexFailureNotFound(
          repository ? repository[1].replace(/\.git$/, "") : source.url,
        );
      }
      case "identity-changed":
        return messages.sourceIndexFailureIdentityChanged();
    }
  }

  async function notifySourceUnavailable(
    source: Source,
    kind: SourceScanFailureKind,
  ): Promise<void> {
    const detailAction = messages.actionShowDetails();
    const openAction = messages.actionOpenSourceUrl();
    const skipAction = messages.actionSkipSource();
    const removeAction = messages.actionRemove();
    const action = await vscode.window.showWarningMessage(
      messages.sourceIndexSourceUnavailable(
        getSourceDisplayName(source),
        describeSourceScanFailure(kind, source),
      ),
      detailAction,
      openAction,
      skipAction,
      removeAction,
    );
    if (action === detailAction) {
      sourceIndexChannel.show(true);
    } else if (action === openAction) {
      await vscode.env.openExternal(vscode.Uri.parse(source.url));
    } else if (action === skipAction) {
      await writeSourceFailureState(
        muteSource(readSourceFailureState(), source),
      );
      vscode.window.showInformationMessage(
        messages.sourceIndexSourceSkipped(getSourceDisplayName(source)),
      );
    } else if (action === removeAction) {
      await vscode.commands.executeCommand("skillNinja.removeSource", {
        source,
      });
    }
  }

  /** 自動の更新を止めるべき状態（設定が never、または対象がすべて上限の解除待ち） */
  /** 自動の更新で扱ってよい source。設定が never なら無し、解除前の持ち越しは除く */
  function getAutomaticCandidates(
    entries: StaleSourceInfo[],
  ): StaleSourceInfo[] {
    const mode = normalizeStaleSourceIndexUpdateMode(
      vscode.workspace
        .getConfiguration("skillNinja")
        .get<string>("staleSourceIndexUpdateMode"),
    );
    if (mode === "never") {
      return [];
    }
    const state = readRateLimitResumeState();
    if (!state || isRateLimitResumeExpired(state)) {
      return entries;
    }
    const due = new Set(getDueSourceIds(state));
    return entries.filter(
      (entry) =>
        !state.sourceIds.includes(entry.source.id) || due.has(entry.source.id),
    );
  }

  /** タイマー、起動時、再試行の更新が重ならないように順に実行する */
  function updateStaleSourceIndexes(
    index: SkillIndex,
    allStaleSources: StaleSourceInfo[],
    options: { silent?: boolean; automatic?: boolean } = {},
  ): Promise<SkillIndex> {
    const run = staleUpdateQueue.then(() =>
      runStaleSourceUpdate(index, allStaleSources, options),
    );
    staleUpdateQueue = run.catch(() => undefined);
    return run;
  }

  async function runStaleSourceUpdate(
    index: SkillIndex,
    allStaleSources: StaleSourceInfo[],
    options: { silent?: boolean; automatic?: boolean },
  ): Promise<SkillIndex> {
    // 順番を待つ間に終了・設定変更・上限に当たっていたら、自動の分は始めない
    if (!isContextActive()) {
      return index;
    }
    const candidates = options.automatic
      ? getAutomaticCandidates(allStaleSources)
      : allStaleSources;
    if (candidates.length === 0) {
      return index;
    }
    const { selected: staleSources, deferred } =
      selectStaleSourcesForRun(candidates);

    sourceIndexChannel.appendLine(
      `[${new Date().toISOString()}] Updating ${staleSources.length} stale source index(es)`,
    );
    for (const entry of deferred) {
      sourceIndexChannel.appendLine(
        `[DEFERRED] ${getSourceDisplayName(entry.source)}`,
      );
    }

    const batchResult = await vscode.window.withProgress(
      {
        location: options.silent
          ? vscode.ProgressLocation.Window
          : vscode.ProgressLocation.Notification,
        title: messages.staleSourceIndexUpdating(),
        cancellable: false,
      },
      async (progress) =>
        runSourceIndexUpdateBatch(
          staleSources,
          index,
          async (currentIndex, entry) =>
            // 走査の間に削除された source は失敗として扱わない。終了後は始めない
            !isContextActive() ||
            !currentIndex.sources.some(
              (source) => source.id === entry.source.id,
            )
              ? currentIndex
              : updateIndexFromSingleSource(
                  context,
                  currentIndex,
                  entry.source.id,
                  {
                    report(value) {
                      progress.report({
                        ...value,
                        increment: scaleSourceIndexProgressIncrement(
                          staleSources.length,
                          value.increment,
                        ),
                      });
                    },
                  },
                  () => !isContextActive(),
                ),
          (entry) => getSourceOwner(entry.source.url),
        ),
    );

    const { value: nextIndex, succeeded, failures, skipped } = batchResult;
    if (!isContextActive()) {
      return index;
    }
    let failureState = pruneFailureState(
      readSourceFailureState(),
      nextIndex.sources,
    );
    for (const entry of succeeded) {
      sourceIndexChannel.appendLine(
        `[OK] ${getSourceDisplayName(entry.source)}`,
      );
      failureState = clearFailure(failureState, entry.source.id);
    }
    // 同じ原因で通知済みの失敗はログのみ。認証・通信系は自動なら 1 日 1 回通知する
    const transientFailures: typeof failures = [];
    const unavailableToNotify: Array<{
      source: Source;
      kind: SourceScanFailureKind;
    }> = [];
    for (const failure of failures) {
      // GitHub の失敗は 1 行に状況をまとめる
      sourceIndexChannel.appendLine(
        isGitHubResponseError(failure.error)
          ? `[FAILED] ${formatGitHubFailureLogLine(failure.entry.source.id, failure.error)}`
          : `[FAILED] ${getSourceDisplayName(failure.entry.source)}: ${formatStaleSourceFailureReason(failure.error)}`,
      );
      console.warn(
        `[Skill Ninja] Failed to update stale source ${failure.entry.source.id}:`,
        failure.error,
      );
      const kind = classifyPersistentFailure(failure.error);
      if (!kind) {
        transientFailures.push(failure);
        continue;
      }
      const recorded = recordPersistentFailure(
        failureState,
        failure.entry.source,
        kind,
        new Date(),
        unavailableToNotify.length < MAX_SOURCE_UNAVAILABLE_NOTICES,
      );
      failureState = recorded.state;
      if (recorded.shouldNotify) {
        unavailableToNotify.push({ source: failure.entry.source, kind });
      }
    }
    await writeSourceFailureState(failureState);
    for (const item of unavailableToNotify) {
      void notifySourceUnavailable(item.source, item.kind).catch(
        () => undefined,
      );
    }
    for (const entry of skipped) {
      sourceIndexChannel.appendLine(
        `[SKIPPED] ${getSourceDisplayName(entry.source)}`,
      );
    }

    const updatedCount = succeeded.length;
    if (updatedCount > 0) {
      scheduledResumeAttempts = 0;
    }
    browseProvider.refresh();

    if (updatedCount > 0) {
      skillIndex = nextIndex;
    }

    const deferral = await saveRateLimitResumeStateFromBatch(
      batchResult,
      deferred,
      options,
    );
    const automatic = options.automatic === true;

    const isSsoLimitError = (error: unknown): error is GitHubResponseError =>
      Boolean(getOwnerLimit(error));
    // SSO の失敗は owner ごとに 1 回ずつ案内する
    const ssoFailures = new Map<string, (typeof failures)[number]>();
    for (const failure of failures) {
      const limit = getOwnerLimit(failure.error);
      if (limit && !ssoFailures.has(limit.owner)) {
        ssoFailures.set(limit.owner, failure);
      }
    }
    for (const [owner, ssoFailure] of [...ssoFailures].slice(
      0,
      MAX_SSO_OWNER_NOTICES,
    )) {
      if (!(await shouldShowFailureNotice(ssoFailure.error, automatic))) {
        continue;
      }
      const retryIds = [
        ssoFailure.entry.source.id,
        ...batchResult.deferredByOwner
          .filter((item) => getSourceOwner(item.entry.source.url) === owner)
          .map((item) => item.entry.source.id),
      ];
      const scheduledAt =
        deferral?.state.retryAt?.[ssoFailure.entry.source.id] ??
        readRateLimitResumeState()?.retryAt?.[ssoFailure.entry.source.id];
      const retryAt =
        rateLimitResumeTimer !== undefined && scheduledAt
          ? formatRateLimitResetAt(scheduledAt)
          : undefined;
      void notifySsoLimit(
        getSourceDisplayName(ssoFailure.entry.source),
        ssoFailure.error as GitHubResponseError,
        {
          retryAt,
          retry: async () => {
            const current = await getRemoteSourceIndex();
            const entries = toStaleSourceInfos(current, [
              ...new Set(retryIds),
            ]);
            if (entries.length > 0) {
              skillIndex = await updateStaleSourceIndexes(current, entries);
              browseProvider.refresh();
            }
          },
        },
      ).catch((noticeError) =>
        console.warn("[Skill Ninja] SSO notice failed:", noticeError),
      );
    }

    if (
      !options.silent &&
      getSourceIndexUpdateNotificationKind(failures.length) === "success"
    ) {
      vscode.window.showInformationMessage(
        messages.staleSourceIndexUpdated(updatedCount, allStaleSources.length),
      );
    }

    // SSO の失敗は SSO の案内に含める。それ以外の持ち越しは別に知らせる
    if (deferral && !isSsoLimitError(deferral.error)) {
      await notifyRateLimitDeferred(deferral, automatic);
    }

    // SSO と持ち越しで知らせた失敗は重ねない。別の原因の失敗は黙らせない
    const otherFailures = transientFailures.filter(
      (failure) =>
        !isSsoLimitError(failure.error) &&
        !(
          options.silent &&
          deferral &&
          isGitHubResponseError(failure.error) &&
          failure.error.kind === "rate-limit"
        ),
    );
    // 原因ごとに当日の通知済みかを確かめ、1 つでも新しければ知らせる
    let showOtherFailures = false;
    for (const failure of otherFailures) {
      if (await shouldShowFailureNotice(failure.error, automatic)) {
        showOtherFailures = true;
      }
    }
    if (showOtherFailures) {
      const firstFailure = otherFailures[0];
      const reason = formatStaleSourceFailureReason(firstFailure.error);
      const detailAction = messages.actionShowDetails();
      const authAction = messages.actionConfigureGitHubAuth();
      const firstError = isGitHubResponseError(firstFailure.error)
        ? firstFailure.error
        : undefined;
      const offersSso = Boolean(
        firstError?.ssoAuthorizationUrl ||
          firstError?.ssoCredential === "session",
      );
      const retryAction = offersSso ? messages.actionRetryNow() : undefined;
      const message = messages.staleSourceIndexPartialFailed(
        updatedCount,
        otherFailures.length,
        allStaleSources.length,
        otherFailures
          .slice(0, 3)
          .map((failure) => getSourceDisplayName(failure.entry.source))
          .join(", "),
        reason,
        skipped.length,
      );
      const actions = shouldOfferGitHubAuth(firstFailure.error)
        ? [detailAction, authAction]
        : [detailAction];
      const retryOtherFailures = async () => {
        const current = await getRemoteSourceIndex();
        const retryEntries = toStaleSourceInfos(
          current,
          otherFailures.map((failure) => failure.entry.source.id),
        );
        if (retryEntries.length > 0) {
          skillIndex = await updateStaleSourceIndexes(current, retryEntries);
        }
      };
      // 閉じられるのを待たない。起動時の他の確認を止めない
      void Promise.resolve(
        offersSso && shouldOfferGitHubAuth(firstFailure.error)
          ? showSsoNotice(ssoNoticeSeams, firstError, message, {
              retryAction,
              actions,
            })
          : vscode.window.showWarningMessage(message, ...actions),
      ).then(async (action) => {
        if (action === detailAction) {
          sourceIndexChannel.show(true);
        } else if (retryAction && action === retryAction) {
          await retryOtherFailures();
        } else if (action === authAction) {
          // 認証を直せたら、全件ではなく落ちた source だけを引き直す
          await showAuthHelp({ onRecovered: retryOtherFailures });
        }
      });
    }

    return nextIndex;
  }

  /**
   * 持ち越す source と source ごとの再試行時刻を保存する。
   * 1 回あたりの上限で溢れた分も同じ state に残し、約束した再開を取りこぼさない。
   */
  async function saveRateLimitResumeStateFromBatch(
    batchResult: SourceIndexUpdateBatchResult<StaleSourceInfo, SkillIndex>,
    deferred: StaleSourceInfo[],
    options: { silent?: boolean } = {},
  ): Promise<
    | { state: RateLimitResumeState; error: unknown; count: number }
    | undefined
  > {
    const rateLimitFailure = findBatchRateLimit(batchResult);
    // この window の index に無い source（別の window が追加した分）も判断できるようにする
    const latest = await loadSkillIndex(context).catch(() => batchResult.value);
    const state = await changeRateLimitResumeState((previous) => {
      // 別のバッチや別の window で持ち越し中の source は、その後更新されていなければ残す
      const stillPending = previous
        ? new Set(
            filterEligibleEntries(
              toStaleSourceInfos(latest, previous.sourceIds).filter(
                ({ source }) =>
                  !source.lastIndexedAt ||
                  Date.parse(source.lastIndexedAt) <=
                    Date.parse(previous.savedAt),
              ),
              pruneFailureState(readSourceFailureState(), latest.sources),
            ).map((entry) => entry.source.id),
          )
        : new Set<string>();
      return buildResumeState(batchResult, deferred, previous, {
        silent: options.silent,
        keepPrevious: (id) => stillPending.has(id),
      });
    });
    for (const item of batchResult.deferredByOwner) {
      sourceIndexChannel.appendLine(
        `[DEFERRED-SSO] ${item.entry.source.id} (${item.owner}) until ${state?.retryAt?.[item.entry.source.id] ?? "-"}`,
      );
    }
    if (!state) {
      return undefined;
    }

    if (!rateLimitFailure) {
      sourceIndexChannel.appendLine(`[PENDING] ${state.sourceIds.join(", ")}`);
      return undefined;
    }

    sourceIndexChannel.appendLine(
      `[DEFERRED-RATE-LIMIT] ${state.sourceIds.join(", ")}`,
    );
    const owned = new Set(
      batchResult.deferredByOwner.map((item) => item.entry.source.id),
    );
    const count = new Set(
      [...getSourceIndexUpdateRetryEntries(batchResult), ...deferred]
        .map((entry) => entry.source.id)
        .filter((id) => !owned.has(id)),
    ).size;
    return { state, error: rateLimitFailure.error, count };
  }

  /** rate limit で持ち越したことを知らせる。待たずに返し、起動処理を止めない */
  async function notifyRateLimitDeferred(
    deferral: { state: RateLimitResumeState; error: unknown; count: number },
    automatic: boolean,
  ): Promise<void> {
    const { state, error, count } = deferral;
    if (!(await shouldShowFailureNotice(error, automatic))) {
      return;
    }
    const resumeAction = messages.actionResumeNow();
    const detailsAction = messages.actionShowDetails();
    void vscode.window
      .showWarningMessage(
        messages.sourceIndexRateLimitDeferred(
          count,
          formatRateLimitResetAt(
            isGitHubResponseError(error) ? error.resetAt : state.resetAt,
          ),
        ),
        resumeAction,
        detailsAction,
      )
      .then(async (action) => {
        if (action === resumeAction) {
          await vscode.commands.executeCommand(
            "skillNinja.resumeSourceIndexUpdate",
          );
        } else if (action === detailsAction) {
          sourceIndexChannel.show(true);
        }
      });
  }

  function markRecentlyInstalled(skill: Skill): void {
    const existingTimeout = recentInstallTimeouts.get(skill.name);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    recentlyInstalled.add(skill.name);

    const timeout = setTimeout(() => {
      recentInstallTimeouts.delete(skill.name);
      if (recentlyInstalled.delete(skill.name)) {
        refreshInstalledViews();
      }
    }, 15000);

    recentInstallTimeouts.set(skill.name, timeout);
  }

  async function getManagedRootsForWorkspace(
    workspaceUri: vscode.Uri,
  ): Promise<SkillRoot[]> {
    return getManagedRoots(workspaceUri);
  }

  async function getManagedRoots(
    workspaceUri?: vscode.Uri,
  ): Promise<SkillRoot[]> {
    const roots = await getManagedSkillRoots(workspaceUri);
    return roots.filter((root) => root.isManaged && !root.isReadOnly);
  }

  async function getCurrentUpdateRoots(): Promise<SkillRoot[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const scopes = folders.length
      ? folders.map((folder) => folder.uri)
      : [undefined];
    const roots = new Map<string, SkillRoot>();
    for (const workspaceUri of scopes) {
      for (const root of await getManagedSkillRoots(workspaceUri)) {
        roots.set(
          `${root.scope}:${normalizeFileSystemPath(root.rootPath)}`,
          root,
        );
      }
    }
    return [...roots.values()];
  }

  function getActiveWorkspaceUri(): vscode.Uri | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri;
  }

  function normalizeInstructionPathForSet(filePath: string): string {
    const normalized = filePath.replace(/\\/g, "/");
    return process.platform === "win32" ? normalized.toLowerCase() : normalized;
  }

  function uniqueInstructionPaths(paths: string[]): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const filePath of paths) {
      const normalized = normalizeInstructionPathForSet(filePath);
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      result.push(filePath);
    }
    return result;
  }

  /** v1 在庫。読み出しのみで、書き戻さない（旧バージョンへ戻したときに壊さないため）。 */
  function getStoredManagedInstructionPaths(): string[] {
    const stored = context.workspaceState.get<unknown>(
      LAST_MANAGED_INSTRUCTION_PATHS_KEY,
    );
    return Array.isArray(stored)
      ? stored.filter((entry): entry is string => typeof entry === "string")
      : [];
  }

  /**
   * 管理ブロックを取り除く。catalog は全体が生成物なので、残りが空になったら
   * ファイルごと削除する。instruction ファイルはユーザーが用意したものかもしれないので
   * 空になっても残す。戻り値は lock を取れず処理できなかったパス。
   *
   * plan をそのまま受けるのは、位置引数だと instruction と catalog を取り違えても
   * 型で止まらず、ユーザーの instruction ファイルを削除し得るため。
   */
  async function cleanupOutputFiles(
    plan: Pick<OutputCleanupPlan, "staleInstruction" | "staleCatalog">,
    keepShared: boolean,
  ): Promise<string[]> {
    const targets = [
      ...uniqueInstructionPaths(plan.staleInstruction).map((filePath) => ({
        filePath,
        deleteWhenEmpty: false,
      })),
      ...uniqueInstructionPaths(plan.staleCatalog).map((filePath) => ({
        filePath,
        deleteWhenEmpty: true,
      })),
    ];
    const folderPaths = (vscode.workspace.workspaceFolders || []).map(
      (folder) => folder.uri.fsPath,
    );
    const isWorkspacePath = (filePath: string): boolean =>
      folderPaths.some((folderPath) => isInsidePath(folderPath, filePath));

    const remove = (
      target: { filePath: string; deleteWhenEmpty: boolean },
      beforeMutation: () => Promise<void>,
    ): Promise<void> => {
      return removeSkillSectionFromFile(vscode.Uri.file(target.filePath), {
        keepShared,
        // sibling 拡張が同じファイルへ書いた旧マーカーを巻き添えにしない
        keepLegacyResource: true,
        deleteWhenEmpty: target.deleteWhenEmpty,
        beforeMutation,
      });
    };

    for (const target of targets.filter((entry) =>
      isWorkspacePath(entry.filePath),
    )) {
      // 同じファイルを書く明示コマンドや reconcile と、read-modify-write を重ねない
      await withOutputWriteLock("workspace", (check) => remove(target, check));
    }

    const sharedTargets = targets.filter(
      (entry) => !isWorkspacePath(entry.filePath),
    );
    if (sharedTargets.length === 0) {
      return [];
    }

    const handled = await withOutputWriteLock("userGlobal", async (check) => {
      for (const target of sharedTargets) {
        await remove(target, check);
      }
      return true;
    });

    // lock を取れなかった分は在庫に残し、次の reconcile で再試行する
    return handled ? [] : sharedTargets.map((entry) => entry.filePath);
  }

  function getStoredOutputPathBuckets(): Record<string, OutputPathBucket> {
    return parseOutputPathBuckets(
      context.workspaceState.get<unknown>(LAST_MANAGED_OUTPUT_PATHS_KEY),
    );
  }

  /**
   * D3 移行: `~/.copilot/instructions.md` は VS Code の chat request へ注入されないため
   * 既定の出力先から外した。旧ファイルに残る管理ブロックだけを掃除する。
   */
  function getLegacyOutputPathsToCleanup(): string[] {
    return [
      path.join(
        os.homedir(),
        ".copilot",
        LEGACY_COPILOT_GLOBAL_INSTRUCTION_FILE_NAME,
      ),
    ];
  }

  let outputReconcileInFlight: Promise<void> | undefined;
  let outputReconcileQueued = false;

  /**
   * 出力先の解決 → 不要になったファイルの掃除 → 有効グループの書き出し → 在庫更新
   * を 1 本のパイプラインで行う。起動・設定変更・一括操作すべてここを通す。
   */
  async function reconcileOutputTargets(): Promise<void> {
    const config = vscode.workspace.getConfiguration("skillNinja");
    // 旧 `autoUpdateInstruction: false` は出力を凍結して古い一覧を残していた。
    // 今は「出力しない」と同じ扱いにし、管理ブロックを掃除して終わる。
    const outputsDisabled =
      config.get<boolean>("autoUpdateInstruction") === false;

    const folders = vscode.workspace.workspaceFolders || [];
    const workspaceFolderUris = folders.map((folder) => folder.uri);
    const desired = new Map<
      string,
      { instruction: Set<string>; catalog: Set<string> }
    >();
    const groupsToWrite = new Map<string, ResolvedOutputGroup>();

    const bucketFor = (group: ResolvedOutputGroup): string =>
      group.scope === "workspace" && group.workspaceFolderUri
        ? normalizeFileSystemPath(group.workspaceFolderUri.fsPath)
        : GLOBAL_OUTPUT_BUCKET_KEY;

    const bucketOf = (
      key: string,
    ): { instruction: Set<string>; catalog: Set<string> } => {
      const existing = desired.get(key);
      if (existing) {
        return existing;
      }
      const created = {
        instruction: new Set<string>(),
        catalog: new Set<string>(),
      };
      desired.set(key, created);
      return created;
    };

    // 対象 bucket は空でも登録する。全ターゲットを無効化したときに掃除が走るようにする。
    bucketOf(GLOBAL_OUTPUT_BUCKET_KEY);
    for (const folder of folders) {
      bucketOf(normalizeFileSystemPath(folder.uri.fsPath));
    }

    const collect = async (workspaceUri?: vscode.Uri): Promise<void> => {
      const roots = await getManagedRoots(workspaceUri);
      const groups = await resolveOutputGroups(roots, { workspaceFolderUris });
      for (const group of groups) {
        if (groupsToWrite.has(group.id)) {
          continue;
        }
        groupsToWrite.set(group.id, group);

        const bucket = bucketOf(bucketFor(group));
        bucket.instruction.add(group.instructionPath);
        if (group.format === "ref" && group.catalogUri) {
          bucket.catalog.add(group.catalogUri.fsPath);
        }
      }
    };

    if (outputsDisabled) {
      // desired を空のままにして、前回書いたものを全て掃除対象にする
    } else if (folders.length === 0) {
      await collect(undefined);
    } else {
      for (const folder of folders) {
        await collect(folder.uri);
      }
    }

    if (!outputsDisabled) {
      await announceUndecidedOutputTargets(config, workspaceFolderUris);
    }

    const ownership = await getEffectiveOwnership(context);
    const keepShared =
      config.get<string>("coexistenceMode") !== "independent" &&
      ownership.owner === "sibling";

    const stored = getStoredOutputPathBuckets();
    const desiredRecord: Record<string, OutputPathBucket> = {};
    for (const [bucket, paths] of desired) {
      desiredRecord[bucket] = {
        instruction: [...paths.instruction],
        catalog: [...paths.catalog],
      };
    }

    const plan = planOutputCleanup({
      desired: desiredRecord,
      stored,
      // v1 在庫と、既定から外した旧パスも掃除候補に含める（移行用）
      legacyInstructionPaths: [
        ...getStoredManagedInstructionPaths(),
        ...getLegacyOutputPathsToCleanup(),
      ],
    });

    const unhandledPaths = await cleanupOutputFiles(plan, keepShared);

    await writeOutputGroups([...groupsToWrite.values()], context);

    await context.workspaceState.update(
      LAST_MANAGED_OUTPUT_PATHS_KEY,
      buildOutputInventory({
        buckets: plan.buckets,
        desired: desiredRecord,
        stored,
        unhandledPaths,
      }),
    );
  }

  const ANNOUNCED_OUTPUT_TARGETS_KEY = "skillNinja.announcedOutputTargets";
  /** 表示中の再入だけを抑える。永続化は通知が閉じたあとに行う。 */
  const announcingOutputTargets = new Set<string>();

  /**
   * array モードでは列挙したターゲットだけが書かれる。あとから現れた出力先は
   * 判断されていないだけなので、黙って落とさず 1 度だけ知らせる。
   * `workspace` は workspace ごとの判断なので workspaceState、
   * `~/.copilot` などマシン共通のものは globalState に覚える。
   */
  async function announceUndecidedOutputTargets(
    config: vscode.WorkspaceConfiguration,
    workspaceFolderUris: vscode.Uri[],
  ): Promise<void> {
    if (getOutputTargetsMode(config) !== "array") {
      return;
    }
    // 既定が none なら、どのターゲットを有効にしても何も書かれないので黙っておく
    if ((await getOutputDefaults(config)).format === "none") {
      return;
    }

    const readSeen = (targetId: string): string[] =>
      targetId === "workspace"
        ? context.workspaceState.get<string[]>(ANNOUNCED_OUTPUT_TARGETS_KEY, [])
        : context.globalState.get<string[]>(ANNOUNCED_OUTPUT_TARGETS_KEY, []);

    const scanned =
      workspaceFolderUris.length === 0
        ? [await getManagedRoots(undefined)]
        : await Promise.all(
            workspaceFolderUris.map((folderUri) => getManagedRoots(folderUri)),
          );
    const undecided = findUndecidedTargetIds(
      scanned.flat(),
      parseOutputTargets(config.get("outputTargets")),
      workspaceFolderUris,
    );

    const fresh = undecided.filter(
      (id) => !announcingOutputTargets.has(id) && !readSeen(id).includes(id),
    );
    if (fresh.length === 0) {
      return;
    }

    for (const id of fresh) {
      announcingOutputTargets.add(id);
    }

    const configureLabel = messages.outputTargetsConfigureAction();
    // 通知は await しない。ユーザーが閉じるまで一覧の書き出しを止めないため
    void vscode.window
      .showInformationMessage(
        messages.outputTargetsUndecided(fresh.join(", ")),
        configureLabel,
      )
      .then(
        async (selection) => {
          try {
            // 表示できたことを確認してから永続化する。途中で窓が閉じたら次回また知らせる
            for (const id of fresh) {
              const seen = readSeen(id);
              if (seen.includes(id)) {
                continue;
              }
              const next = [...seen, id];
              if (id === "workspace") {
                await context.workspaceState.update(
                  ANNOUNCED_OUTPUT_TARGETS_KEY,
                  next,
                );
              } else {
                await context.globalState.update(
                  ANNOUNCED_OUTPUT_TARGETS_KEY,
                  next,
                );
              }
            }

            if (selection === configureLabel) {
              await vscode.commands.executeCommand(
                "skillNinja.configureOutputTargets",
              );
            }
          } catch (error) {
            console.error(
              "[Skill Ninja] Failed to record undecided output targets:",
              error,
            );
          } finally {
            for (const id of fresh) {
              announcingOutputTargets.delete(id);
            }
          }
        },
        (error) => {
          for (const id of fresh) {
            announcingOutputTargets.delete(id);
          }
          console.error(
            "[Skill Ninja] Failed to announce undecided output targets:",
            error,
          );
        },
      );
  }

  /** 同時に走らせず、走行中の要求は 1 回だけ追いかけて再実行する。 */
  function scheduleOutputReconcile(): Promise<void> {
    if (outputReconcileInFlight) {
      outputReconcileQueued = true;
      return outputReconcileInFlight;
    }

    outputReconcileInFlight = (async () => {
      try {
        do {
          outputReconcileQueued = false;
          await reconcileOutputTargets();
          if (isContextActive()) {
            outputWriteFeedback.record("output-reconcile", "unchanged");
          }
        } while (outputReconcileQueued);
      } catch (err) {
        console.error("[Skill Ninja] Failed to reconcile output targets:", err);
        if (isContextActive()) {
          outputWriteFeedback.record("output-reconcile", "failed");
        }
      } finally {
        outputReconcileInFlight = undefined;
      }
    })();

    return outputReconcileInFlight;
  }

  async function cleanupStaleStoredInstructionPaths(
    _workspaceUri: vscode.Uri,
  ): Promise<void> {
    await scheduleOutputReconcile();
  }

  async function getManagedInstalledEntries(workspaceUri?: vscode.Uri) {
    return getManagedInstalledSkillsWithMeta(workspaceUri);
  }

  async function refreshIndexForInstalledMetas(
    index: SkillIndex,
    metas: Array<{
      name: string;
      source: string;
      remotePath?: string;
      reinstallDisabled?: boolean;
    }>,
    options: { confirm?: boolean; isCancelled?: () => boolean } = {},
  ): Promise<SkillIndex> {
    const affectedSourceId = resolveSingleAffectedSourceId(
      metas,
      index.sources,
    );
    const affectedSource = affectedSourceId
      ? index.sources.find((source) => source.id === affectedSourceId)
      : undefined;
    const missingSkillNames = metas.map((meta) => meta.name);

    if (options.confirm !== false) {
      // 配布元で削除・改名されたものは更新で解決しないので、更新を勧めずに理由を伝える
      const inspector = createUpstreamInspector(await getGitHubToken());
      const results = [];
      for (const meta of metas) {
        results.push({
          name: meta.name,
          status: await inspectMissingSkill(
            index,
            meta as SkillMeta,
            inspector,
            () => isGitHubQuotaLow(),
          ),
        });
      }
      const summary = summarizeMissingSkills(results);
      if (results.length > 0 && summary.resolvable.length === 0) {
        const changeAction = messages.actionShowUpstreamChange();
        void vscode.window
          .showWarningMessage(
            summary.message,
            ...(summary.links.length ? [changeAction] : []),
          )
          .then((action) =>
            action === changeAction
              ? openUpstreamChange(summary.links)
              : undefined,
          );
        return index;
      }
      const tryUpdate = await vscode.window.showWarningMessage(
        affectedSource
          ? isJapanese()
            ? `${missingSkillNames.length} 個のスキルがインデックスに見つかりません（${missingSkillNames
                .slice(0, 3)
                .join(
                  ", ",
                )}${missingSkillNames.length > 3 ? "..." : ""}）。${affectedSource.name || affectedSourceId} のみ更新しますか？`
            : `${missingSkillNames.length} skill(s) not found in index (${missingSkillNames
                .slice(0, 3)
                .join(
                  ", ",
                )}${missingSkillNames.length > 3 ? "..." : ""}). Update ${affectedSource.name || affectedSourceId} only?`
          : isJapanese()
            ? `${missingSkillNames.length} 個のスキルがインデックスに見つかりません（${missingSkillNames
                .slice(0, 3)
                .join(
                  ", ",
                )}${missingSkillNames.length > 3 ? "..." : ""}）。インデックスを更新しますか？`
            : `${missingSkillNames.length} skill(s) not found in index (${missingSkillNames
                .slice(0, 3)
                .join(
                  ", ",
                )}${missingSkillNames.length > 3 ? "..." : ""}). Update index now?`,
        isJapanese() ? "更新する" : "Update",
        isJapanese() ? "スキップ" : "Skip",
      );

      if (tryUpdate !== (isJapanese() ? "更新する" : "Update")) {
        return index;
      }
    }

    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: affectedSource
            ? messages.updatingSource(affectedSource.name || affectedSourceId!)
            : isJapanese()
              ? "インデックスを更新中..."
              : "Updating index...",
        },
        async (progress) => {
          index = affectedSourceId
            ? await updateIndexFromSingleSource(
                context,
                index,
                affectedSourceId,
                progress,
                options.isCancelled,
              )
            : await updateIndexFromSources(context, index, progress, {
                isCancelled: options.isCancelled,
              });
        },
      );
    } catch (error) {
      // 起動直後の経路からも呼ばれるので、未処理 rejection にせず理由を見せる
      vscode.window.showWarningMessage(
        messages.updateFailed(
          error instanceof Error ? error.message : String(error),
        ),
      );
    }

    return index;
  }

  type ReinstallEntry = { root: SkillRoot; meta: SkillMeta };

  async function warnMissingSkills(
    index: SkillIndex,
    missingEntries: ReinstallEntry[],
  ): Promise<void> {
    const inspector = createUpstreamInspector(await getGitHubToken());
    await runMissingSkillWarning({
      entries: missingEntries,
      state: context.globalState,
      claim: (key) =>
        claimMissingSkillNotice(context.globalStorageUri.fsPath, key),
      inspect: (entry) =>
        inspectMissingSkill(index, entry.meta, inspector, () =>
          isGitHubQuotaLow(),
        ),
      updateIndex: async (entries) => {
        const refreshedIndex = await refreshIndexForInstalledMetas(
          index,
          entries.map((entry) => entry.meta),
          { confirm: false },
        );
        skillIndex = refreshedIndex;
        const stillMissing = entries.filter(
          ({ meta }) =>
            !findIndexedSkillForInstalledMeta(refreshedIndex.skills, meta),
        );
        const disabledCount =
          await offerDisableMissingReinstallChecks(stillMissing);
        if (disabledCount > 0) {
          refreshInstalledViews();
        }
        browseProvider.refresh();
      },
      stopChecking: async (entries) => {
        const result = await disableMissingReinstallChecksWithFeedback(entries);
        // メタを書けなかった分があると別のスキャンで再び対象になるので、
        // 「今後確認しない」は workspace 単位でも覚えておく
        if (result.failed > 0) {
          await context.workspaceState.update(
            MISSING_INDEX_WARNING_DISMISSED_KEY,
            true,
          );
        }
        if (result.updated > 0) {
          refreshInstalledViews();
        }
      },
    });
  }

  async function writeInstalledSkillMeta(
    entry: ReinstallEntry,
    nextMeta: SkillMeta,
  ): Promise<boolean> {
    const relativePath = nextMeta.relativePath || entry.meta.relativePath;
    if (!relativePath) {
      return false;
    }

    const skillDirUri = resolveManagedSkillDirUri(
      entry.root.rootUri,
      relativePath,
    );
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(skillDirUri, ".skill-meta.json"),
      Buffer.from(JSON.stringify(enrichSkillMeta(nextMeta), null, 2), "utf-8"),
    );
    return true;
  }

  /** インデックスに無いスキルを、以後の再インストール確認から外す。 */
  async function disableMissingReinstallChecks(
    entries: ReinstallEntry[],
  ): Promise<{ updated: number; failed: number }> {
    let updated = 0;
    let failed = 0;
    for (const entry of entries) {
      const nextMeta: SkillMeta = {
        ...entry.meta,
        reinstallDisabled: true,
        reinstallDisabledReason: "missing-from-index",
        reinstallDisabledAt: new Date().toISOString(),
      };
      try {
        if (await writeInstalledSkillMeta(entry, nextMeta)) {
          updated += 1;
        } else {
          failed += 1;
        }
      } catch (error) {
        failed += 1;
        console.warn(
          `[Skill Ninja] Could not disable reinstall checks for "${entry.meta.name}":`,
          error,
        );
      }
    }
    return { updated, failed };
  }

  async function offerDisableMissingReinstallChecks(
    entries: ReinstallEntry[],
  ): Promise<number> {
    if (entries.length === 0) {
      return 0;
    }

    const names = entries.map((entry) => entry.meta.name);
    const choice = await vscode.window.showWarningMessage(
      isJapanese()
        ? `${entries.length} 個のスキルが現在のインデックスに見つかりません（${names
            .slice(0, 3)
            .join(
              ", ",
            )}${names.length > 3 ? "..." : ""}）。上流から削除済みの可能性があるものとして今後の再インストール確認から除外しますか？`
        : `${entries.length} skill(s) are not found in the current index (${names
            .slice(0, 3)
            .join(
              ", ",
            )}${names.length > 3 ? "..." : ""}). Exclude them from future reinstall checks as possibly removed upstream?`,
      isJapanese() ? "今後確認しない" : "Do Not Check Again",
      isJapanese() ? "今回はスキップ" : "Skip This Time",
    );

    if (choice !== (isJapanese() ? "今後確認しない" : "Do Not Check Again")) {
      return 0;
    }

    return (await disableMissingReinstallChecksWithFeedback(entries)).updated;
  }

  /** 除外に失敗した分を黙って成功扱いにしない */
  async function disableMissingReinstallChecksWithFeedback(
    entries: ReinstallEntry[],
  ): Promise<{ updated: number; failed: number }> {
    const result = await disableMissingReinstallChecks(entries);
    if (result.failed > 0) {
      vscode.window.showWarningMessage(
        isJapanese()
          ? `${result.failed} 個のスキルを再インストール確認から除外できませんでした。`
          : `Could not exclude ${result.failed} skill(s) from reinstall checks.`,
      );
    }
    return result;
  }

  async function resolveReinstallEntriesFromIndex(
    index: SkillIndex,
    entries: ReinstallEntry[],
    options: { interactive: boolean; isCancelled?: () => boolean },
  ): Promise<{
    index: SkillIndex;
    installableEntries: ReinstallEntry[];
    skippedMissingCount: number;
    disabledMissingCount: number;
  }> {
    return resolveReinstallEntries<SkillIndex, ReinstallEntry, SkillMeta>(
      index,
      entries,
      {
        refreshIndex: (currentIndex, metas, refreshOptions) =>
          refreshIndexForInstalledMetas(currentIndex, metas, {
            ...refreshOptions,
            isCancelled: options.isCancelled,
          }),
        offerDisableMissingChecks: (missing) =>
          offerDisableMissingReinstallChecks(missing),
        isIndexed: (currentIndex, entry) =>
          Boolean(
            findIndexedSkillForInstalledMeta(currentIndex.skills, entry.meta),
          ),
        metaOf: (entry) => entry.meta,
        keyOf: (entry) =>
          JSON.stringify([
            entry.root.rootPath,
            entry.meta.relativePath || entry.meta.name,
          ]),
      },
      options,
    );
  }

  /**
   * 確認の後から入れ直しの完了まで、中止できる進捗を 1 つだけ出す。
   * undefined は中止（利用者の操作、または配布元に届かない）
   */
  async function runBulkReinstall(options: {
    title: string;
    entries: ReinstallEntry[];
    workspaceUri: vscode.Uri;
  }): Promise<
    | {
        resolved: Awaited<ReturnType<typeof resolveReinstallEntriesFromIndex>>;
        items: BulkInstallItem[];
        outcomes: BulkInstallOutcome[];
        missingFromIndex: number;
        cancelled: boolean;
      }
    | "no-targets"
    | undefined
  > {
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: options.title,
        cancellable: true,
      },
      async (progress, token) => {
        const abort = new AbortController();
        const bridge = token.onCancellationRequested(() => abort.abort());
        try {
          progress.report({ message: messages.reinstallPreparing() });
          // index の更新は途中で止められないので、中止されたら結果を待たずに抜ける
          const resolved = await Promise.race([
            resolveReinstallEntriesFromIndex(
              await loadSkillIndex(context),
              options.entries,
              {
                interactive: false,
                isCancelled: () => token.isCancellationRequested,
              },
            ),
            new Promise<undefined>((resolve) =>
              token.onCancellationRequested(() => resolve(undefined)),
            ),
          ]);
          if (!resolved || token.isCancellationRequested) {
            return undefined;
          }
          if (resolved.installableEntries.length === 0) {
            return "no-targets" as const;
          }
          const items: BulkInstallItem[] = [];
          let missingFromIndex = 0;
          for (const { root, meta } of resolved.installableEntries) {
            const skill = findIndexedSkillForInstalledMeta(
              resolved.index.skills,
              meta,
            );
            if (!skill) {
              missingFromIndex += 1;
              continue;
            }
            items.push({
              skill,
              root,
              label: meta.name,
              uninstallRelativePath: meta.relativePath || meta.name,
              installedMeta: meta,
            });
          }
          try {
            const proceed = await confirmEditedReinstall(
              items,
              abort.signal,
              (done, total) =>
                progress.report({
                  message: messages.reinstallCheckingEdits(done, total),
                }),
            );
            if (!proceed || token.isCancellationRequested) {
              return undefined;
            }
          } catch (error) {
            if (token.isCancellationRequested) {
              return undefined;
            }
            if (isSourceUnreachableError(error)) {
              void vscode.window.showErrorMessage(
                describeSourceUnreachable(error),
              );
              return undefined;
            }
            throw error;
          }
          const outcomes = await runBulkInstall(
            items,
            context,
            options.workspaceUri,
            progress,
            { autoRetry: true, token },
          );
          return {
            resolved,
            items,
            outcomes,
            missingFromIndex,
            cancelled: token.isCancellationRequested,
          };
        } finally {
          bridge.dispose();
        }
      },
    );
  }

  async function updateInstructionFilesForRoots(
    _roots: SkillRoot[],
  ): Promise<void> {
    // 個々の root ではなくファイル単位のグループで一括同期する。
    await scheduleOutputReconcile();
  }

  async function getReinstallableEntriesForRoot(root: SkillRoot) {
    const installedMeta = await getInstalledSkillsWithMeta(
      vscode.workspace.getWorkspaceFolder(root.rootUri)?.uri ?? root.rootUri,
      root.rootUri,
    );

    return installedMeta
      .map((meta) => ({ root, meta }))
      .filter((entry) => shouldCheckManagedInstalledSkillAgainstIndex(entry));
  }

  let upgradeStartup: Promise<void> | undefined;
  // 中断した入れ替えを先に戻してから、残った分だけを知らせる。ビューの準備後に行う
  void recoverInterruptedSkillSwaps(context, isContextActive)
    .then((restored) => {
      if (restored.length) {
        refreshAllViews();
      }
    })
    .catch((error) =>
      console.warn("[Skill Ninja] Interrupted swap recovery failed", error),
    )
    .then(() => notifyInterruptedSkillUpdates(context, isContextActive));

  const skillUpdateController = registerSkillUpdateCommands({
    context,
    getRoots: getCurrentUpdateRoots,
    getUpgradeRoots: getManagedSkillRoots,
    getIndex: () => loadSkillIndex(context),
    getToken: getGitHubToken,
    isQuotaLow: () => isGitHubQuotaLow(),
    detectEdits: async (targets, signal) => {
      try {
        return await detectLocalEditsForAll(
          targets,
          await getGitHubToken(),
          { signal, strict: true },
        );
      } catch (error) {
        if (isSourceUnreachableError(error)) {
          throw new Error(describeSourceUnreachable(error));
        }
        throw error;
      }
    },
    getEntries: async (root, index, options) => {
      const workspaceUri =
        vscode.workspace.getWorkspaceFolder(root.rootUri)?.uri ?? root.rootUri;
      const metas = await getInstalledSkillsWithMeta(
        workspaceUri,
        root.rootUri,
        options,
      );
      return metas.map((meta) => ({
        workspaceUri,
        meta,
        skill: shouldCheckManagedInstalledSkillAgainstIndex({ root, meta })
          ? findIndexedSkillForInstalledMeta(index.skills, meta)
          : undefined,
      }));
    },
    afterUpdate: async (roots) => {
      await updateInstructionFilesForRoots(roots);
      refreshAllViews();
    },
    onSuccessfulFullUpdate: async () => {
      await upgradeStartup;
      await resumePendingUpgradeMetadata(
        context,
        vscode.workspace.workspaceFolders?.[0]?.uri,
      );
    },
  });
  context.subscriptions.push(...skillUpdateController.disposables);
  upgradeStartup = checkVersionAndRefreshMetadata(
    context,
    workspaceFolder?.uri,
    formatMigrated,
    skillUpdateController.updateOnUpgrade,
  ).catch((error: unknown) => {
    console.error("[Skill Ninja] Failed to start the upgrade check:", error);
    void vscode.window.showWarningMessage(messages.updateUpgradeStartFailed());
  });
  void upgradeStartup.finally(() => {
    void settleInitialSync();
  });

  if (workspaceFolder) {
    cleanupStaleStoredInstructionPaths(workspaceFolder.uri).catch((err) => {
      console.error(
        "[Skill Ninja] Failed to clean stale instruction files:",
        err,
      );
    });
  }

  async function findManagedRootForSkillFile(
    workspaceUri: vscode.Uri,
    skillFileUri: vscode.Uri,
  ): Promise<SkillRoot | undefined> {
    const managedRoots = await getManagedRootsForWorkspace(workspaceUri);
    return managedRoots.find((root) =>
      isInsidePath(root.rootPath, skillFileUri.fsPath),
    );
  }

  async function pickManagedRoot(
    workspaceUri: vscode.Uri,
    placeHolder: string,
  ): Promise<SkillRoot | undefined> {
    const roots = await getManagedRootsForWorkspace(workspaceUri);
    if (roots.length === 0) {
      return undefined;
    }
    if (roots.length === 1) {
      return roots[0];
    }

    const selection = await vscode.window.showQuickPick(
      roots.map((root) => ({
        label: getSkillRootGroupLabel(root),
        // ワークスペースの行はラベルがパスそのものなので、説明で繰り返さない
        description: root.isAutoDetected
          ? messages.skillRootAutoDetected()
          : root.scope === "workspace"
            ? undefined
            : root.displayPath,
        detail: root.instructionPath,
        root,
      })),
      {
        placeHolder,
      },
    );

    return selection?.root;
  }

  async function resolvePreferredManagedRoot(
    workspaceUri: vscode.Uri | undefined,
    preferredScope: "workspace" | "userGlobal",
  ): Promise<SkillRoot | undefined> {
    const roots = await getManagedRoots(workspaceUri);
    if (preferredScope === "workspace") {
      return roots.find((root) => root.scope === "workspace");
    }

    const userGlobalRoots = roots.filter((root) => root.scope === "userGlobal");
    if (userGlobalRoots.length === 0) {
      return undefined;
    }

    const scoreUserGlobalRoot = (root: SkillRoot): number => {
      const normalizedRootPath = root.rootPath
        .replace(/\\/g, "/")
        .toLowerCase();
      const normalizedInstructionPath = (root.instructionPath || "")
        .replace(/\\/g, "/")
        .toLowerCase();

      if (normalizedRootPath.includes("/appdata/roaming/code/user/")) {
        return 0;
      }
      if (
        normalizedInstructionPath.endsWith("/.copilot/copilot-instructions.md")
      ) {
        return 1;
      }
      if (normalizedRootPath.endsWith("/.copilot/skills")) {
        return 2;
      }
      if (normalizedRootPath.endsWith("/.claude/skills")) {
        return 3;
      }
      if (normalizedRootPath.endsWith("/.agents/skills")) {
        return 4;
      }
      return 10;
    };

    return userGlobalRoots
      .slice()
      .sort(
        (left, right) => scoreUserGlobalRoot(left) - scoreUserGlobalRoot(right),
      )[0];
  }

  async function openManagedOutputForRoot(
    targetRoot: SkillRoot,
  ): Promise<void> {
    if (!targetRoot.instructionUri || !targetRoot.instructionPath) {
      return;
    }

    const instructionUri = targetRoot.instructionUri;
    const instructionPath = targetRoot.instructionPath;
    let fileUri = instructionUri;
    let openedTarget: "instruction" | "catalog" = "instruction";

    const describeError = (error: unknown): string => {
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return String(error);
    };

    const isFileNotFoundError = (error: unknown): boolean => {
      if (error instanceof vscode.FileSystemError) {
        return error.code === "FileNotFound";
      }
      const candidate = error as
        | { code?: string; message?: string }
        | undefined;
      return (
        candidate?.code === "FileNotFound" ||
        candidate?.message?.includes("FileNotFound") === true
      );
    };

    const reportOpenFailure = (
      label: "instruction" | "catalog",
      uri: vscode.Uri,
      error: unknown,
    ): void => {
      console.warn(
        `[Skill Ninja] Failed to open ${label}: ${uri.fsPath}`,
        error,
      );
    };

    const targetLabel = (label: "instruction" | "catalog"): string =>
      isJapanese()
        ? label === "catalog"
          ? "Ref catalog"
          : "インストラクションファイル"
        : label;

    const activeWorkspaceUri = getActiveWorkspaceUri();
    const { format } = await resolveOutputFormat(activeWorkspaceUri);
    if (format === "ref") {
      const config = vscode.workspace.getConfiguration(
        "skillNinja",
        targetRoot.scope === "workspace" ? activeWorkspaceUri : undefined,
      );
      const configuredCatalogPath = resolveRefCatalogPath(config, {
        applyPreset: targetRoot.scope === "workspace",
      });
      const instructionDirUri = vscode.Uri.file(
        path.dirname(instructionUri.fsPath),
      );
      const catalogUri =
        (targetRoot.scope === "workspace" && activeWorkspaceUri
          ? resolveConfiguredPathToUri(
              configuredCatalogPath,
              activeWorkspaceUri,
            )
          : resolveConfiguredPathToUri(configuredCatalogPath)) ||
        vscode.Uri.joinPath(instructionDirUri, configuredCatalogPath);
      fileUri = catalogUri;
      openedTarget = "catalog";
    }

    const tryOpen = async (
      uri: vscode.Uri,
    ): Promise<{ opened: boolean; missing: boolean; error?: unknown }> => {
      try {
        await vscode.workspace.fs.stat(uri);
      } catch (error) {
        if (isFileNotFoundError(error)) {
          return { opened: false, missing: true };
        }
        return { opened: false, missing: false, error };
      }

      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
        return { opened: true, missing: false };
      } catch (error) {
        return { opened: false, missing: false, error };
      }
    };

    const firstOpenAttempt = await tryOpen(fileUri);
    if (firstOpenAttempt.opened) {
      return;
    }

    if (firstOpenAttempt.error) {
      reportOpenFailure(openedTarget, fileUri, firstOpenAttempt.error);
      vscode.window.showWarningMessage(
        isJapanese()
          ? `設定された${targetLabel(openedTarget)}を開けませんでした: ${describeError(firstOpenAttempt.error)}`
          : `The configured ${openedTarget} could not be opened: ${describeError(firstOpenAttempt.error)}`,
      );
      return;
    }

    try {
      await updateInstructionFileForRoot(targetRoot, context);
    } catch (error) {
      console.warn(
        `[Skill Ninja] Failed to regenerate managed output for ${instructionPath}`,
        error,
      );
    }

    const regeneratedOpenAttempt = await tryOpen(fileUri);
    if (regeneratedOpenAttempt.opened) {
      return;
    }

    if (regeneratedOpenAttempt.error) {
      reportOpenFailure(openedTarget, fileUri, regeneratedOpenAttempt.error);
      vscode.window.showWarningMessage(
        isJapanese()
          ? `再生成後も${targetLabel(openedTarget)}を開けませんでした: ${describeError(regeneratedOpenAttempt.error)}`
          : `The ${openedTarget} still could not be opened after regeneration: ${describeError(regeneratedOpenAttempt.error)}`,
      );
      return;
    }

    if (openedTarget === "catalog") {
      const instructionFallbackAttempt = await tryOpen(instructionUri);
      if (instructionFallbackAttempt.opened) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? "Ref catalog がまだ生成されていなかったため、インストラクションファイルを開きました。"
            : "The Ref catalog was not available yet, so the instruction file was opened instead.",
        );
        return;
      }
      if (instructionFallbackAttempt.error) {
        reportOpenFailure(
          "instruction",
          instructionUri,
          instructionFallbackAttempt.error,
        );
        vscode.window.showWarningMessage(
          isJapanese()
            ? `Ref catalog もインストラクションファイルも開けませんでした: ${describeError(instructionFallbackAttempt.error)}`
            : `Neither the Ref catalog nor the instruction file could be opened: ${describeError(instructionFallbackAttempt.error)}`,
        );
        return;
      }
    }

    const create = await vscode.window.showInformationMessage(
      isJapanese()
        ? `${instructionPath} が見つかりません。作成しますか？`
        : `${instructionPath} was not found. Create it now?`,
      isJapanese() ? "作成" : "Create",
      isJapanese() ? "キャンセル" : "Cancel",
    );
    if (create === (isJapanese() ? "作成" : "Create")) {
      await vscode.workspace.fs.writeFile(
        instructionUri,
        Buffer.from("# Agent Skills\n\n"),
      );
      const doc = await vscode.workspace.openTextDocument(instructionUri);
      await vscode.window.showTextDocument(doc);
    }
  }

  async function openManagedOutputForPreferredScope(
    preferredScope: "workspace" | "userGlobal",
    selectedRoot?: SkillRoot,
  ): Promise<void> {
    const activeWorkspaceUri = getActiveWorkspaceUri();
    if (preferredScope === "workspace" && !activeWorkspaceUri) {
      vscode.window.showErrorMessage(messages.noWorkspace());
      return;
    }

    const scopedSelection =
      selectedRoot && selectedRoot.scope === preferredScope
        ? selectedRoot
        : undefined;
    const targetRoot =
      scopedSelection ||
      (await resolvePreferredManagedRoot(activeWorkspaceUri, preferredScope));

    if (!targetRoot) {
      vscode.window.showInformationMessage(
        preferredScope === "workspace"
          ? isJapanese()
            ? "開けるワークスペース スキル出力が見つかりません。"
            : "No workspace skill output is available to open."
          : isJapanese()
            ? "開けるユーザー / グローバル スキル出力が見つかりません。"
            : "No user/global skill output is available to open.",
      );
      return;
    }

    await openManagedOutputForRoot(targetRoot);
  }

  async function resolveInstallTargetRoot(
    workspaceUri: vscode.Uri,
  ): Promise<SkillRoot | undefined> {
    return pickManagedRoot(
      workspaceUri,
      isJapanese()
        ? "インストール先のスキルルートを選択"
        : "Select the target skill root",
    );
  }

  async function resolveDefaultInstallTargetRoot(
    workspaceUri: vscode.Uri,
  ): Promise<SkillRoot | undefined> {
    const roots = await getManagedRootsForWorkspace(workspaceUri);
    if (roots.length === 0) {
      return undefined;
    }

    return roots.find((root) => root.scope === "workspace") || roots[0];
  }

  const getSkillRootFromItem = getSkillRootFromTreeItem;

  const installedTreeView = vscode.window.createTreeView(
    "skillNinja.installedView",
    {
      treeDataProvider: workspaceProvider,
      showCollapseAll: false,
      // Ctrl / Shift クリックで複数選び、まとめてアンインストールできるようにする
      canSelectMany: true,
    },
  );

  const userGlobalTreeView = vscode.window.createTreeView(
    "skillNinja.userGlobalView",
    {
      treeDataProvider: userGlobalProvider,
      showCollapseAll: true,
      canSelectMany: true,
    },
  );

  const browseTreeView = vscode.window.createTreeView("skillNinja.browseView", {
    treeDataProvider: browseProvider,
    showCollapseAll: true,
    // Ctrl / Shift クリックで複数のスキルを選び、まとめてインストールできるようにする
    canSelectMany: true,
  });

  const viewOptionsState = createSkillViewOptionsState(
    context.globalState,
    context.workspaceState,
  );
  for (const scope of ["local", "browse"] as const) {
    const restored = viewOptionsState.restore(scope);
    applyViewOptions(scope, restored);
    void Promise.resolve(viewOptionsState.migrate(scope, restored)).catch(() => {
      skillStateChannel.appendLine("[View options] Migration could not be saved.");
    });
  }

  // ダブルクリックでインストール機能
  let lastClickTime = 0;
  let lastClickedItem: string | undefined;

  /** 導入済みスキルの SKILL.md。同じ配布元パスのコピーを優先する */
  async function findInstalledSkillFile(
    skill: Skill,
  ): Promise<vscode.Uri | undefined> {
    const wsFolder = vscode.workspace.workspaceFolders?.[0];
    if (!wsFolder) {
      return undefined;
    }
    const key = buildInstalledSkillKey(skill);
    const matches = (await getManagedInstalledEntries(wsFolder.uri)).filter(
      (entry) => buildInstalledSkillKey(entry.meta) === key,
    );
    const normalized = (value: string) =>
      value
        .replace(/\\/g, "/")
        .replace(/\/SKILL\.md$/i, "")
        .replace(/^\/+|\/+$/g, "");
    // 配布元で移動した別の版を開かないよう、記録したパスがあれば一致を求める
    const found =
      matches.find(
        (entry) =>
          entry.meta.remotePath &&
          normalized(entry.meta.remotePath) === normalized(skill.path),
      ) ??
      (matches.length === 1 && !matches[0].meta.remotePath
        ? matches[0]
        : undefined);
    return found
      ? vscode.Uri.joinPath(
          resolveManagedSkillDirUri(
            found.root.rootUri,
            found.meta.relativePath || found.meta.name,
          ),
          "SKILL.md",
        )
      : undefined;
  }
  setInstalledSkillResolver(findInstalledSkillFile);

  // ダブルクリック検出用コマンド
  const doubleClickCmd = vscode.commands.registerCommand(
    "skillNinja.onSkillClick",
    async (skill: Skill) => {
      if (!skill) return;

      const now = Date.now();
      const itemId = `${skill.source}/${skill.name}`;

      // 同じアイテムを500ms以内にクリック → ダブルクリック
      if (lastClickedItem === itemId && now - lastClickTime < 500) {
        // インストール済みは入れ直さずに開く
        if (browseProvider.isSkillInstalled(skill)) {
          lastClickTime = 0;
          lastClickedItem = undefined;
          const file = await findInstalledSkillFile(skill);
          if (file) {
            await vscode.commands.executeCommand("vscode.open", file);
          } else {
            // 配布元で移った版など、同じものが手元に無ければ内容を見せる
            await showSkillPreview(skill, context);
          }
          return;
        }
        const wsFolder = vscode.workspace.workspaceFolders?.[0];
        const defaultTargetRoot = wsFolder
          ? await resolveDefaultInstallTargetRoot(wsFolder.uri)
          : undefined;
        await vscode.commands.executeCommand(
          "skillNinja.install",
          skill,
          defaultTargetRoot,
        );
        lastClickTime = 0;
        lastClickedItem = undefined;
      } else {
        lastClickTime = now;
        lastClickedItem = itemId;
      }
    },
  );

  let resetSkillMdWatchers: () => void = () => undefined;

  // 設定変更を監視してビューをリフレッシュ
  function currentGitignoreRoots(): vscode.Uri[] {
    const roots: vscode.Uri[] = [];
    for (const folder of vscode.workspace.workspaceFolders || []) {
      roots.push(
        ...resolveWorkspaceSkillRootUris(
          folder.uri,
          vscode.workspace.getConfiguration("skillNinja", folder.uri),
          vscode.workspace.getConfiguration("resourceNinja", folder.uri),
        ),
      );
    }
    return roots;
  }
  function synchronizeWorkspaceGitignores(): Promise<void> {
    return gitignoreInventory.synchronize();
  }

  const configWatcher = vscode.workspace.onDidChangeConfiguration(async (e) => {
    if (
      e.affectsConfiguration("skillNinja.autoManageGitignore") ||
      e.affectsConfiguration("skillNinja.skillsDirectory") ||
      e.affectsConfiguration("skillNinja.skillsDirectoryPreset") ||
      e.affectsConfiguration("skillNinja.additionalSkillRoots") ||
      e.affectsConfiguration("resourceNinja.resourcesDirectory")
    ) {
      await synchronizeWorkspaceGitignores();
    }
    if (e.affectsConfiguration("skillNinja.language")) {
      // 言語設定が変わったらインデックスを再読み込みしてツリービューをリフレッシュ
      // バンドル版の description_ja を反映させるため
      skillIndex = await loadSkillIndex(context);
      refreshAllViews();
    }

    if (e.affectsConfiguration("skillNinja.useSharedSourcesManifest")) {
      skillIndex = await loadSkillIndex(context);
      refreshAllViews();
    }

    if (
      e.affectsConfiguration("skillNinja.skillsDirectory") ||
      e.affectsConfiguration("skillNinja.skillsDirectoryPreset") ||
      e.affectsConfiguration("skillNinja.additionalSkillRoots") ||
      e.affectsConfiguration("skillNinja.autoDetectWorkspaceSkillRoots") ||
      e.affectsConfiguration("skillNinja.useVsCodeAgentSkillLocations") ||
      e.affectsConfiguration("skillNinja.explicitOnlySkillsInInstructions") ||
      e.affectsConfiguration("skillNinja.showBuiltInSkills")
    ) {
      refreshAllViews();
    }

    if (
      e.affectsConfiguration("skillNinja.skillsDirectory") ||
      e.affectsConfiguration("skillNinja.skillsDirectoryPreset") ||
      e.affectsConfiguration("skillNinja.additionalSkillRoots")
    ) {
      resetSkillMdWatchers();
      const workspaceFolders = vscode.workspace.workspaceFolders;
      const autoUpdate = vscode.workspace
        .getConfiguration("skillNinja")
        .get<boolean>("autoUpdateInstruction", true);
      if (workspaceFolders && autoUpdate) {
        for (const folder of workspaceFolders) {
          const roots = (await getManagedRoots(folder.uri)).filter(
            (root) => root.scope === "workspace",
          );
          const seenInstructionPaths = new Set<string>();
          for (const root of roots) {
            const instructionPath = root.instructionPath || root.rootPath;
            const normalizedInstructionPath =
              normalizeInstructionPathForSet(instructionPath);
            if (seenInstructionPaths.has(normalizedInstructionPath)) {
              continue;
            }

            seenInstructionPaths.add(normalizedInstructionPath);
            if (initialSyncSettled) {
              await updateInstructionFileForRoot(root, context);
            } else {
              deferredInstructionRoots.add(root.rootPath);
            }
          }
        }
      }
    }

    // インストラクションファイルまたは出力フォーマット関連設定が変更されたら自動更新
    if (
      e.affectsConfiguration("skillNinja.instructionFile") ||
      e.affectsConfiguration("skillNinja.customInstructionPath") ||
      e.affectsConfiguration("skillNinja.outputFormat") ||
      e.affectsConfiguration("skillNinja.explicitOnlySkillsInInstructions") ||
      e.affectsConfiguration("skillNinja.refCatalogPath") ||
      // プリセットを選ぶと、refCatalogPath が未設定のときの置き場所も変わる
      e.affectsConfiguration("skillNinja.skillsDirectoryPreset") ||
      e.affectsConfiguration("skillNinja.refCatalogFormat") ||
      e.affectsConfiguration("skillNinja.outputTargets")
    ) {
      const config = vscode.workspace.getConfiguration("skillNinja");
      if (config.get<boolean>("autoUpdateInstruction") !== false) {
        // 掃除対象は在庫（前回書いたパス）から決める。候補ファイルの総当たりはしない。
        await scheduleOutputReconcile();
        vscode.window.showInformationMessage(
          messages.instructionFileUpdatedOnSettingChange(),
        );
      }
    }
  });

  // GitHub Copilot Chat Participant
  createChatParticipant(context);

  // MCP Tools for Language Model API
  registerMcpTools(context, reportReinstallRecovery);

  // Command: Refresh
  const refreshCmd = vscode.commands.registerCommand(
    "skillNinja.refresh",
    async () => {
      await synchronizeWorkspaceGitignores();
      refreshAllViews();
    },
  );

  // Command: Refresh Local
  const refreshLocalCmd = vscode.commands.registerCommand(
    "skillNinja.refreshLocal",
    async () => {
      await synchronizeWorkspaceGitignores();
      refreshInstalledViews();
    },
  );

  // Command: Open SKILL.md
  const openSkillFileCmd = vscode.commands.registerCommand(
    "skillNinja.openSkillFile",
    async (item: SkillTreeItem) => {
      const skill = item.skill as Skill & {
        fullPath?: string;
        isLocal?: boolean;
      };
      if (skill?.fullPath) {
        try {
          await vscode.window.showTextDocument(vscode.Uri.file(skill.fullPath));
          return;
        } catch (error) {
          console.warn(
            `[Skill Ninja] Failed to open local skill file directly: ${skill.fullPath}`,
            error,
          );
        }
      }

      const activeWorkspaceUri = getActiveWorkspaceUri();
      if (!activeWorkspaceUri) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const skillName = (item.label as string).replace(/^[✓○]\s*/, "");
      const skillRootUri =
        getSkillRootFromItem(item)?.rootUri ||
        resolveWorkspaceSkillsRootUri(activeWorkspaceUri);
      const skillPath = vscode.Uri.joinPath(
        skillRootUri,
        skillName,
        "SKILL.md",
      );

      try {
        await vscode.window.showTextDocument(skillPath);
      } catch (error) {
        console.warn(
          `[Skill Ninja] Failed to open skill file: ${skillPath.fsPath}`,
          error,
        );
        vscode.window.showWarningMessage(messages.skillNotFound(skillName));
      }
    },
  );

  // Command: Open skill folder
  const openSkillFolderCmd = vscode.commands.registerCommand(
    "skillNinja.openSkillFolder",
    async (item: SkillTreeItem) => {
      // ローカルスキルの場合は fullPath からフォルダパスを取得
      const skill = item.skill as Skill & {
        fullPath?: string;
        isLocal?: boolean;
      };
      if (skill?.fullPath) {
        const folderPath = skill.fullPath.replace(/[/\\]SKILL\.md$/i, "");
        await vscode.commands.executeCommand(
          "revealFileInOS",
          vscode.Uri.file(folderPath),
        );
        return;
      }

      const activeWorkspaceUri = getActiveWorkspaceUri();
      if (!activeWorkspaceUri) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      // インストール済みスキル（.github/skills 配下）の場合
      // ラベルからステータスアイコンを削除してスキル名を取得
      const skillName = (item.label as string).replace(/^[✓○]\s*/, "");
      const skillRootUri =
        getSkillRootFromItem(item)?.rootUri ||
        resolveWorkspaceSkillsRootUri(activeWorkspaceUri);

      const folderPath = vscode.Uri.joinPath(skillRootUri, skillName);

      await vscode.commands.executeCommand("revealFileInOS", folderPath);
    },
  );

  // Command: Edit "When to Use" description
  const editWhenToUseCmd = vscode.commands.registerCommand(
    "skillNinja.editWhenToUse",
    async (item: SkillTreeItem) => {
      if (!workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const skill = item.skill;
      if (!skill?.name) {
        vscode.window.showWarningMessage(messages.commandNeedsSkillSelection());
        return;
      }
      const config = vscode.workspace.getConfiguration("skillNinja");
      const skillAny = skill as unknown as Record<string, unknown>;
      const skillRoot = getSkillRootFromItem(item);

      if (!skillRoot || skillRoot.isReadOnly) {
        vscode.window.showErrorMessage(
          isJapanese()
            ? "このスキルは使いどころを編集できません"
            : "This skill's When to Use cannot be edited.",
        );
        return;
      }

      const explicitSkillDir = skillAny.skillDirUri as vscode.Uri | undefined;
      const fullPath = skillAny.fullPath as string | undefined;
      const skillDirUri =
        explicitSkillDir ||
        (fullPath
          ? vscode.Uri.file(fullPath.replace(/[/\\]SKILL\.md$/i, ""))
          : undefined);

      if (!skillDirUri) {
        vscode.window.showWarningMessage(messages.copyPathUnavailable());
        return;
      }

      // メタデータファイルのパス
      const metaPath = vscode.Uri.joinPath(skillDirUri, ".skill-meta.json");

      // SKILL.md のパス
      const skillMdPath = vscode.Uri.joinPath(skillDirUri, "SKILL.md");

      // 既存のメタデータを読み込む（なければ生成）
      let meta: {
        name: string;
        source: string;
        description: string;
        description_ja?: string;
        whenToUse?: string;
        customWhenToUse?: string;
        categories: string[];
        installedAt: string;
      };
      try {
        const content = await vscode.workspace.fs.readFile(metaPath);
        meta = JSON.parse(Buffer.from(content).toString("utf-8"));
      } catch {
        // メタデータがない場合は SKILL.md から生成
        try {
          const skillMdContent =
            await vscode.workspace.fs.readFile(skillMdPath);
          const text = Buffer.from(skillMdContent).toString("utf-8");

          // frontmatter から description を抽出
          let description = "";
          const frontmatterMatch = text.match(/^---\n([\s\S]*?)\n---/);
          if (frontmatterMatch) {
            const descMatch = frontmatterMatch[1].match(
              /^description:\s*["']?([^"'\n]+)["']?/m,
            );
            if (descMatch) {
              description = descMatch[1].trim();
            }
          }

          meta = {
            name: skill.name,
            source: "local",
            description: description,
            categories: [],
            installedAt: new Date().toISOString(),
          };
        } catch {
          vscode.window.showErrorMessage(
            isJapanese()
              ? "スキルファイルが見つかりません"
              : "Skill file not found",
          );
          return;
        }
      }

      // 現在の値を取得（カスタム > whenToUse > description）
      const currentValue =
        meta.customWhenToUse || meta.whenToUse || meta.description || "";

      // 入力ダイアログを表示
      const newValue = await vscode.window.showInputBox({
        title: isJapanese()
          ? `${skill.name} の使いどころ（When to Use）を編集`
          : `Edit When to Use for ${skill.name}`,
        prompt: isJapanese()
          ? "AGENTS.md に表示する使いどころを入力してください（空にするとデフォルトに戻ります）"
          : "Enter the When to Use text shown in AGENTS.md (leave empty to reset to default)",
        value: currentValue,
        placeHolder: isJapanese()
          ? "例: エージェントワークフローの設計・レビュー・改善"
          : "e.g., Design, review, and improve agent workflows",
      });

      // キャンセルされた場合
      if (newValue === undefined) {
        return;
      }

      // メタデータを更新
      if (newValue.trim() === "") {
        // 空の場合はカスタム値を削除
        delete meta.customWhenToUse;
      } else {
        meta.customWhenToUse = newValue.trim();
      }

      // 保存
      await vscode.workspace.fs.writeFile(
        metaPath,
        Buffer.from(JSON.stringify(meta, null, 2), "utf-8"),
      );
      await synchronizeSkillGitignore(skillRoot.rootUri, vscode.workspace);

      // AGENTS.md を更新
      if (config.get<boolean>("autoUpdateInstruction")) {
        await updateInstructionFileForRoot(skillRoot, context);
      }

      vscode.window.showInformationMessage(
        isJapanese()
          ? `${skill.name} の使いどころを更新しました`
          : `Updated When to Use for ${skill.name}`,
      );

      refreshInstalledViews();
    },
  );

  // Command: Search skills
  const searchCmd = vscode.commands.registerCommand(
    "skillNinja.search",
    async () => {
      if (!skillIndex) {
        skillIndex = await loadSkillIndex(context);
      }

      type SearchRow =
        | SkillQuickPickItem
        | (vscode.QuickPickItem & { skill?: undefined; run: () => unknown });
      const quickPick = vscode.window.createQuickPick<SearchRow>();
      quickPick.matchOnDescription = true;
      quickPick.matchOnDetail = true;

      const updateSearchQuickPick = (value: string): void => {
        const result = searchSkills(skillIndex, value);
        const query = value.trim();
        // 0 件で行き止まりにせず、次の手を選べるようにする
        quickPick.items =
          result.items.length || !query
            ? result.items
            : [
                {
                  label: `$(github) ${messages.searchGitHubFor(query)}`,
                  alwaysShow: true,
                  run: () =>
                    vscode.commands.executeCommand(
                      "skillNinja.webSearch",
                      query,
                    ),
                },
                {
                  label: `$(cloud-download) ${messages.actionUpdateIndex()}`,
                  alwaysShow: true,
                  run: () =>
                    vscode.commands.executeCommand("skillNinja.updateIndex"),
                },
              ];
        quickPick.placeholder = result.truncated
          ? query
            ? `${messages.searchPlaceholder()} ${messages.searchResultsLimited(MAX_SEARCH_RESULTS, result.totalMatches)}`
            : `${messages.searchPlaceholder()} ${messages.browseResultsLimited(MAX_SEARCH_RESULTS)}`
          : messages.searchPlaceholder();
      };

      updateSearchQuickPick("");

      quickPick.onDidChangeValue((value) => {
        updateSearchQuickPick(value);
      });

      quickPick.onDidAccept(async () => {
        const selected = quickPick.selectedItems[0];
        if (selected && !selected.skill) {
          quickPick.hide();
          await selected.run();
          return;
        }
        if (selected?.skill) {
          quickPick.hide();

          const isFavorite = context.globalState
            .get<string[]>("favorites", [])
            .includes(getSkillId(selected.skill));
          // アクションメニューを表示
          const action = await vscode.window.showQuickPick(
            [
              { label: `$(add) ${messages.actionInstall()}`, value: "install" },
              { label: `$(eye) ${messages.actionPreview()}`, value: "preview" },
              {
                label: isFavorite
                  ? `$(star-full) ${messages.removeFromFavorites()}`
                  : `$(star) ${messages.addToFavorites()}`,
                value: "favorite",
              },
              {
                label: `$(link-external) ${messages.openOnGitHub()}`,
                value: "github",
              },
              { label: `$(close) ${messages.actionCancel()}`, value: "cancel" },
            ],
            {
              placeHolder: `${selected.skill.name}: ${
                selected.skill.description || ""
              }`,
            },
          );

          if (action?.value === "install") {
            await vscode.commands.executeCommand(
              "skillNinja.install",
              selected.skill,
            );
          } else if (action?.value === "preview") {
            await showSkillPreview(selected.skill, context);
          } else if (action?.value === "favorite") {
            await vscode.commands.executeCommand(
              "skillNinja.toggleFavorite",
              selected.skill,
            );
          } else if (action?.value === "github") {
            const url = await resolveSkillGitHubUrl(
              selected.skill,
              skillIndex?.sources || [],
            );
            if (url) {
              await vscode.env.openExternal(vscode.Uri.parse(url));
            }
          }
        }
      });

      quickPick.onDidHide(() => quickPick.dispose());
      quickPick.show();
    },
  );

  // Command: Search installed skills
  const searchInstalledCmd = vscode.commands.registerCommand(
    "skillNinja.searchInstalledSkills",
    async () => {
      // ビューの絞り込みに関係なく、すべての workspace フォルダのインストール済みから探す
      const folders = vscode.workspace.workspaceFolders ?? [];
      const skills = mergeInstalledSkills(
        await Promise.all(
          (folders.length ? folders : [undefined]).map(async (folder) => ({
            folderName: folder?.name,
            skills: await scanVisibleSkills(folder?.uri),
          })),
        ),
      );
      if (skills.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      const quickPick = vscode.window.createQuickPick<SkillQuickPickItem>();
      // 採点順を VS Code のラベル順に並べ替えさせない。未公開の設定なので失敗は無視する
      try {
        (quickPick as unknown as { sortByLabel: boolean }).sortByLabel = false;
      } catch {
        // 並び順がラベル順になるだけ
      }
      quickPick.placeholder = messages.searchInstalledPlaceholder();
      const update = (value: string): void => {
        quickPick.items = searchInstalledSkills(skills, value).items;
      };
      update("");
      quickPick.onDidChangeValue(update);
      quickPick.onDidAccept(async () => {
        const skill = quickPick.selectedItems[0]?.skill as
          | LocalSkill
          | undefined;
        if (!skill) {
          return;
        }
        quickPick.hide();
        const action = await vscode.window.showQuickPick(
          [
            {
              label: `$(go-to-file) ${messages.actionOpenSkillFile()}`,
              value: "open",
            },
            {
              label: `$(eye) ${messages.actionPreview()}`,
              value: "preview",
            },
          ],
          { placeHolder: `${skill.name} · ${skill.displayPath}` },
        );
        if (!action) {
          return;
        }
        const uri = vscode.Uri.file(skill.fullPath);
        try {
          if (action.value === "open") {
            await vscode.window.showTextDocument(uri);
          } else {
            // 手元の内容を表示する。ローカルのみのスキルでもオフラインでも見られる
            await vscode.commands.executeCommand("markdown.showPreview", uri);
          }
        } catch (error) {
          console.warn(
            `[Skill Ninja] Failed to open ${skill.fullPath}:`,
            error,
          );
          vscode.window.showWarningMessage(messages.skillNotFound(skill.name));
        }
      });
      quickPick.onDidHide(() => quickPick.dispose());
      quickPick.show();
    },
  );

  // Command: Install skill
  const installCmd = vscode.commands.registerCommand(
    "skillNinja.install",
    async (skillOrItem?: any, explicitTargetRoot?: SkillRoot) => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const skill = skillOrItem?.skill || skillOrItem;

      if (!skill && skillIndex) {
        await vscode.commands.executeCommand("skillNinja.search");
        return;
      }

      if (!skill?.name) {
        vscode.window.showErrorMessage(messages.invalidSkillInfo());
        return;
      }

      // 複数選択のツリーでは第 2 引数に選択配列が入る。配列をインストール先として使わない
      const targetRoot =
        (isSkillRootLike(explicitTargetRoot)
          ? explicitTargetRoot
          : undefined) || (await resolveInstallTargetRoot(wsFolder.uri));
      if (!targetRoot) {
        return;
      }

      // インストール済みを入れ直すときは、ローカルの編集を黙って消さない
      let edits: LocalEditState;
      try {
        edits = await detectInstallTargetEdits(
          targetRoot.rootUri.fsPath,
          resolveSkillFolderName(skill),
          skill.source,
          await getGitHubToken(),
        );
      } catch (error) {
        vscode.window.showErrorMessage(describeSourceUnreachable(error));
        return;
      }
      const overwriteChoice =
        edits === "clean"
          ? messages.actionReinstall()
          : await vscode.window.showWarningMessage(
              edits === "edited"
                ? messages.reinstallConfirmEdited(skill.name)
                : messages.reinstallConfirmReplace(skill.name),
              { modal: true },
              messages.actionKeepCurrent(),
              messages.actionReinstall(),
            );
      if (overwriteChoice !== messages.actionReinstall()) {
        return;
      }

      // 対象 skill と targetRoot を閉じ込めておき、再試行で選び直させない
      const runInstall = async () => {
        let installStatus: SkillInstallStatus = "ok";
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: messages.installing(skill.name),
          },
          async () => {
            const installResult = await installSkill(
              skill,
              wsFolder.uri,
              context,
              targetRoot,
            );
            installStatus = installResult.status;

            const config = vscode.workspace.getConfiguration("skillNinja");
            if (config.get<boolean>("autoUpdateInstruction")) {
              await updateInstructionFileForRoot(targetRoot, context);
            }
          },
        );

        // 🆕 バッジを一時表示
        markRecentlyInstalled(skill);

        // ステータスバーに表示
        statusBarItem.text =
          installStatus === "ok"
            ? `$(check) ${skill.name} ${
                isJapanese() ? "インストール完了" : "installed"
              }`
            : `$(warning) ${skill.name} ${
                isJapanese()
                  ? "一部ファイル未取得"
                  : "installed with missing file(s)"
              }`;
        statusBarItem.show();
        setTimeout(() => statusBarItem.hide(), 4000);

        // partial は installSkill 側で警告済みなので、成功通知で上書きしない
        if (installStatus === "ok") {
          vscode.window.showInformationMessage(
            messages.installSuccess(skill.name),
          );
        }
        refreshAllViews();

        // ツリービューでスキルを選択状態にする
        try {
          const targetProvider =
            targetRoot.scope === "workspace"
              ? workspaceProvider
              : userGlobalProvider;
          const targetTreeView =
            targetRoot.scope === "workspace"
              ? installedTreeView
              : userGlobalTreeView;
          const groups = await targetProvider.getChildren();
          for (const group of groups) {
            const items = await targetProvider.getChildren(group);
            const installedItem = items.find((treeItem) => {
              const root = getSkillRootFromItem(treeItem);
              return (
                treeItem.skill?.name === skill.name &&
                root !== undefined &&
                normalizeFileSystemPath(root.rootPath) ===
                  normalizeFileSystemPath(targetRoot.rootPath)
              );
            });
            if (installedItem) {
              await targetTreeView.reveal(installedItem, {
                select: true,
                focus: true,
              });
              break;
            }
          }
        } catch (error) {
          console.warn(
            `[Skill Ninja] Failed to reveal installed skill: ${skill.name}`,
            error,
          );
        }
      };

      try {
        await runInstall();
      } catch (error) {
        // 不完全インストールは installSkill 側で回復手段付きの通知済み
        if (error instanceof SkillInstallIncompleteError) {
          refreshAllViews();
          return;
        }
        if (error instanceof SkillUpdateRecoveryRequiredError) {
          reportReinstallRecovery(error.backupPath);
          return;
        }
        if (error instanceof SkillUpdateRecoveryStoreError) {
          reportRecoveryStore(error);
          return;
        }
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (isGitHubAuthFailure(error)) {
          await showAuthHelpWithRetry(runInstall);
        } else {
          vscode.window.showErrorMessage(messages.installFailed(errorMessage));
        }
      }
    },
  );

  // Command: Uninstall skill
  const isUninstallable = (item?: SkillTreeItem) =>
    item?.contextValue === "managedSkill" ||
    item?.contextValue === "managedUnregisteredSkill" ||
    item?.contextValue === "managedPendingSkill";

  function toUninstallTarget(
    name: string,
    root: SkillRoot,
    relativePath: string,
  ): UninstallTarget {
    return {
      name,
      root,
      relativePath,
      skillDir: resolveManagedSkillDirUri(root.rootUri, relativePath).fsPath,
    };
  }

  /** すべてのワークスペースフォルダとユーザー / グローバルの、アンインストールできるスキル */
  async function getUninstallChoices() {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const scans = await Promise.all(
      (folders.length ? folders : [undefined]).map(async (folder) =>
        (await getManagedInstalledEntries(folder?.uri))
          .filter((entry) => !entry.root.isReadOnly)
          .map((entry) => ({
            label: entry.meta.name,
            description:
              folders.length > 1 && entry.root.scope === "workspace"
                ? `${folder?.name}/${entry.root.displayPath}`
                : entry.root.displayPath,
            detail: entry.meta.relativePath || entry.meta.name,
            target: toUninstallTarget(
              entry.meta.name,
              entry.root,
              entry.meta.relativePath || entry.meta.name,
            ),
          })),
      ),
    );
    // 共有されるルートは 1 件にまとめる
    return [
      ...new Map(
        scans.flat().map((choice) => [choice.target.skillDir, choice]),
      ).values(),
    ];
  }

  async function uninstallTargets(targets: UninstallTarget[]): Promise<void> {
    if (targets.length > 1) {
      await runExclusiveBulk(showBulkBusy, () => uninstallSelected(targets));
    } else {
      await uninstallSelected(targets);
    }
  }

  async function uninstallSelected(targets: UninstallTarget[]): Promise<void> {
    const index = await loadSkillIndex(context);
    const token = await getGitHubToken();
    const roots = await getCurrentUpdateRoots();
    const workspaceUriOf = (root: SkillRoot) =>
      vscode.workspace.getWorkspaceFolder(root.rootUri)?.uri ??
      getActiveWorkspaceUri() ??
      root.rootUri;
    const afterRemove = async (roots: SkillRoot[]) => {
      await updateInstructionFilesForRoots(roots);
      refreshAllViews();
    };
    const reinstallRemoved = async (
      items: Parameters<UninstallDeps["reinstall"]>[0],
    ): Promise<void> => {
      // 1 件はまとめて実行ではないので、そのまま戻す
      const release = items.length > 1 ? tryStartBulkRun() : () => undefined;
      if (!release) {
        const action = messages.actionReinstall();
        void vscode.window
          .showInformationMessage(messages.bulkInstallBusy(), action)
          .then((choice) =>
            choice === action ? reinstallRemoved(items) : undefined,
          );
        return;
      }
      try {
        const restored: SkillRoot[] = [];
        for (const { target, reinstall } of items) {
          try {
            await restoreUninstalledSkill(
              reinstall,
              workspaceUriOf(target.root),
              target.root,
            );
            restored.push(target.root);
          } catch (error) {
            const blocked = describeBlockedSkillFolder(error);
            vscode.window.showErrorMessage(
              blocked
                ? `${target.name}: ${blocked}`
                : error instanceof SkillTargetOccupiedError
                  ? messages.restoreOccupied(target.name)
                  : messages.reinstallFailed(classifySkillInstallFailure(error)),
            );
          }
        }
        if (restored.length) {
          await afterRemove(restored);
        }
      } finally {
        release();
      }
    };
    // まとめて取得した配布元の内容。ローカルとの比較は確認の時点で行う
    const remoteFiles = new Map<string, SkillRemoteFiles>();
    let unreachable = false;
    // GitHub の予約分は使わず、残りは「確認できない」にする
    const request: typeof fetchGitHubWithOptionalAuthRetry = (...args) => {
      if (isGitHubQuotaLow()) {
        throw new Error("GitHub quota reserve reached");
      }
      return fetchGitHubWithOptionalAuthRetry(...args);
    };
    const readRemote: typeof readSkillRemoteFiles = async (
      revision,
      auth,
      signal,
    ) => {
      const key = JSON.stringify(revision);
      const files =
        remoteFiles.get(key) ??
        (await readSkillRemoteFiles(revision, auth, signal, request));
      remoteFiles.set(key, files);
      return files;
    };
    await runUninstall(targets, {
      mode: normalizeUninstallConfirmation(
        vscode.workspace
          .getConfiguration("skillNinja")
          .get("uninstallConfirmation"),
      ),
      // リモート接続先のファイルシステムはごみ箱を持たない
      trashAvailable: vscode.env.remoteName === undefined,
      prepare: async (items, signal, onProgress) => {
        if (isGitHubQuotaLow()) {
          return;
        }
        const metas = await Promise.all(
          items.map(async ({ skillDir }) => {
            try {
              const bytes = await vscode.workspace.fs.readFile(
                vscode.Uri.file(path.join(skillDir, ".skill-meta.json")),
              );
              const meta = JSON.parse(
                Buffer.from(bytes).toString("utf8"),
              ) as SkillMeta;
              return meta.sourceRevision && !isLocalInstalledSkillMeta(meta)
                ? [{ skillDir, meta }]
                : [];
            } catch {
              return [];
            }
          }),
        );
        try {
          await detectLocalEditsForAll(metas.flat(), token, {
            signal,
            onProgress,
            readRemote,
            prime: (owner, repo, commitSha, auth, abort) =>
              primeSkillSnapshot(owner, repo, commitSha, auth, abort, request),
          });
        } catch {
          // 届かないときは残りを問い合わせず「確認できない」にする
          unreachable = !signal.aborted;
        }
      },
      assess: (target) =>
        assessUninstall(target, index, {
          folderName: resolveSkillFolderName,
          // そのフォルダ自体が管理ルートの場合も、中のスキルが別に並ぶ
          rootsInside: (skillDir) =>
            roots
              .filter((root) => isInsidePath(skillDir, root.rootPath))
              .map(
                (root) =>
                  path.relative(skillDir, root.rootPath).replace(/\\/g, "/") ||
                  ".",
              ),
          hasPendingRecovery: (skillDir) =>
            assertNoSkillUpdateRecovery(context, skillDir).then(
              () => false,
              () => true,
            ),
          // 削除の確認は、配布元に届かないときも「確認できない」として続ける
          detectEdits: async (skillDir, meta) =>
            !remoteFiles.has(JSON.stringify(meta.sourceRevision)) &&
            (unreachable || isGitHubQuotaLow())
              ? "unverified"
              : detectLocalEdits(skillDir, meta, token, readRemote).catch(
                  () => "unverified" as const,
                ),
          hasUnsavedEdits: (skillDir) =>
            vscode.workspace.textDocuments.some(
              (document) =>
                document.isDirty &&
                isOpenedInside(skillDir, document.uri.fsPath),
            ),
        }),
      remove: (target, useTrash) =>
        uninstallSkillByPath(
          target.relativePath,
          workspaceUriOf(target.root),
          target.root.rootUri,
          { useTrash, expectedDir: target.skillDir },
        ),
      reinstall: reinstallRemoved,
      afterRemove,
    });
  }

  /** 消した内容と同じ revision を入れ直し、利用者が書いた説明と登録状態を戻す */
  async function restoreUninstalledSkill(
    { skill, meta }: { skill: Skill; meta: SkillMeta },
    workspaceUri: vscode.Uri,
    root: SkillRoot,
  ): Promise<void> {
    const pinned = pinnedRevision(meta, skill);
    await restoreSkill(
      skill,
      workspaceUri,
      context,
      root,
      pinned
        ? {
            downloadTarget: {
              owner: pinned.owner,
              repo: pinned.repo,
              branch: pinned.ref,
              remotePath: pinned.remotePath,
            },
            sourceRevision: pinned,
          }
        : {},
      meta,
    );
  }

  const uninstallCmd = vscode.commands.registerCommand(
    "skillNinja.uninstall",
    async (item?: SkillTreeItem, selection?: SkillTreeItem[]) => {
      let targets: UninstallTarget[] = [];

      if (item) {
        // 複数選択の行から実行されたら、選択中のアンインストールできる行すべてを対象にする
        const picked =
          Array.isArray(selection) && selection.includes(item)
            ? selection
            : [item];
        targets = picked.filter(isUninstallable).flatMap((row) => {
          const root = getSkillRootFromItem(row);
          const skill = row.skill as Skill & { relativePath?: string };
          const relativePath = skill?.relativePath || skill?.path;
          return root && relativePath
            ? [toUninstallTarget(skill.name, root, relativePath)]
            : [];
        });
        if (!targets.length) {
          vscode.window.showWarningMessage(messages.uninstallNothingSelected());
          return;
        }
      } else {
        // フォルダを開いていなくても、ユーザー / グローバルのスキルは選べる
        const choices = await getUninstallChoices();
        if (choices.length === 0) {
          vscode.window.showInformationMessage(messages.noInstalledSkills());
          return;
        }
        const selected = await vscode.window.showQuickPick(choices, {
          placeHolder: messages.selectSkillToUninstall(),
        });
        if (!selected) {
          return;
        }
        targets = [selected.target];
      }

      try {
        await uninstallTargets(targets);
      } catch (error) {
        vscode.window.showErrorMessage(messages.uninstallFailed(String(error)));
      }
    },
  );

  /** 一括操作は同時に 1 つだけ。使用中なら案内して何もしない */
  function bulkCommand<A extends unknown[]>(
    run: (...args: A) => Promise<unknown>,
  ): (...args: A) => Promise<unknown> {
    return (...args: A) => runExclusiveBulk(showBulkBusy, () => run(...args));
  }

  // Command: Reinstall all skills
  const repairIncompleteCmd = vscode.commands.registerCommand(
    "skillNinja.repairIncomplete",
    bulkCommand(async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const incompleteEntries = await findIncompleteInstalledSkills(
        wsFolder.uri,
      );
      if (incompleteEntries.length === 0) {
        vscode.window.showInformationMessage(
          messages.repairIncompleteNoTargets(),
        );
        return;
      }

      const index = await loadSkillIndex(context);
      const repairItems: BulkInstallItem[] = [];
      let repairMissing = 0;
      for (const { root, meta } of incompleteEntries) {
        const skill = findIndexedSkillForInstalledMeta(index.skills, meta);
        if (!skill || root.isReadOnly || !root.isManaged) {
          repairMissing += 1;
          continue;
        }
        repairItems.push({
          skill,
          root,
          label: meta.name,
          uninstallRelativePath: meta.relativePath || meta.name,
          installedMeta: meta,
        });
      }

      if (repairItems.length === 0) {
        vscode.window.showWarningMessage(messages.repairIncompleteNoTargets());
        return;
      }

      // 不完全なコピーは配布元と比べられないので、書いた直後の内容と比べる
      if (
        !(await confirmEditedReinstall(
          repairItems,
          undefined,
          undefined,
          (targets) =>
            Promise.all(
              targets.map(({ skillDir, meta }) =>
                detectIncompleteCopyEdits(
                  skillDir,
                  (meta as SkillMeta).incompleteSnapshot,
                ),
              ),
            ),
        ))
      ) {
        return;
      }

      let repairCancelled = false;
      const repairOutcomes = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: messages.repairIncompleteTitle(),
          cancellable: true,
        },
        async (progress, token) => {
          const result = await runBulkInstall(
            repairItems,
            context,
            wsFolder.uri,
            progress,
            { autoRetry: true, token },
          );
          repairCancelled = token.isCancellationRequested;
          return result;
        },
      );

      await updateInstructionFilesForRoots(
        repairOutcomes.map((outcome) => outcome.item.root),
      );
      refreshAllViews();

      const repairSummary = summarizeBulkInstall(repairOutcomes);
      await showBulkInstallSummary(
        messages.repairIncompleteSummary(
          repairOutcomes.length - repairSummary.failedCount,
          repairOutcomes.length + repairMissing,
        ) +
          formatPartialInstallSuffix(repairSummary.partialCount) +
            formatRateLimitStoppedSuffix(
              repairSummary.rateLimitedNotAttemptedCount,
              repairSummary.rateLimitReached,
            ) +
          formatCancelledSuffix(
            repairOutcomes.length,
            repairItems.length,
            repairCancelled,
          ) +
          (repairMissing > 0
            ? isJapanese()
              ? `（インデックス未検出 ${repairMissing} 個はスキップ）`
              : ` (${repairMissing} missing-from-index skill(s) skipped)`
            : ""),
        repairOutcomes,
        context,
        wsFolder.uri,
      );
    }),
  );

  const reinstallAllCmd = vscode.commands.registerCommand(
    "skillNinja.reinstallAll",
    bulkCommand(async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const installedEntries = await getManagedInstalledEntries(wsFolder.uri);
      if (installedEntries.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      const reinstallableEntries = installedEntries.filter((entry) =>
        shouldCheckManagedInstalledSkillAgainstIndex(entry),
      );
      const skippedLocalCount =
        installedEntries.length - reinstallableEntries.length;

      if (reinstallableEntries.length === 0) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? "インデックスから再インストールできるリモートスキルはありません。ローカルスキルは対象外です。"
            : "No remote-index skills can be reinstalled. Local skills are excluded.",
        );
        return;
      }

      const confirm = await vscode.window.showWarningMessage(
        isJapanese()
          ? `${reinstallableEntries.length} 個のスキルを再インストールしますか？${
              skippedLocalCount > 0
                ? `（ローカルスキル ${skippedLocalCount} 個は対象外）`
                : ""
            }`
          : `Reinstall ${reinstallableEntries.length} skills?${
              skippedLocalCount > 0
                ? ` (${skippedLocalCount} local skill(s) excluded)`
                : ""
            }`,
        { modal: true },
        isJapanese() ? "再インストール" : "Reinstall",
      );

      if (!confirm) {
        return;
      }

      const run = await runBulkReinstall({
        title: isJapanese()
          ? "スキルを再インストール中..."
          : "Reinstalling skills...",
        entries: reinstallableEntries,
        workspaceUri: wsFolder.uri,
      });

      if (run === "no-targets") {
        vscode.window.showWarningMessage(
          isJapanese()
            ? "更新後もインデックスに見つかる再インストール対象がありませんでした。"
            : "No reinstallable skills were found in the index after update.",
        );
        return;
      }
      if (!run) {
        return;
      }
      const {
        resolved,
        items: bulkItems,
        outcomes,
        missingFromIndex,
        cancelled: reinstallAllCancelled,
      } = run;
      const targetEntries = resolved.installableEntries;

      const bulkSummary = summarizeBulkInstall(outcomes);
      const failed = bulkSummary.failedCount + missingFromIndex;
      const unsafeSkips = bulkSummary.unsafeSkips;

      await updateInstructionFilesForRoots(
        targetEntries.map((entry) => entry.root),
      );

      refreshAllViews();
      // 中断した分を成功件数に入れないよう、実際に処理した件数で集計する
      const summary = summarizeBatchOutcome(
        outcomes.length + missingFromIndex,
        failed,
      );
      const summarySuffix =
        skippedLocalCount > 0
          ? isJapanese()
            ? `（ローカルスキル ${skippedLocalCount} 個は対象外）`
            : ` (${skippedLocalCount} local skill(s) excluded)`
          : "";
      const missingSuffix =
        resolved.skippedMissingCount > 0
          ? isJapanese()
            ? `（インデックス未検出 ${resolved.skippedMissingCount} 個はスキップ${resolved.disabledMissingCount > 0 ? `、うち ${resolved.disabledMissingCount} 個は今後確認しない設定` : ""}）`
            : ` (${resolved.skippedMissingCount} missing-from-index skill(s) skipped${resolved.disabledMissingCount > 0 ? `, ${resolved.disabledMissingCount} disabled for future checks` : ""})`
          : "";
      const fullSummarySuffix = `${summarySuffix}${missingSuffix}${formatUnsafeSkipSuffix(unsafeSkips)}${formatPartialInstallSuffix(bulkSummary.partialCount)}${formatRateLimitStoppedSuffix(bulkSummary.rateLimitedNotAttemptedCount, bulkSummary.rateLimitReached)}${formatCancelledSuffix(outcomes.length, bulkItems.length, reinstallAllCancelled)}`;
      if (summary.isPartialFailure || summary.isTotalFailure) {
        await showBulkInstallSummary(
          isJapanese()
            ? `${summary.succeededCount}/${summary.totalCount} 個のスキルを再インストールしました（${summary.failedCount} 個失敗）${fullSummarySuffix}`
            : `Reinstalled ${summary.succeededCount}/${summary.totalCount} skills (${summary.failedCount} failed)${fullSummarySuffix}`,
          outcomes,
          context,
          wsFolder.uri,
        );
      } else {
        await showBulkInstallSummary(
          isJapanese()
            ? `${summary.totalCount} 個のスキルを再インストールしました${fullSummarySuffix}`
            : `Reinstalled ${summary.totalCount} skills${fullSummarySuffix}`,
          outcomes,
          context,
          wsFolder.uri,
        );
      }
    }),
  );

  const reinstallRootCmd = vscode.commands.registerCommand(
    "skillNinja.reinstallRoot",
    bulkCommand(async (item?: SkillTreeItem) => {
      const targetRoot = resolveCurrentSkillRoot(
        item,
        await getCurrentUpdateRoots(),
      );
      if (!targetRoot || !targetRoot.isManaged || targetRoot.isReadOnly) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? targetRoot
              ? "このスキルルートは読み取り専用です。"
              : "対象のスキルルートを特定できません。ルートを選び直してください。"
            : targetRoot
              ? "This skill root is read-only."
              : "Could not resolve the current skill root. Select the root again.",
        );
        return;
      }
      const wsFolder = {
        uri:
          vscode.workspace.getWorkspaceFolder(targetRoot.rootUri)?.uri ??
          targetRoot.rootUri,
      };

      const reinstallableEntries =
        await getReinstallableEntriesForRoot(targetRoot);
      const installedMeta = await getInstalledSkillsWithMeta(
        wsFolder.uri,
        targetRoot.rootUri,
      );
      const skippedLocalCount =
        installedMeta.length - reinstallableEntries.length;

      if (reinstallableEntries.length === 0) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? "このスキルルートには、インデックスから再インストールできるリモートスキルがありません。"
            : "This skill root has no remote-index skills to reinstall.",
        );
        return;
      }

      const rootLabel = getSkillRootGroupLabel(targetRoot);
      const confirm = await vscode.window.showWarningMessage(
        isJapanese()
          ? `${rootLabel} の ${reinstallableEntries.length} 個のリモートスキルを再インストールしますか？${
              skippedLocalCount > 0
                ? `（ローカルスキル ${skippedLocalCount} 個は対象外）`
                : ""
            }`
          : `Reinstall ${reinstallableEntries.length} remote skill(s) in ${rootLabel}?${
              skippedLocalCount > 0
                ? ` (${skippedLocalCount} local skill(s) excluded)`
                : ""
            }`,
        { modal: true },
        isJapanese() ? "再インストール" : "Reinstall",
      );

      if (!confirm) {
        return;
      }

      const run = await runBulkReinstall({
        title: isJapanese()
          ? `${rootLabel} のリモートスキルを再インストール中...`
          : `Reinstalling remote skills in ${rootLabel}...`,
        entries: reinstallableEntries,
        workspaceUri: wsFolder.uri,
      });

      if (run === "no-targets") {
        vscode.window.showWarningMessage(
          isJapanese()
            ? "更新後もこのルートにインデックスから再インストールできるスキルがありませんでした。"
            : "No remote-index skills in this root were found after update.",
        );
        return;
      }
      if (!run) {
        return;
      }
      const {
        resolved,
        items: rootBulkItems,
        outcomes: rootOutcomes,
        missingFromIndex: rootMissingFromIndex,
        cancelled: rootReinstallCancelled,
      } = run;

      for (const outcome of rootOutcomes) {
        if (outcome.status !== "failed") {
          markRecentlyInstalled(outcome.item.skill);
        }
      }

      const rootBulkSummary = summarizeBulkInstall(rootOutcomes);
      const failed = rootBulkSummary.failedCount + rootMissingFromIndex;
      const unsafeSkips = rootBulkSummary.unsafeSkips;

      await updateInstructionFilesForRoots([targetRoot]);
      refreshAllViews();
      const rootSummary = summarizeBatchOutcome(
        rootOutcomes.length + rootMissingFromIndex,
        failed,
      );
      const rootSummarySuffix =
        skippedLocalCount > 0
          ? isJapanese()
            ? `（ローカルスキル ${skippedLocalCount} 個は対象外）`
            : ` (${skippedLocalCount} local skill(s) excluded)`
          : "";
      const rootMissingSuffix =
        resolved.skippedMissingCount > 0
          ? isJapanese()
            ? `（インデックス未検出 ${resolved.skippedMissingCount} 個はスキップ${resolved.disabledMissingCount > 0 ? `、うち ${resolved.disabledMissingCount} 個は今後確認しない設定` : ""}）`
            : ` (${resolved.skippedMissingCount} missing-from-index skill(s) skipped${resolved.disabledMissingCount > 0 ? `, ${resolved.disabledMissingCount} disabled for future checks` : ""})`
          : "";
      const fullRootSummarySuffix = `${rootSummarySuffix}${rootMissingSuffix}${formatUnsafeSkipSuffix(unsafeSkips)}${formatPartialInstallSuffix(rootBulkSummary.partialCount)}${formatRateLimitStoppedSuffix(rootBulkSummary.rateLimitedNotAttemptedCount, rootBulkSummary.rateLimitReached)}${formatCancelledSuffix(rootOutcomes.length, rootBulkItems.length, rootReinstallCancelled)}`;
      if (rootSummary.isPartialFailure || rootSummary.isTotalFailure) {
        await showBulkInstallSummary(
          isJapanese()
            ? `${rootLabel}: ${rootSummary.succeededCount}/${rootSummary.totalCount} 個のリモートスキルを再インストールしました（${rootSummary.failedCount} 個失敗）${fullRootSummarySuffix}`
            : `${rootLabel}: reinstalled ${rootSummary.succeededCount}/${rootSummary.totalCount} remote skill(s) (${rootSummary.failedCount} failed)${fullRootSummarySuffix}`,
          rootOutcomes,
          context,
          wsFolder.uri,
        );
      } else {
        await showBulkInstallSummary(
          isJapanese()
            ? `${rootLabel} の ${rootSummary.totalCount} 個のリモートスキルを再インストールしました${fullRootSummarySuffix}`
            : `Reinstalled ${rootSummary.totalCount} remote skill(s) in ${rootLabel}${fullRootSummarySuffix}`,
          rootOutcomes,
          context,
          wsFolder.uri,
        );
      }
    }),
  );

  // Command: Reinstall single skill
  const reinstallCmd = vscode.commands.registerCommand(
    "skillNinja.reinstall",
    async (item?: SkillTreeItem) => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      // ツリーアイテムからスキル情報を取得
      const skill = item?.skill;
      if (!skill?.name) {
        vscode.window.showErrorMessage(messages.invalidSkillInfo());
        return;
      }

      const targetRoot = resolveCurrentSkillRoot(
        item,
        await getCurrentUpdateRoots(),
      );
      if (!targetRoot?.isManaged || targetRoot.isReadOnly) {
        vscode.window.showErrorMessage(
          isJapanese()
            ? "再インストール先のスキルルートを特定できません"
            : "Could not resolve the target skill root for reinstall.",
        );
        return;
      }

      // メタデータからソース情報を取得
      const installedMeta = await getInstalledSkillsWithMeta(
        wsFolder.uri,
        targetRoot.rootUri,
      );
      const byName = installedMeta.filter((m) => m.name === skill.name);
      const meta =
        byName.find((m) => m.relativePath === skill.path) ??
        (byName.length === 1 ? byName[0] : undefined);
      if (!meta) {
        vscode.window.showErrorMessage(
          isJapanese()
            ? `${skill.name} のメタデータが見つかりません`
            : `Metadata not found for ${skill.name}`,
        );
        return;
      }

      // インデックスからスキル情報を取得
      let index = await loadSkillIndex(context);
      if (meta.reinstallDisabled) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? `${skill.name} は今後の再インストール確認から除外されています。必要な場合は .skill-meta.json の reinstallDisabled を解除してください。`
            : `${skill.name} is disabled for future reinstall checks. Remove reinstallDisabled from .skill-meta.json if you want to check it again.`,
        );
        return;
      }
      if (isLocalInstalledSkillMeta(meta)) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? `${skill.name} はローカルスキルのため、インデックスからの再インストール対象外です。`
            : `${skill.name} is a local skill, so it cannot be reinstalled from the remote index.`,
        );
        return;
      }
      let fullSkill = findIndexedSkillForInstalledMeta(index.skills, meta);

      // インデックスに見つからない場合は自動で更新を試みる
      if (!fullSkill) {
        index = await refreshIndexForInstalledMetas(index, [meta]);

        // 再検索
        fullSkill = findIndexedSkillForInstalledMeta(index.skills, meta);

        if (!fullSkill) {
          const disabledCount = await offerDisableMissingReinstallChecks([
            { root: targetRoot, meta },
          ]);
          vscode.window.showErrorMessage(
            isJapanese()
              ? `${skill.name} がインデックスに見つかりません。${disabledCount > 0 ? "今後の再インストール確認から除外しました。" : "ソースリポジトリを確認してください。"}`
              : `${skill.name} not found in index. ${disabledCount > 0 ? "Disabled it for future reinstall checks." : "Please check source repositories."}`,
          );
          if (disabledCount > 0) {
            refreshInstalledViews();
          }
          return;
        }
      }

      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: isJapanese()
              ? `${skill.name} を再インストール中...`
              : `Reinstalling ${skill.name}...`,
          },
          async () => {
            const token = await getGitHubToken();
            const target = await resolveSkillDownloadTarget(
              fullSkill,
              index.sources.find((source) => source.id === fullSkill.source),
              token,
            );
            if (!target) {
              throw new Error("Unresolved skill source");
            }
            const revision = await createSkillRevisionResolver(token)(target);
            await installSkillUpdate(
              fullSkill,
              wsFolder.uri,
              context,
              targetRoot,
              meta,
              revision,
              {
                // 取得元のパスを記録していない古いインストールは、明示的な再インストールで取り込み直す
                rebind: !meta.remotePath,
                confirmReplace: async () => {
                  const edits = await detectLocalEdits(
                    resolveManagedSkillDirUri(
                      targetRoot.rootUri,
                      meta.relativePath || meta.name,
                    ).fsPath,
                    meta,
                    token,
                  );
                  return (
                    (await vscode.window.showWarningMessage(
                      edits === "edited"
                        ? messages.reinstallConfirmEdited(skill.name)
                        : messages.reinstallConfirmReplace(skill.name),
                      { modal: true },
                      ...(edits === "clean"
                        ? []
                        : [messages.actionKeepCurrent()]),
                      messages.actionReinstall(),
                    )) === messages.actionReinstall()
                  );
                },
              },
            );
          },
        );

        // 🆕 バッジを一時表示
        markRecentlyInstalled(skill);

        // ステータスバーに表示
        statusBarItem.text = `$(sync) ${skill.name} ${
          isJapanese() ? "再インストール完了" : "reinstalled"
        }`;
        statusBarItem.show();
        setTimeout(() => statusBarItem.hide(), 4000);

        vscode.window.showInformationMessage(
          isJapanese()
            ? `${skill.name} を再インストールしました`
            : `Reinstalled ${skill.name}`,
        );
        refreshAllViews();
      } catch (error) {
        const kind = classifySkillInstallFailure(error);
        if (kind === "cancelled") {
          return;
        }
        if (error instanceof SkillUpdateRecoveryRequiredError) {
          reportReinstallRecovery(error.backupPath);
          refreshAllViews();
          return;
        }
        if (error instanceof SkillUpdateRecoveryStoreError) {
          reportRecoveryStore(error);
          return;
        }
        skillStateChannel.appendLine(`[Reinstall] ${kind}`);
        const blocked = describeBlockedSkillFolder(error);
        vscode.window.showErrorMessage(
          blocked
            ? `${skill.name}: ${blocked}`
            : error instanceof SkillUpdateConflictError
              ? messages.reinstallLocalConflict()
              : kind === "rate-limit" && getLastGhCliFailure() === "timeout"
                ? `${messages.reinstallFailed(kind)} ${messages.ghCliTimeoutRateLimitHint()}`
                : messages.reinstallFailed(kind),
        );
        return;
      }
      if (
        vscode.workspace
          .getConfiguration("skillNinja")
          .get<boolean>("autoUpdateInstruction")
      ) {
        try {
          await updateInstructionFileForRoot(targetRoot, context);
        } catch {
          outputWriteFeedback.record("reinstall-output", "failed");
        }
      }
    },
  );

  // Command: Uninstall all skills (with warning)
  const uninstallAllCmd = vscode.commands.registerCommand(
    "skillNinja.uninstallAll",
    bulkCommand(async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const installedEntries = await getManagedInstalledEntries(wsFolder.uri);
      if (installedEntries.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      // 2段階確認
      const trashAvailable = vscode.env.remoteName === undefined;
      const confirm1 = await vscode.window.showWarningMessage(
        isJapanese()
          ? `${installedEntries.length} 個のスキルをすべてアンインストールしますか？`
          : `Uninstall all ${installedEntries.length} skills?`,
        { modal: true },
        isJapanese() ? "続ける" : "Continue",
      );

      if (!confirm1) {
        return;
      }

      const confirm2 = await vscode.window.showWarningMessage(
        trashAvailable
          ? isJapanese()
            ? "本当にすべてのスキルをアンインストールしますか？アンインストールしたスキルはごみ箱へ移動します。"
            : "Are you sure you want to uninstall ALL skills? They will be moved to the trash."
          : isJapanese()
            ? `本当にすべてのスキルを完全に削除しますか？${messages.uninstallNoTrash()}`
            : `Are you sure you want to permanently delete ALL skills? ${messages.uninstallNoTrash()}`,
        { modal: true },
        isJapanese() ? "すべてアンインストール" : "Uninstall All",
      );

      if (!confirm2) {
        return;
      }

      let deletedCount = 0;
      let failedCount = 0;
      let blockedReason: string | undefined;
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: isJapanese()
            ? "すべてのスキルをアンインストール中..."
            : "Uninstalling all skills...",
          cancellable: false,
        },
        async (progress) => {
          let completed = 0;
          for (const { root, meta } of installedEntries) {
            progress.report({
              message: `${meta.name} (${completed + 1}/${installedEntries.length})`,
              increment: 100 / installedEntries.length,
            });
            try {
              await uninstallSkillByPath(
                meta.relativePath || meta.name,
                wsFolder.uri,
                root.rootUri,
                { useTrash: trashAvailable },
              );
              deletedCount++;
            } catch (error) {
              failedCount++;
              console.error(`Failed to uninstall ${meta.name}:`, error);
              const blocked = describeBlockedSkillFolder(error);
              if (blocked) {
                blockedReason ??= `${meta.name}: ${blocked}`;
              }
            }
            completed++;
          }
        },
      );

      await updateInstructionFilesForRoots(
        installedEntries.map((entry) => entry.root),
      );

      refreshAllViews();
      vscode.window.showInformationMessage(
        messages.bulkUninstallSummary(deletedCount, failedCount) +
          (blockedReason ? ` ${blockedReason}` : ""),
      );
    }),
  );

  // Command: Install Bundle (全スキル一括インストール)
  const installBundleCmd = vscode.commands.registerCommand(
    "skillNinja.installBundle",
    bulkCommand(async (item?: SkillTreeItem) => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const bundle = item?.bundle;
      if (!bundle) {
        vscode.window.showErrorMessage(
          isJapanese() ? "バンドル情報がありません" : "No bundle information",
        );
        return;
      }

      const index = await loadSkillIndex(context);

      // インストール順序を決定（installOrderがあればそれを使用、なければskills配列）
      const installOrder = bundle.installOrder || bundle.skills;

      // 確認ダイアログ
      const confirm = await vscode.window.showInformationMessage(
        isJapanese()
          ? `「${bundle.name}」の ${installOrder.length} 個のスキルをインストールしますか？`
          : `Install ${installOrder.length} skills from "${bundle.name}"?`,
        { modal: true },
        isJapanese() ? "インストール" : "Install",
      );

      if (!confirm) {
        return;
      }

      const targetRoot = await resolveInstallTargetRoot(wsFolder.uri);
      if (!targetRoot) {
        return;
      }

      const bundleItems: BulkInstallItem[] = [];
      let bundleMissing = 0;
      for (const skillName of installOrder) {
        const skill = index.skills.find(
          (s: Skill) => s.name === skillName && s.source === bundle.source,
        );
        if (!skill) {
          console.warn(`Skill not found in index: ${skillName}`);
          bundleMissing += 1;
          continue;
        }
        bundleItems.push({ skill, root: targetRoot, label: skillName });
      }

      let bundleCancelled = false;
      let bundleKept: number | undefined = 0;
      const bundleOutcomes = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: isJapanese()
            ? `${bundle.name} をインストール中...`
            : `Installing ${bundle.name}...`,
          cancellable: true,
        },
        async (progress, token) => {
          try {
            bundleKept = await keepEditedBundleItems(
              bundleItems,
              () => token.isCancellationRequested,
              (done, total) =>
                progress.report({
                  message: messages.reinstallCheckingEdits(done, total),
                }),
            );
          } catch (error) {
            if (token.isCancellationRequested) {
              bundleKept = undefined;
            } else if (isSourceUnreachableError(error)) {
              void vscode.window.showErrorMessage(
                describeSourceUnreachable(error),
              );
              bundleKept = undefined;
            } else {
              throw error;
            }
          }
          if (bundleKept === undefined) {
            return [];
          }
          const result = await runBulkInstall(
            bundleItems,
            context,
            wsFolder.uri,
            progress,
            { autoRetry: true, token },
          );
          bundleCancelled = token.isCancellationRequested;
          return result;
        },
      );
      if (bundleKept === undefined) {
        return;
      }

      for (const outcome of bundleOutcomes) {
        if (outcome.status !== "failed") {
          markRecentlyInstalled(outcome.item.skill);
        }
      }

      const bundleSummary = summarizeBulkInstall(bundleOutcomes);
      const bundleFailed = bundleSummary.failedCount + bundleMissing;
      // 中断した分を成功件数へ入れないよう、処理した件数を分母にする
      const bundleProcessed = bundleOutcomes.length + bundleMissing;
      const bundleSuffix = `${formatUnsafeSkipSuffix(bundleSummary.unsafeSkips)}${formatPartialInstallSuffix(bundleSummary.partialCount)}${formatRateLimitStoppedSuffix(bundleSummary.rateLimitedNotAttemptedCount, bundleSummary.rateLimitReached)}${formatCancelledSuffix(bundleOutcomes.length, bundleItems.length, bundleCancelled)}${
        bundleKept
          ? isJapanese()
            ? `（編集のある ${bundleKept} 個は残しました）`
            : ` (kept ${bundleKept} edited)`
          : ""
      }`;
      await showBulkInstallSummary(
        bundleFailed > 0
          ? isJapanese()
            ? `${bundle.name}: ${bundleProcessed - bundleFailed}/${bundleProcessed} 個インストール完了（${bundleFailed} 個失敗）${bundleSuffix}`
            : `${bundle.name}: ${bundleProcessed - bundleFailed}/${bundleProcessed} installed (${bundleFailed} failed)${bundleSuffix}`
          : isJapanese()
            ? `${bundle.name} のインストール完了（${bundleProcessed} 個のスキル）${bundleSuffix}`
            : `${bundle.name} installed (${bundleProcessed} skills)${bundleSuffix}`,
        bundleOutcomes,
        context,
        wsFolder.uri,
      );

      await updateInstructionFilesForRoots([targetRoot]);

      refreshAllViews();
    }),
  );

  // Command: Install the skills selected in the Browse tree (Ctrl / Shift + click)
  // ハンドラーは起動後に呼ばれるので、後ろで宣言する bulkInstallDeps を参照してよい
  const installSelectedSkillsCmd = vscode.commands.registerCommand(
    "skillNinja.installSelectedSkills",
    async (clicked?: SkillTreeItem, selection?: SkillTreeItem[]) => {
      const skills = collectSkillsFromTreeArgs<Skill>(clicked, selection);
      if (skills.length === 0) {
        vscode.window.showInformationMessage(messages.installSelectedNone());
        return;
      }
      await installSkillsBulk(bulkInstallDeps, {
        skills,
        label: messages.installSelectedTitle(),
      });
    },
  );

  // Command: Pick several skills from the Browse list (respects its filter and sort)
  const installMultipleCmd = vscode.commands.registerCommand(
    "skillNinja.installMultiple",
    async () => {
      if (!vscode.workspace.workspaceFolders?.[0]) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const index = await loadSkillIndex(context);
      await browseProvider.ensureInstalledSkillKeys();
      const options = getSkillViewOptions("browse");
      const candidates = listBulkCandidates(index.skills, options);
      if (candidates.length === 0) {
        vscode.window.showInformationMessage(
          messages.installMultipleNoCandidates(),
        );
        return;
      }

      const isJa = isJapanese();
      const isInstalled = (skill: Skill) =>
        browseProvider.isSkillInstalled(skill);
      type PickItem = vscode.QuickPickItem & { skill: Skill };
      const pickItems: PickItem[] = candidates.map((skill) => {
        const invocation = normalizeSkillInvocation(skill.invocation);
        const badges = [skill.source];
        if (isInstalled(skill)) {
          badges.push(messages.installedBadge());
        }
        if (invocation !== "auto") {
          badges.push(getInvocationLabelText(invocation, isJa));
        }
        return {
          label: `$(${
            isInstalled(skill)
              ? "check"
              : getInvocationIconId(invocation, "package")
          }) ${skill.name}`,
          description: badges.join(" • "),
          detail: getLocalizedDescription(skill, isJa),
          skill,
        };
      });

      const picked = await new Promise<Skill[] | undefined>((resolve) => {
        const picker = vscode.window.createQuickPick<PickItem>();
        const activeOptions = describeViewOptionsParts("browse", options);
        picker.title = activeOptions
          ? `${messages.installMultipleTitle()} — ${activeOptions}`
          : messages.installMultipleTitle();
        picker.placeholder = messages.installMultiplePlaceholder();
        picker.canSelectMany = true;
        picker.matchOnDescription = true;
        picker.matchOnDetail = true;
        picker.items = pickItems;

        let accepted = false;
        // QuickPick は項目を無効化できないので、選ばれたインストール済みを即座に外す
        picker.onDidChangeSelection((selected) => {
          const selectable = keepSelectable(selected, (item) =>
            isInstalled(item.skill),
          );
          if (selectable.length !== selected.length) {
            picker.selectedItems = selectable;
          }
        });
        picker.onDidAccept(() => {
          accepted = true;
          resolve(
            keepSelectable(picker.selectedItems, (item) =>
              isInstalled(item.skill),
            ).map((item) => item.skill),
          );
          picker.hide();
        });
        picker.onDidHide(() => {
          if (!accepted) {
            resolve(undefined);
          }
          picker.dispose();
        });
        picker.show();
      });

      if (!picked) {
        return;
      }
      if (picked.length === 0) {
        // Enter を押したのに何も起きないと、壊れたように見える
        vscode.window.showInformationMessage(
          messages.installMultipleNoneSelected(),
        );
        return;
      }
      await installSkillsBulk(bulkInstallDeps, {
        skills: picked,
        label: messages.installSelectedTitle(),
      });
    },
  );

  // Command: Install every skill shown under a source (respects the Browse filter)
  const installSourceSkillsCmd = vscode.commands.registerCommand(
    "skillNinja.installSourceSkills",
    async (item?: SkillTreeItem) => {
      const source = item?.source;
      if (!source) {
        vscode.window.showErrorMessage(
          isJapanese() ? "ソース情報がありません" : "No source information",
        );
        return;
      }

      const index = await loadSkillIndex(context);
      const options = getSkillViewOptions("browse");
      const skills = listBulkCandidates(
        index.skills.filter((skill) => skill.source === source.id),
        options,
      );
      const activeOptions = describeViewOptionsParts("browse", options);
      const label = activeOptions
        ? `${source.name} (${activeOptions})`
        : source.name;

      await installSkillsBulk(bulkInstallDeps, {
        skills,
        label: source.name,
        confirm: async (plan) => {
          const excluded = plan.nameConflicts + plan.installedNameConflicts;
          const detail = [
            plan.alreadyInstalled > 0
              ? messages.bulkInstallConfirmDetail(plan.alreadyInstalled)
              : "",
            excluded > 0
              ? messages.bulkInstallConfirmConflictDetail(excluded)
              : "",
            plan.toInstall.length > BULK_INSTALL_LARGE_THRESHOLD
              ? messages.bulkInstallLargeWarning()
              : "",
          ]
            .filter(Boolean)
            .join("\n\n");
          const answer = await vscode.window.showInformationMessage(
            messages.bulkInstallConfirm(plan.toInstall.length, label),
            { modal: true, detail },
            isJapanese() ? "インストール" : "Install",
          );
          return answer !== undefined;
        },
      });
    },
  );

  // 一括インストールが使う activate スコープの関数。値を渡すだけで、ここでは何も呼ばない
  const bulkInstallDeps: BulkInstallDeps = {
    context,
    browseProvider,
    resolveInstallTargetRoot,
    markRecentlyInstalled,
    updateInstructionFilesForRoots,
    refreshAllViews,
  };

  // Command: Select skills and uninstall
  const uninstallMultipleCmd = vscode.commands.registerCommand(
    "skillNinja.uninstallMultiple",
    async () => {
      const installedChoices = await getUninstallChoices();
      if (installedChoices.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      // ビューで選択している行は、最初からチェックしておく
      const treeSelection = new Set(
        [...installedTreeView.selection, ...userGlobalTreeView.selection]
          .filter(isUninstallable)
          .flatMap((row) => {
            const root = getSkillRootFromItem(row);
            const relativePath = (row.skill as { relativePath?: string })
              ?.relativePath;
            return root && relativePath
              ? [toUninstallTarget("", root, relativePath).skillDir]
              : [];
          }),
      );
      const items = installedChoices.map((choice) => ({
        ...choice,
        picked: treeSelection.has(choice.target.skillDir),
      }));
      const selected = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        placeHolder: messages.selectSkillsToUninstall(),
      });

      if (!selected || selected.length === 0) {
        return;
      }

      try {
        await uninstallTargets(selected.map((item) => item.target));
      } catch (error) {
        vscode.window.showErrorMessage(messages.uninstallFailed(String(error)));
      }
    },
  );

  // Command: Reinstall multiple skills (QuickPick)
  const reinstallMultipleCmd = vscode.commands.registerCommand(
    "skillNinja.reinstallMultiple",
    bulkCommand(async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const installedEntries = await getManagedInstalledEntries(wsFolder.uri);
      if (installedEntries.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      const selected = await vscode.window.showQuickPick(
        installedEntries.map((entry) => ({
          label: entry.meta.name,
          description: entry.root.displayPath,
          detail: entry.meta.source,
          picked: false,
          entry,
        })),
        {
          canPickMany: true,
          placeHolder: isJapanese()
            ? "再インストールするスキルを選択（複数選択可）"
            : "Select skills to reinstall (multiple selection)",
        },
      );

      if (!selected || selected.length === 0) {
        return;
      }

      const reinstallableSelected = selected.filter((item) =>
        shouldCheckManagedInstalledSkillAgainstIndex(item.entry),
      );
      const skippedLocalCount = selected.length - reinstallableSelected.length;

      if (reinstallableSelected.length === 0) {
        vscode.window.showInformationMessage(
          isJapanese()
            ? "選択したスキルはローカルスキルのみのため、インデックスからの再インストール対象外です。"
            : "The selected skills are local only, so they cannot be reinstalled from the remote index.",
        );
        return;
      }

      const run = await runBulkReinstall({
        title: isJapanese()
          ? "スキルを再インストール中..."
          : "Reinstalling skills...",
        entries: reinstallableSelected.map((item) => item.entry),
        workspaceUri: wsFolder.uri,
      });

      if (run === "no-targets") {
        vscode.window.showWarningMessage(
          isJapanese()
            ? "更新後も選択したスキルにインデックスから再インストールできるものがありませんでした。"
            : "No selected skills were found in the index after update.",
        );
        return;
      }
      if (!run) {
        return;
      }
      const {
        resolved,
        items: multiItems,
        outcomes: multiOutcomes,
        missingFromIndex: multiMissingFromIndex,
        cancelled: multiReinstallCancelled,
      } = run;

      for (const outcome of multiOutcomes) {
        if (outcome.status !== "failed") {
          markRecentlyInstalled(outcome.item.skill);
        }
      }

      const multiBulkSummary = summarizeBulkInstall(multiOutcomes);
      const failed = multiBulkSummary.failedCount + multiMissingFromIndex;
      const unsafeSkips = multiBulkSummary.unsafeSkips;

      await updateInstructionFilesForRoots(
        resolved.installableEntries.map((entry) => entry.root),
      );

      refreshAllViews();
      const multiSummary = summarizeBatchOutcome(
        multiOutcomes.length + multiMissingFromIndex,
        failed,
      );
      const multiSummarySuffix =
        skippedLocalCount > 0
          ? isJapanese()
            ? `（ローカルスキル ${skippedLocalCount} 個は対象外）`
            : ` (${skippedLocalCount} local skill(s) excluded)`
          : "";
      const multiMissingSuffix =
        resolved.skippedMissingCount > 0
          ? isJapanese()
            ? `（インデックス未検出 ${resolved.skippedMissingCount} 個はスキップ${resolved.disabledMissingCount > 0 ? `、うち ${resolved.disabledMissingCount} 個は今後確認しない設定` : ""}）`
            : ` (${resolved.skippedMissingCount} missing-from-index skill(s) skipped${resolved.disabledMissingCount > 0 ? `, ${resolved.disabledMissingCount} disabled for future checks` : ""})`
          : "";
      const fullMultiSummarySuffix = `${multiSummarySuffix}${multiMissingSuffix}${formatUnsafeSkipSuffix(unsafeSkips)}${formatPartialInstallSuffix(multiBulkSummary.partialCount)}${formatRateLimitStoppedSuffix(multiBulkSummary.rateLimitedNotAttemptedCount, multiBulkSummary.rateLimitReached)}${formatCancelledSuffix(multiOutcomes.length, multiItems.length, multiReinstallCancelled)}`;
      if (multiSummary.isPartialFailure || multiSummary.isTotalFailure) {
        await showBulkInstallSummary(
          isJapanese()
            ? `${multiSummary.succeededCount}/${multiSummary.totalCount} 個のスキルを再インストールしました（${multiSummary.failedCount} 個失敗）${fullMultiSummarySuffix}`
            : `Reinstalled ${multiSummary.succeededCount}/${multiSummary.totalCount} skills (${multiSummary.failedCount} failed)${fullMultiSummarySuffix}`,
          multiOutcomes,
          context,
          wsFolder.uri,
        );
      } else {
        await showBulkInstallSummary(
          isJapanese()
            ? `${multiSummary.totalCount} 個のスキルを再インストールしました${fullMultiSummarySuffix}`
            : `Reinstalled ${multiSummary.totalCount} skills${fullMultiSummarySuffix}`,
          multiOutcomes,
          context,
          wsFolder.uri,
        );
      }
    }),
  );

  // Command: Show installed skills
  const showInstalledCmd = vscode.commands.registerCommand(
    "skillNinja.showInstalled",
    async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const installedEntries = await getManagedInstalledEntries(wsFolder.uri);
      if (installedEntries.length === 0) {
        vscode.window.showInformationMessage(messages.noInstalledSkills());
        return;
      }

      const selected = await vscode.window.showQuickPick(
        installedEntries.map((entry) => ({
          label: entry.meta.name,
          description: entry.root.displayPath,
          detail: entry.meta.relativePath || entry.meta.name,
          entry,
        })),
        {
          placeHolder: messages.installedSkillsPlaceholder(),
          canPickMany: false,
        },
      );

      if (selected) {
        const skillPath = vscode.Uri.joinPath(
          selected.entry.root.rootUri,
          selected.entry.meta.relativePath || selected.entry.meta.name,
          "SKILL.md",
        );

        try {
          await vscode.window.showTextDocument(skillPath);
        } catch (error) {
          console.warn(
            `[Skill Ninja] Failed to open installed skill file: ${skillPath.fsPath}`,
            error,
          );
          vscode.window.showWarningMessage(
            messages.skillNotFound(selected.label),
          );
        }
      }
    },
  );

  /** 失敗の理由を出力へ残し、詳細の確認と再試行を選べる通知にする */
  function showOperationFailure(
    message: string,
    error: unknown,
    retry: () => unknown,
  ): void {
    const reason =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    sourceIndexChannel.appendLine(
      `[${new Date().toISOString()}] ${message}\n${reason}`,
    );
    const details = messages.actionShowDetails();
    const again = messages.actionRetry();
    void Promise.resolve(
      vscode.window.showErrorMessage(message, details, again),
    ).then((choice) => {
      if (choice === details) {
        sourceIndexChannel.show(true);
      } else if (choice === again) {
        return retry();
      }
    });
  }

  /** 中止を選べる進捗通知。中止されたら走査の完了を待たずに undefined を返す */
  function withProgressOrCancel<T>(
    title: string,
    task: (
      progress: vscode.Progress<{ message?: string; increment?: number }>,
      isCancelled: () => boolean,
    ) => Promise<T>,
  ): Thenable<T | undefined> {
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title,
        cancellable: true,
      },
      (progress, token) => {
        const work = task(progress, () => token.isCancellationRequested);
        // 中止後に失敗しても、利用者にはもう知らせない
        work.catch(() => undefined);
        return Promise.race([
          work,
          new Promise<undefined>((resolve) =>
            token.onCancellationRequested(() => resolve(undefined)),
          ),
        ]);
      },
    );
  }

  // Command: Update index
  const updateIndexCmd = vscode.commands.registerCommand(
    "skillNinja.updateIndex",
    async () => {
      skillIndex = await getRemoteSourceIndex();

      const oldCount = skillIndex.skills.length;

      // SSO 拒否後の匿名上限は owner ごとに持ち越し、他の source は更新を続ける
      const ssoLimited = new Map<
        string,
        { name: string; error: GitHubResponseError; sourceIds: string[] }
      >();
      const ownerDeferred: Array<{ sourceId: string; retryAt?: string }> = [];
      const notifyManualSsoLimits = async (): Promise<boolean> => {
        if (ssoLimited.size === 0) {
          return false;
        }
        await changeRateLimitResumeState((current) =>
          addOwnerDeferrals(current, ownerDeferred),
        );
        for (const item of [...ssoLimited.values()].slice(
          0,
          MAX_SSO_OWNER_NOTICES,
        )) {
          const scheduled =
            readRateLimitResumeState()?.retryAt?.[item.sourceIds[0]];
          void notifySsoLimit(item.name, item.error, {
            retryAt:
              rateLimitResumeTimer !== undefined && scheduled
                ? formatRateLimitResetAt(scheduled)
                : undefined,
            retry: async () => {
              const current = await getRemoteSourceIndex();
              skillIndex = await updateStaleSourceIndexes(
                current,
                toStaleSourceInfos(current, item.sourceIds),
              );
              browseProvider.refresh();
            },
          }).catch((noticeError) =>
            console.warn("[Skill Ninja] SSO notice failed:", noticeError),
          );
        }
        return true;
      };

      const runIndexUpdate = async () => {
        let anySourceUpdated = false;
        let failed: { names: string[]; error: unknown } | undefined;
        ssoLimited.clear();
        ownerDeferred.length = 0;
        const completed = await withProgressOrCancel(
          messages.updatingIndex(),
          async (progress, isCancelled) => {
            const currentIndex = await getRemoteSourceIndex();
            const before = new Map(
              currentIndex.sources.map((s) => [s.id, s.lastIndexedAt]),
            );
            const updated = await updateIndexFromSources(
              context,
              currentIndex,
              progress,
              {
                isCancelled,
                onSourceFailures: (names, error) => {
                  failed = { names, error };
                },
                onSourceError: (source, error) => {
                  sourceIndexChannel.appendLine(
                    formatGitHubFailureLogLine(source.id, error),
                  );
                  const limit = getOwnerLimit(error);
                  const owner = getSourceOwner(source.url) ?? limit?.owner;
                  if (limit && owner && !ssoLimited.has(owner)) {
                    ssoLimited.set(owner, {
                      name: getSourceDisplayName(source),
                      error: error as GitHubResponseError,
                      sourceIds: [],
                    });
                  }
                },
                onSourceDeferred: (source, retryAt) => {
                  ownerDeferred.push({ sourceId: source.id, retryAt });
                  ssoLimited
                    .get(getSourceOwner(source.url) ?? "")
                    ?.sourceIds.push(source.id);
                },
              },
            );
            if (isCancelled()) {
              return false;
            }
            skillIndex = updated;
            anySourceUpdated =
              skillIndex.sources.length === 0 ||
              skillIndex.sources.some(
                (s) => s.lastIndexedAt !== before.get(s.id),
              );
            await forgetRecoveredSourceFailures(currentIndex, skillIndex);
            return true;
          },
        );
        browseProvider.refresh();
        if (!completed) {
          return;
        }
        await notifyManualSsoLimits();
        if (failed) {
          showOperationFailure(
            messages.sourceUpdatePartialFailure(
              failed.names.length,
              failed.names.slice(0, 3).join(", ") +
                (failed.names.length > 3 ? ", …" : ""),
            ),
            failed.error,
            () => vscode.commands.executeCommand("skillNinja.updateIndex"),
          );
        }
        // 全 source が見送られた（0 件や別リポジトリ）ときは成功と表示しない
        if (!anySourceUpdated) {
          vscode.window.showWarningMessage(
            messages.updateFailed(messages.indexNothingUpdated()),
          );
          return;
        }
        const updatedIndex = await getRemoteSourceIndex();
        const newCount = updatedIndex.skills.length;
        const diff = newCount - oldCount;
        const diffText = diff > 0 ? `+${diff}` : diff === 0 ? "±0" : `${diff}`;
        vscode.window.showInformationMessage(
          messages.indexUpdated(oldCount, newCount, diffText),
        );
      };

      try {
        await runIndexUpdate();
      } catch (error: unknown) {
        if ((await notifyManualSsoLimits()) && getOwnerLimit(error)) {
          return;
        }
        if (
          await offerGitHubFailureRecovery(
            error,
            messages.updateFailed,
            runIndexUpdate,
          )
        ) {
          return;
        }
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (isGitHubAuthFailure(error)) {
          await showAuthHelpWithRetry(runIndexUpdate);
        } else {
          showOperationFailure(messages.updateFailed(errorMessage), error, () =>
            vscode.commands.executeCommand("skillNinja.updateIndex"),
          );
        }
      }
    },
  );

  // Command: Update single source
  const updateSourceIndexCmd = vscode.commands.registerCommand(
    "skillNinja.updateSourceIndex",
    async (item?: SkillTreeItem) => {
      if (!item || item.contextValue !== "source") {
        vscode.window.showErrorMessage(messages.updateSourceSelectRequired());
        return;
      }

      const sourceId = item.source?.id;
      if (!sourceId) {
        vscode.window.showErrorMessage(messages.sourceIdNotFound());
        return;
      }

      skillIndex = await getRemoteSourceIndex();

      const oldCount = skillIndex.skills.filter(
        (s) => s.source === sourceId,
      ).length;

      // 対象 sourceId を閉じ込めておき、再試行で対象を選び直させない
      const runSourceUpdate = async () => {
        const completed = await withProgressOrCancel(
          messages.updatingSource(item.source?.name || sourceId),
          async (progress, isCancelled) => {
            const currentIndex = await getRemoteSourceIndex();
            const updated = await updateIndexFromSingleSource(
              context,
              currentIndex,
              sourceId,
              progress,
              isCancelled,
            );
            if (isCancelled()) {
              return false;
            }
            skillIndex = updated;
            await forgetRecoveredSourceFailures(currentIndex, skillIndex);
            return true;
          },
        );
        if (!completed) {
          return;
        }
        const updatedIndex = await getRemoteSourceIndex();
        const newCount = updatedIndex.skills.filter(
          (s) => s.source === sourceId,
        ).length;
        const diff = newCount - oldCount;
        const diffText = diff > 0 ? `+${diff}` : diff === 0 ? "±0" : `${diff}`;
        vscode.window.showInformationMessage(
          messages.sourceIndexUpdated(
            item.source?.name || sourceId,
            oldCount,
            newCount,
            diffText,
          ),
        );
        browseProvider.refresh();
      };

      try {
        await runSourceUpdate();
      } catch (error: unknown) {
        const sourceName = item.source?.name || sourceId;
        sourceIndexChannel.appendLine(
          formatGitHubFailureLogLine(sourceId, error),
        );
        if (
          isGitHubResponseError(error) &&
          error.ssoCause?.anonymousLimitReached
        ) {
          void notifySsoLimit(sourceName, error, {
            retry: () =>
              vscode.commands.executeCommand(
                "skillNinja.updateSourceIndex",
                item,
              ),
          }).catch((noticeError) =>
            console.warn("[Skill Ninja] SSO notice failed:", noticeError),
          );
          return;
        }
        if (
          await offerGitHubFailureRecovery(
            error,
            messages.updateFailed,
            runSourceUpdate,
          )
        ) {
          return;
        }
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (isGitHubAuthFailure(error)) {
          await showAuthHelpWithRetry(runSourceUpdate);
        } else {
          showOperationFailure(messages.updateFailed(errorMessage), error, () =>
            vscode.commands.executeCommand("skillNinja.updateSourceIndex", item),
          );
        }
      }
    },
  );

  // Command: Resume a source index update deferred by GitHub rate limiting
  const resumeSourceIndexUpdateCmd = vscode.commands.registerCommand(
    "skillNinja.resumeSourceIndexUpdate",
    async () => {
      const currentIndex = await getRemoteSourceIndex();
      skillIndex = await resumeRateLimitedSourceIndexUpdate(currentIndex, {
        manual: true,
      });
      browseProvider.setIndex(skillIndex);
    },
  );

  // Command: Add source
  const addSourceCmd = vscode.commands.registerCommand(
    "skillNinja.addSource",
    async (urlArg?: string | unknown) => {
      const normalizeRepoUrl = (value: string): string | undefined => {
        const trimmed = value.trim();
        if (!trimmed) return undefined;

        if (trimmed.startsWith("http")) {
          return trimmed.match(/github\.com\/[^/]+\/[^/]+/)
            ? normalizeGitHubRepoUrl(trimmed)
            : undefined;
        }

        return trimmed.match(/^[^/]+\/[^/]+$/)
          ? normalizeGitHubRepoUrl(`https://github.com/${trimmed}`)
          : undefined;
      };

      // 引数で URL が渡された場合はそれを使用、なければ入力を求める
      // TreeViewから呼ばれた場合、urlArgがオブジェクトになる可能性があるため型チェック
      let repoUrl: string | undefined =
        typeof urlArg === "string" ? normalizeRepoUrl(urlArg) : undefined;

      // 渡された URL のバリデーション
      if (typeof urlArg === "string" && !repoUrl) {
        vscode.window.showErrorMessage(messages.invalidRepoUrl());
        return;
      }

      if (!repoUrl) {
        repoUrl = await vscode.window.showInputBox({
          prompt: messages.enterRepoUrl(),
          placeHolder: messages.repoUrlPlaceholder(),
          validateInput: (value) => {
            if (!normalizeRepoUrl(value)) {
              return messages.invalidRepoUrl();
            }
            return null;
          },
        });
        if (repoUrl) {
          repoUrl = normalizeRepoUrl(repoUrl);
        }
      }

      if (!repoUrl) {
        return;
      }

      skillIndex = await getRemoteSourceIndex();

      // 入力済みの repoUrl を閉じ込めておき、再試行で URL を聞き直さない
      const runAddSource = async () => {
        const result = await withProgressOrCancel(
          messages.scanningRepo(),
          async (_progress, isCancelled) => {
            const currentIndex = await getRemoteSourceIndex();
            const added = await addSource(
              context,
              currentIndex,
              repoUrl,
              isCancelled,
            );
            return isCancelled() ? undefined : added;
          },
        );
        if (!result) {
          return;
        }

        skillIndex = result.index;
        vscode.window.showInformationMessage(
          messages.sourceAdded(result.addedSkills),
        );
        // 更新されたインデックスを直接設定
        browseProvider.setIndex(skillIndex);
      };

      try {
        await runAddSource();
      } catch (error: unknown) {
        if (
          await offerGitHubFailureRecovery(
            error,
            messages.addSourceFailed,
            runAddSource,
          )
        ) {
          return;
        }
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (isGitHubAuthFailure(error)) {
          await showAuthHelpWithRetry(runAddSource);
        } else if (errorMessage.includes("No skills found")) {
          vscode.window.showWarningMessage(messages.noSkillsInRepo());
        } else {
          showOperationFailure(
            messages.addSourceFailed(errorMessage),
            error,
            () =>
              vscode.commands.executeCommand("skillNinja.addSource", repoUrl),
          );
        }
      }
    },
  );

  // Command: Web search (improved with continuous search and preview)
  const webSearchCmd = vscode.commands.registerCommand(
    "skillNinja.webSearch",
    async (initialQuery?: unknown) => {
      const token = await getGitHubToken();
      // 検索 0 件の画面や再試行からは、同じ語で検索を始める
      let presetQuery =
        typeof initialQuery === "string" ? initialQuery.trim() : "";

      // 連続検索のためのループ
      let continueSearch = true;
      while (continueSearch) {
        const query =
          presetQuery ||
          (await vscode.window.showInputBox({
            prompt: messages.webSearchPrompt(),
            placeHolder: messages.webSearchPlaceholder(),
          }));
        presetQuery = "";

        if (!query) {
          return;
        }

        try {
          const results = await withProgressOrCancel(
            messages.searchingGitHub(),
            () => searchGitHub(query, token),
          );

          if (!results) {
            return;
          }

          if (results.length === 0) {
            const retry = await vscode.window.showInformationMessage(
              messages.noSearchResults(query),
              messages.actionNewSearch(),
              messages.actionCancel(),
            );
            if (retry !== messages.actionNewSearch()) {
              continueSearch = false;
            }
            continue;
          }

          interface WebSearchQuickPickItem extends vscode.QuickPickItem {
            result: (typeof results)[0];
            action?: string;
            buttons?: vscode.QuickInputButton[];
          }

          // アイテムボタンの定義
          const openGitHubButton: vscode.QuickInputButton = {
            iconPath: new vscode.ThemeIcon("link-external"),
            tooltip: messages.actionOpenGitHub(),
          };
          const copyUrlButton: vscode.QuickInputButton = {
            iconPath: new vscode.ThemeIcon("copy"),
            tooltip: isJapanese() ? "URLをコピー" : "Copy URL",
          };

          // スター数でソート（人気順）
          const sortedResults = [...results].sort((a, b) => {
            const starsA = a.stars ?? 0;
            const starsB = b.stars ?? 0;
            return starsB - starsA;
          });

          // 結果選択ループ
          let selectMore = true;
          while (selectMore) {
            const items: WebSearchQuickPickItem[] = [
              // 検索結果（スター数・組織情報でハイライト）
              ...sortedResults.map((r) => {
                // ラベルにバッジを追加
                let label = `$(package) ${r.name}`;
                const badges: string[] = [];

                if (r.stars && r.stars >= 100) {
                  badges.push(`$(star-full) ${r.stars}`);
                }
                if (r.isOrg) {
                  badges.push("$(organization)");
                }

                if (badges.length > 0) {
                  label = `${badges.join(" ")} ${label}`;
                }

                return {
                  label,
                  description: r.repo,
                  detail:
                    r.description + (r.stars ? ` (${r.stars} stars)` : ""),
                  result: r,
                  buttons: [openGitHubButton, copyUrlButton],
                };
              }),
              // Enter で再検索にならないよう、新しい検索は末尾に置く
              {
                label: `$(search) ${messages.actionNewSearch()}`,
                description: "",
                detail: "",
                result: sortedResults[0],
                action: "new-search",
                alwaysShow: true,
              },
            ];

            // createQuickPick API でボタン対応
            const quickPick =
              vscode.window.createQuickPick<WebSearchQuickPickItem>();
            quickPick.items = items;
            quickPick.placeholder = messages.searchResultsCount(results.length);
            quickPick.matchOnDescription = true;
            quickPick.matchOnDetail = true;

            const selected = await new Promise<
              WebSearchQuickPickItem | undefined
            >((resolve) => {
              quickPick.onDidAccept(() => {
                resolve(quickPick.selectedItems[0]);
                quickPick.hide();
              });
              quickPick.onDidHide(() => {
                resolve(undefined);
                quickPick.dispose();
              });
              quickPick.onDidTriggerItemButton(async (e) => {
                const item = e.item;
                const url = getSearchResultGitHubUrl(item.result);

                if (e.button === openGitHubButton) {
                  // GitHub を開く（QuickPick は閉じない）
                  await vscode.env.openExternal(vscode.Uri.parse(url));
                } else if (e.button === copyUrlButton) {
                  // URL をクリップボードにコピー
                  await vscode.env.clipboard.writeText(url);
                  vscode.window.showInformationMessage(
                    isJapanese()
                      ? `URLをコピーしました: ${item.result.name}`
                      : `URL copied: ${item.result.name}`,
                  );
                }
              });
              quickPick.show();
            });

            if (!selected) {
              selectMore = false;
              continueSearch = false;
              break;
            }

            if (selected.action === "new-search") {
              selectMore = false;
              break;
            }

            // アクション選択
            const action = await vscode.window.showQuickPick(
              [
                {
                  label: `$(eye) ${messages.actionPreview()}`,
                  value: "preview",
                },
                {
                  label: `$(add) ${messages.actionAddSourceRepo()}`,
                  value: "add-source",
                },
                {
                  label: `$(link-external) ${messages.actionOpenGitHub()}`,
                  value: "open",
                },
                {
                  label: `$(copy) ${isJapanese() ? "URLをコピー" : "Copy URL"}`,
                  value: "copy-url",
                },
                {
                  label: `$(arrow-left) ${messages.actionBack()}`,
                  value: "back",
                },
              ],
              {
                placeHolder: `${selected.result.name} (${selected.result.repo})`,
              },
            );

            if (!action || action.value === "back") {
              // 結果一覧に戻る
              continue;
            }

            if (action.value === "preview") {
              // プレビュー表示
              // パスが .md で終わる場合はそのまま使用
              const pathEndsWithMd = selected.result.path.endsWith(".md");
              const urlPath = pathEndsWithMd
                ? selected.result.path
                : `${selected.result.path}/SKILL.md`;
              const branch = selected.result.defaultBranch || "main";
              const skill: Skill = {
                name: selected.result.name,
                description: selected.result.description || "",
                source: selected.result.repo,
                url: `${selected.result.repoUrl}/blob/${branch}/${encodeRepoPath(urlPath)}`,
                rawUrl: `https://raw.githubusercontent.com/${selected.result.repo}/${encodeGitRef(branch)}/${encodeRepoPath(urlPath)}`,
                path: selected.result.path,
                categories: [],
                stars: selected.result.stars,
                owner: selected.result.repo.split("/")[0],
                isOrg: selected.result.isOrg,
              };
              await showSkillPreview(skill, context);
              // 結果一覧に戻る
              continue;
            } else if (action.value === "add-source") {
              await vscode.commands.executeCommand(
                "skillNinja.addSource",
                selected.result.repoUrl,
              );
              selectMore = false;
              continueSearch = false;
            } else if (action.value === "open") {
              const url = getSearchResultGitHubUrl(selected.result);
              await vscode.env.openExternal(vscode.Uri.parse(url));
              // 結果一覧に戻る
              continue;
            } else if (action.value === "copy-url") {
              const url = getSearchResultGitHubUrl(selected.result);
              await vscode.env.clipboard.writeText(url);
              vscode.window.showInformationMessage(
                isJapanese()
                  ? `URLをコピーしました: ${selected.result.name}`
                  : `URL copied: ${selected.result.name}`,
              );
              // 結果一覧に戻る
              continue;
            }
          }
        } catch (error: unknown) {
          const errorMessage =
            error instanceof Error ? error.message : String(error);
          if (isGitHubAuthFailure(error)) {
            await showAuthHelp();
          } else {
            showOperationFailure(
              messages.searchFailed(errorMessage),
              error,
              () =>
                vscode.commands.executeCommand("skillNinja.webSearch", query),
            );
          }
          continueSearch = false;
        }
      }
    },
  );

  // Command: Remove source
  const removeSourceCmd = vscode.commands.registerCommand(
    "skillNinja.removeSource",
    async (item?: SkillTreeItem) => {
      const currentIndex = await getRemoteSourceIndex();
      skillIndex = currentIndex;

      let sourceId: string | undefined;
      let sourceName: string | undefined;

      if (item && item.source) {
        sourceId = item.source.id;
        sourceName = item.source.name;
      } else {
        interface SourceQuickPickItem extends vscode.QuickPickItem {
          sourceId: string;
        }

        const sources: SourceQuickPickItem[] = currentIndex.sources.map(
          (s: Source) => ({
            label: s.name,
            description: s.url,
            detail: `${
              currentIndex.skills.filter((sk: Skill) => sk.source === s.id)
                .length
            } skills`,
            sourceId: s.id,
          }),
        );

        const selected = await vscode.window.showQuickPick(sources, {
          placeHolder: messages.selectSourceToRemove(),
        });

        if (!selected) {
          return;
        }

        sourceId = selected.sourceId;
        sourceName = selected.label;
      }

      const confirm = await vscode.window.showWarningMessage(
        messages.confirmRemoveSource(sourceName!),
        { modal: true },
        messages.actionRemove(),
      );

      if (confirm !== messages.actionRemove()) {
        return;
      }

      try {
        const result = await removeSource(context, skillIndex, sourceId!);
        skillIndex = result.index;
        vscode.window.showInformationMessage(
          messages.sourceRemoved(result.removedSkills),
        );
        browseProvider.refresh();
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        vscode.window.showErrorMessage(
          messages.removeSourceFailed(errorMessage),
        );
      }
    },
  );

  // Command: Preview skill
  const previewCmd = vscode.commands.registerCommand(
    "skillNinja.preview",
    async (skillOrItem?: Skill | SkillTreeItem) => {
      let skill: Skill | undefined;

      if (skillOrItem && "skill" in skillOrItem) {
        skill = skillOrItem.skill;
      } else if (skillOrItem && "name" in skillOrItem) {
        skill = skillOrItem as Skill;
      } else {
        // QuickPick で選択
        if (!skillIndex) {
          skillIndex = await loadSkillIndex(context);
        }

        const result = searchSkills(skillIndex, "");
        const selected = await vscode.window.showQuickPick(result.items, {
          placeHolder: result.truncated
            ? `${messages.searchPlaceholder()} ${messages.browseResultsLimited(MAX_SEARCH_RESULTS)}`
            : messages.searchPlaceholder(),
          matchOnDescription: true,
          matchOnDetail: true,
        });

        skill = selected?.skill;
      }

      if (skill) {
        await showSkillPreview(skill, context);
      }
    },
  );

  // Command: Toggle favorite
  const toggleFavoriteCmd = vscode.commands.registerCommand(
    "skillNinja.toggleFavorite",
    async (skillOrItem?: Skill | SkillTreeItem) => {
      let skill: Skill | undefined;

      if (skillOrItem && "skill" in skillOrItem) {
        skill = skillOrItem.skill;
      } else if (skillOrItem && "name" in skillOrItem) {
        skill = skillOrItem as Skill;
      }

      if (!skill) {
        vscode.window.showWarningMessage(messages.commandNeedsSkillSelection());
        return;
      }

      const skillId = getSkillId(skill);
      const favorites = context.globalState.get<string[]>("favorites", []);
      const isFavorite = favorites.includes(skillId);

      if (isFavorite) {
        // 削除
        const newFavorites = favorites.filter((f) => f !== skillId);
        await context.globalState.update("favorites", newFavorites);
        vscode.window.showInformationMessage(messages.removeFromFavorites());
      } else {
        // 追加
        favorites.push(skillId);
        await context.globalState.update("favorites", favorites);
        vscode.window.showInformationMessage(messages.addToFavorites());
      }

      browseProvider.refresh();
    },
  );

  // Command: Show favorites
  const showFavoritesCmd = vscode.commands.registerCommand(
    "skillNinja.showFavorites",
    async () => {
      if (!skillIndex) {
        skillIndex = await loadSkillIndex(context);
      }

      const favorites = context.globalState.get<string[]>("favorites", []);

      if (favorites.length === 0) {
        vscode.window.showInformationMessage(messages.noFavorites());
        return;
      }

      const favoriteSkills = skillIndex.skills.filter((s) =>
        favorites.includes(getSkillId(s)),
      );

      if (favoriteSkills.length === 0) {
        vscode.window.showInformationMessage(messages.noFavorites());
        return;
      }

      interface FavoriteQuickPickItem extends vscode.QuickPickItem {
        skill: Skill;
      }

      const items: FavoriteQuickPickItem[] = favoriteSkills.map((s) => ({
        label: `$(star-full) ${s.name}`,
        description: s.source,
        detail: s.description,
        skill: s,
      }));

      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: messages.favorites(),
        matchOnDescription: true,
        matchOnDetail: true,
      });

      if (selected) {
        const action = await vscode.window.showQuickPick(
          [
            { label: `$(eye) ${messages.actionPreview()}`, value: "preview" },
            { label: `$(add) ${messages.actionInstall()}`, value: "install" },
            {
              label: `$(star) ${messages.removeFromFavorites()}`,
              value: "unfavorite",
            },
          ],
          { placeHolder: selected.skill.name },
        );

        if (action?.value === "preview") {
          await showSkillPreview(selected.skill, context);
        } else if (action?.value === "install") {
          await vscode.commands.executeCommand(
            "skillNinja.install",
            selected.skill,
          );
        } else if (action?.value === "unfavorite") {
          await vscode.commands.executeCommand(
            "skillNinja.toggleFavorite",
            selected.skill,
          );
        }
      }
    },
  );

  // Command: Open on GitHub
  const openOnGitHubCmd = vscode.commands.registerCommand(
    "skillNinja.openOnGitHub",
    async (skillOrItem?: SkillTreeItem | Skill) => {
      let url: string | undefined;
      const currentSources = skillIndex?.sources || [];

      if (skillOrItem instanceof SkillTreeItem) {
        if (skillOrItem.skill) {
          url = await resolveSkillGitHubUrl(skillOrItem.skill, currentSources);
        } else if (skillOrItem.source) {
          url = skillOrItem.source.url;
        }
      } else if (skillOrItem && "name" in skillOrItem) {
        const skill = skillOrItem as Skill;
        url = await resolveSkillGitHubUrl(skill, currentSources);
      }

      if (url) {
        await vscode.env.openExternal(vscode.Uri.parse(url));
      }
    },
  );

  // Command: Register local skill in AGENTS.md
  const registerLocalSkillCmd = vscode.commands.registerCommand(
    "skillNinja.registerLocalSkill",
    async (item?: SkillTreeItem) => {
      if (!workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      if (!item?.skill || !("isLocal" in item.skill)) {
        vscode.window.showWarningMessage(
          messages.localSkillActionUnavailable(),
        );
        return;
      }

      const localSkill = item.skill as LocalSkill;

      if (localSkill.embeddedParentPath) {
        vscode.window.showInformationMessage(
          messages.embeddedSkillNotRegistrable(localSkill.name),
        );
        return;
      }

      if (localSkill.root?.isAutoDetected) {
        vscode.window.showInformationMessage(
          messages.autoDetectedRootNotManaged(),
        );
        return;
      }

      if (localSkill.isRegistered) {
        vscode.window.showInformationMessage(
          messages.localSkillAlreadyRegistered(localSkill.name),
        );
        return;
      }

      const success = await registerLocalSkill(
        localSkill,
        workspaceFolder.uri,
        context,
      );
      if (success) {
        vscode.window.showInformationMessage(
          messages.localSkillRegistered(localSkill.name),
        );
        refreshInstalledViews();
      } else {
        vscode.window.showWarningMessage(
          messages.localSkillRegistrationFailed(localSkill.name),
        );
      }
    },
  );

  // Command: Unregister local skill from AGENTS.md
  const unregisterLocalSkillCmd = vscode.commands.registerCommand(
    "skillNinja.unregisterLocalSkill",
    async (item?: SkillTreeItem) => {
      if (!workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      if (!item?.skill || !("isLocal" in item.skill)) {
        vscode.window.showWarningMessage(
          messages.localSkillActionUnavailable(),
        );
        return;
      }

      const localSkill = item.skill as LocalSkill;

      if (localSkill.embeddedParentPath) {
        vscode.window.showInformationMessage(
          messages.embeddedSkillNotRegistrable(localSkill.name),
        );
        return;
      }

      if (localSkill.root?.isAutoDetected) {
        vscode.window.showInformationMessage(
          messages.autoDetectedRootNotManaged(),
        );
        return;
      }

      const success = await unregisterLocalSkill(
        localSkill,
        workspaceFolder.uri,
        context,
      );
      if (success) {
        vscode.window.showInformationMessage(
          messages.localSkillUnregistered(localSkill.name),
        );
        refreshInstalledViews();
      } else {
        vscode.window.showWarningMessage(
          messages.localSkillRegistrationFailed(localSkill.name),
        );
      }
    },
  );

  // Command: Create new skill
  const createSkillCmd = vscode.commands.registerCommand(
    "skillNinja.createSkill",
    async () => {
      if (!workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const skillName = await vscode.window.showInputBox({
        prompt: messages.createSkillPrompt(),
        placeHolder: messages.createSkillPlaceholder(),
        validateInput: (value) => {
          if (!value || value.trim().length === 0) {
            return "Skill name is required";
          }
          if (!/^[a-zA-Z0-9_-]+$/.test(value)) {
            return "Skill name can only contain letters, numbers, hyphens and underscores";
          }
          return null;
        },
      });

      if (!skillName) {
        return;
      }

      const targetRoot = await resolveInstallTargetRoot(workspaceFolder.uri);
      if (!targetRoot) {
        return;
      }

      const skillDirUri = vscode.Uri.joinPath(targetRoot.rootUri, skillName);
      const skillPath = vscode.Uri.joinPath(skillDirUri, "SKILL.md");

      const skillContent = `---
name: ${skillName}
description: Describe what this skill does. Use when [describe the conditions when agents should use this skill].
license: YOUR-LICENSE
metadata:
  author: your-name
  version: "1.0"
---

# ${skillName}

## When to use this skill

Use this skill when:
- The user needs to...
- Working with...
- The task involves...

## Instructions

1. Step one
2. Step two
3. Step three

## Examples

\`\`\`
Add examples here
\`\`\`
`;

      await vscode.workspace.fs.createDirectory(skillDirUri);
      await vscode.workspace.fs.writeFile(
        skillPath,
        Buffer.from(skillContent, "utf8"),
      );

      await updateInstructionFilesForRoots([targetRoot]);

      vscode.window.showInformationMessage(messages.skillCreated(skillName));
      refreshInstalledViews();

      // Open the new file
      const doc = await vscode.workspace.openTextDocument(skillPath);
      await vscode.window.showTextDocument(doc);
    },
  );

  // Command: Update instruction file manually
  const updateInstructionCmd = vscode.commands.registerCommand(
    "skillNinja.updateInstruction",
    async (item?: SkillTreeItem) => {
      if (!item && !workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      outputWriteFeedback.reset();
      try {
        const targetRoot = item
          ? resolveCurrentSkillRoot(item, await getCurrentUpdateRoots())
          : undefined;
        if (
          item &&
          (!targetRoot || targetRoot.isReadOnly || !targetRoot.isManaged)
        ) {
          vscode.window.showWarningMessage(
            isJapanese()
              ? "書き込み可能なスキルルートを特定できません。ルートを選び直してください。"
              : "Could not resolve a writable skill root. Select the root again.",
          );
          return;
        }
        if (targetRoot?.isAutoDetected) {
          vscode.window.showInformationMessage(
            messages.autoDetectedRootNotManaged(),
          );
          return;
        }
        const results = targetRoot
          ? [await updateInstructionFileForRoot(targetRoot, context)]
          : await updateAllInstructionFiles(workspaceFolder!.uri, context);
        const summary = summarizeOutputWrites(results);
        if (summary.blocked > 0) {
          return summary;
        }
        const message =
          summary.updated || summary.unchanged
            ? isJapanese()
              ? `スキル出力: 更新 ${summary.updated} 件、変更なし ${summary.unchanged} 件、委譲 ${summary.deferred} 件`
              : `Skill output: updated ${summary.updated}, unchanged ${summary.unchanged}, delegated ${summary.deferred}`
            : summary.deferred
              ? isJapanese()
                ? "スキル出力は別の拡張が管理しています。"
                : "Skill output is managed by another extension."
              : isJapanese()
                ? "有効なスキル出力先がありません。出力ターゲットの設定を確認してください。"
                : "No enabled skill output target. Check Output Targets settings.";
        vscode.window.showInformationMessage(message);
        return summary;
      } catch {
        outputWriteFeedback.record("manual-output", "failed");
        return summarizeOutputWrites(["failed"]);
      }
    },
  );

  // Command: Open the primary managed output (instruction file or ref catalog)
  const openInstructionFileCmd = vscode.commands.registerCommand(
    "skillNinja.openInstructionFile",
    async () => {
      if (!workspaceFolder) {
        vscode.window.showErrorMessage(messages.noWorkspace());
        return;
      }

      const targetRoot = await pickManagedRoot(
        workspaceFolder.uri,
        isJapanese()
          ? "開くスキル出力のルートを選択"
          : "Select the skill output root to open",
      );

      if (!targetRoot?.instructionUri || !targetRoot.instructionPath) {
        return;
      }

      await openManagedOutputForRoot(targetRoot);
    },
  );

  const openWorkspaceOutputCmd = vscode.commands.registerCommand(
    "skillNinja.openWorkspaceOutput",
    async () => {
      const selectedRoot = getSkillRootFromItem(installedTreeView.selection[0]);
      await openManagedOutputForPreferredScope("workspace", selectedRoot);
    },
  );

  const openUserGlobalOutputCmd = vscode.commands.registerCommand(
    "skillNinja.openUserGlobalOutput",
    async () => {
      const selectedRoot = getSkillRootFromItem(
        userGlobalTreeView.selection[0],
      );
      await openManagedOutputForPreferredScope("userGlobal", selectedRoot);
    },
  );

  // Command: Open settings
  const openSettingsCmd = vscode.commands.registerCommand(
    "skillNinja.openSettings",
    async () => {
      await vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "@ext:yamapan.agent-skill-ninja",
      );
    },
  );

  // Command: Configure output targets
  const configureOutputTargetsCmd = vscode.commands.registerCommand(
    "skillNinja.configureOutputTargets",
    async () => {
      await showOutputTargetsPicker();
    },
  );

  interface OutputTargetRow {
    targetId: string;
    label: string;
    rootPath: string;
    displayPath: string;
    instructionPath: string;
    enabled: boolean;
    explicitFormat?: string;
    effectiveFormat: string;
    sharedCount: number;
  }

  async function collectOutputTargetRows(): Promise<OutputTargetRow[]> {
    const folders = vscode.workspace.workspaceFolders || [];
    const workspaceFolderUris = folders.map((folder) => folder.uri);
    const config = vscode.workspace.getConfiguration("skillNinja");
    const mode = getOutputTargetsMode(config);
    const configuredTargets =
      mode === "array" ? parseOutputTargets(config.get("outputTargets")) : [];
    const defaults = await getOutputDefaults(config);

    const rootsByTarget = new Map<string, SkillRoot>();
    const collectRoots = async (workspaceUri?: vscode.Uri): Promise<void> => {
      for (const root of await getManagedRoots(workspaceUri)) {
        if (root.scope !== "workspace" && root.scope !== "userGlobal") {
          continue;
        }
        if (!root.instructionPath) {
          continue;
        }
        const targetId = deriveTargetId(root);
        if (!rootsByTarget.has(targetId)) {
          rootsByTarget.set(targetId, root);
        }
      }
    };

    if (folders.length === 0) {
      await collectRoots(undefined);
    } else {
      for (const folder of folders) {
        await collectRoots(folder.uri);
      }
    }

    const instructionCounts = new Map<string, number>();
    for (const root of rootsByTarget.values()) {
      const key = normalizeInstructionPathForSet(root.instructionPath!);
      instructionCounts.set(key, (instructionCounts.get(key) || 0) + 1);
    }

    return [...rootsByTarget.entries()].map(([targetId, root]) => {
      const configured = configuredTargets.find(
        (entry) => entry.id === targetId,
      );
      const instructionPath = configured?.instructionFile
        ? resolveConfiguredPathToUri(
            configured.instructionFile,
            root.scope === "workspace" ? workspaceFolderUris[0] : undefined,
          )?.fsPath || root.instructionPath!
        : root.instructionPath!;

      return {
        targetId,
        label: root.scope === "workspace" ? "Workspace" : root.label,
        rootPath: root.rootPath,
        displayPath: root.displayPath,
        instructionPath,
        enabled:
          mode === "array"
            ? !!configured && configured.enabled !== false
            : true,
        explicitFormat: configured?.format,
        effectiveFormat: configured?.format || defaults.format,
        sharedCount:
          instructionCounts.get(
            normalizeInstructionPathForSet(instructionPath),
          ) || 1,
      };
    });
  }

  function describeOutputTargetRow(row: OutputTargetRow): string {
    const parts = [
      row.explicitFormat
        ? row.effectiveFormat
        : `${row.effectiveFormat} (default)`,
    ];
    if (isAutoLoadedInstructionPath(row.instructionPath)) {
      parts.push(`⚡ ${messages.outputTargetsAutoLoaded()}`);
    }
    if (row.sharedCount > 1) {
      parts.push(messages.outputTargetsShared(String(row.sharedCount)));
    }
    return parts.join(" · ");
  }

  async function showOutputTargetsPicker(): Promise<void> {
    const rows = await collectOutputTargetRows();
    if (rows.length === 0) {
      vscode.window.showInformationMessage(messages.outputTargetsNone());
      return;
    }

    type Item = vscode.QuickPickItem & { row: OutputTargetRow };
    const toItem = (row: OutputTargetRow): Item => ({
      label: `${row.label} (${row.targetId})`,
      description: pathToDisplayPath(row.instructionPath),
      detail: describeOutputTargetRow(row),
      picked: row.enabled,
      row,
    });

    const selection = await vscode.window.showQuickPick(rows.map(toItem), {
      canPickMany: true,
      placeHolder: messages.outputTargetsPickPlaceholder(),
    });
    if (!selection) {
      return;
    }

    const selectedIds = new Set(selection.map((item) => item.row.targetId));
    const disabledCount = rows.filter(
      (row) => row.enabled && !selectedIds.has(row.targetId),
    ).length;
    if (disabledCount > 0) {
      const confirm = await vscode.window.showWarningMessage(
        messages.outputTargetsDisabledWarning(String(disabledCount)),
        { modal: true },
        messages.outputTargetsDisableConfirm(),
      );
      if (confirm !== messages.outputTargetsDisableConfirm()) {
        return;
      }
    }

    const chosen = selection.map((item) => item.row);
    await promptOutputTargetFormats(chosen);
    await saveOutputTargets(rows, selectedIds, chosen);

    await scheduleOutputReconcile();
    refreshAllViews();
    vscode.window.showInformationMessage(
      messages.outputTargetsApplied(String(chosen.length)),
    );
  }

  async function promptOutputTargetFormats(
    rows: OutputTargetRow[],
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }

    const defaults = await getOutputDefaults();
    for (;;) {
      type Item = vscode.QuickPickItem & { row: OutputTargetRow };
      const picked = await vscode.window.showQuickPick<Item>(
        rows.map((row) => ({
          label: `${row.label} (${row.targetId})`,
          description: row.explicitFormat
            ? row.explicitFormat
            : `${row.effectiveFormat} (default)`,
          row,
        })),
        { placeHolder: messages.outputTargetsFormatPlaceholder() },
      );
      if (!picked) {
        return;
      }

      const formatChoice = await vscode.window.showQuickPick(
        [
          {
            label: messages.outputTargetsUseDefault(defaults.format),
            value: undefined as string | undefined,
          },
          { label: "ref", value: "ref" },
          { label: "full", value: "full" },
          { label: "compact", value: "compact" },
          { label: "legacy", value: "legacy" },
        ],
        {
          placeHolder: messages.outputTargetsFormatFor(picked.row.label),
        },
      );
      if (!formatChoice) {
        continue;
      }

      picked.row.explicitFormat = formatChoice.value;
      picked.row.effectiveFormat = formatChoice.value || defaults.format;
    }
  }

  async function saveOutputTargets(
    allRows: OutputTargetRow[],
    selectedIds: Set<string>,
    chosen: OutputTargetRow[],
  ): Promise<void> {
    const config = vscode.workspace.getConfiguration("skillNinja");
    const existing = parseOutputTargets(config.get("outputTargets"));
    const byId = new Map(
      existing.flatMap((entry) => (entry.id ? [[entry.id, entry]] : [])),
    );
    const displayedIds = new Set(allRows.map((row) => row.targetId));

    const next = chosen.map((row) => {
      const previous = byId.get(row.targetId) || {};
      const entry: OutputTargetConfig = {
        ...previous,
        id: row.targetId,
        enabled: true,
      };
      // 標準 ID 以外は root を残さないと復元できない
      if (row.targetId.startsWith("custom:")) {
        entry.root = row.rootPath;
      }
      if (row.explicitFormat) {
        entry.format = row.explicitFormat;
      } else {
        delete entry.format;
      }
      return entry;
    });

    // 選択から外れたターゲットは enabled:false で必ず残す。
    // 記録しないと「外した」と「まだ見ていない」が区別できなくなる。
    for (const row of allRows) {
      if (selectedIds.has(row.targetId)) {
        continue;
      }
      const previous = byId.get(row.targetId) || {};
      const entry: OutputTargetConfig = {
        ...previous,
        id: row.targetId,
        enabled: false,
      };
      if (row.targetId.startsWith("custom:")) {
        entry.root = row.rootPath;
      }
      next.push(entry);
    }

    // picker に出てこなかった既存 entry（今は検出できない custom 出力先など）は触らない
    for (const entry of existing) {
      if (!entry.id || displayedIds.has(entry.id)) {
        continue;
      }
      next.push(entry);
    }

    await config.update(
      "outputTargets",
      next,
      vscode.ConfigurationTarget.Global,
    );
  }

  const showBuiltInSkillsCmd = vscode.commands.registerCommand(
    "skillNinja.showBuiltInSkills",
    async () => {
      const skillNinjaConfig = vscode.workspace.getConfiguration("skillNinja");
      const alreadyEnabled = skillNinjaConfig.get<boolean>("showBuiltInSkills");

      if (!alreadyEnabled) {
        await skillNinjaConfig.update(
          "showBuiltInSkills",
          true,
          vscode.ConfigurationTarget.Global,
        );
      }

      refreshInstalledViews();

      vscode.window.showInformationMessage(
        isJapanese()
          ? "Built-in Skills を表示しました"
          : "Built-in skills are now visible",
      );
    },
  );

  // Command: Reset settings
  const resetSettingsCmd = vscode.commands.registerCommand(
    "skillNinja.resetSettings",
    async () => {
      const options = [
        { label: messages.resetCache(), value: "cache" },
        { label: messages.resetAllSettings(), value: "settings" },
        { label: messages.resetAllIncludingToken(), value: "all" },
      ];

      const selected = await vscode.window.showQuickPick(options, {
        placeHolder: messages.resetSettingsPrompt(),
        title: messages.resetSettingsTitle(),
      });

      if (!selected) {
        return;
      }

      const config = vscode.workspace.getConfiguration("skillNinja");

      // キャッシュをクリア（GlobalStorage内のファイル削除）
      if (
        selected.value === "cache" ||
        selected.value === "settings" ||
        selected.value === "all"
      ) {
        const globalStoragePath = context.globalStorageUri.fsPath;
        try {
          const storage = vscode.Uri.file(globalStoragePath);
          // 中断した更新の記録は残す。消すと共有の目印だけが残り、書けなくなる
          for (const [name] of await vscode.workspace.fs.readDirectory(
            storage,
          )) {
            if (name !== SKILL_RECOVERY_RECORD_DIRECTORY) {
              await vscode.workspace.fs.delete(
                vscode.Uri.joinPath(storage, name),
                { recursive: true },
              );
            }
          }
        } catch {
          // フォルダが存在しない場合は無視
        }
      }

      // 設定をリセット（トークン以外）
      if (selected.value === "settings" || selected.value === "all") {
        await config.update(
          "language",
          undefined,
          vscode.ConfigurationTarget.Global,
        );
      }

      // トークンもリセット（環境変数と gh CLI の credential は変更しない）
      let plaintextTokensLeft = 0;
      if (selected.value === "all") {
        await deleteStoredGitHubToken();
        plaintextTokensLeft = (await removeLegacyConfiguredGitHubTokens())
          .remaining;
        await resetLegacyPlaintextPrompt();
        resetGitHubSsoCache();
        resetGitHubSsoCauses();
        await context.workspaceState.update(
          MISSING_INDEX_WARNING_DISMISSED_KEY,
          undefined,
        );
      }

      // 平文の PAT が残っているのに reset 完了とは言わない
      const restart =
        plaintextTokensLeft > 0
          ? await vscode.window.showWarningMessage(
              messages.githubTokenLegacyPlaintextRemoveFailed(),
              "Reload Window",
            )
          : await vscode.window.showInformationMessage(
              messages.resetComplete(),
              "Reload Window",
            );
      if (restart === "Reload Window") {
        await vscode.commands.executeCommand("workbench.action.reloadWindow");
      }
    },
  );

  const clearGitHubTokenCmd = vscode.commands.registerCommand(
    "skillNinja.clearGitHubToken",
    async () => {
      await clearStoredGitHubTokenWithFeedback();
      resetGitHubSsoCache();
      resetGitHubSsoCauses();
    },
  );

  // Command: Copy URL (for Browse view)
  const copyUrlCmd = vscode.commands.registerCommand(
    "skillNinja.copyUrl",
    async (item: SkillTreeItem) => {
      // メニューは source 行にも出るので、skill 専用にすると無言で何も起きない
      if (!item?.skill && !item?.source) {
        vscode.window.showWarningMessage(messages.commandNeedsSkillSelection());
        return;
      }

      const url = item.skill
        ? await resolveSkillGitHubUrl(
            item.skill,
            (await loadSkillIndex(context)).sources,
          )
        : item.source?.url;

      if (!url) {
        vscode.window.showWarningMessage(messages.copyUrlUnavailable());
        return;
      }

      await vscode.env.clipboard.writeText(url);
      vscode.window.showInformationMessage(
        messages.copiedToClipboardWithValue(url),
      );
    },
  );

  /** `/name` で呼べるスキルだけに action を実行する。呼べない場合は理由をユーザーに出す。 */
  async function withSlashCommand(
    item: SkillTreeItem,
    action: (command: string) => Promise<void>,
  ): Promise<void> {
    const skill = item?.skill as (Skill & Partial<LocalSkill>) | undefined;
    if (!skill?.name) {
      vscode.window.showWarningMessage(messages.commandNeedsSkillSelection());
      return;
    }
    if (normalizeSkillInvocation(skill.invocation) === "modelOnly") {
      vscode.window.showWarningMessage(
        messages.slashCommandModelOnly(skill.name),
      );
      return;
    }
    await action(`/${skill.name}`);
  }

  // Command: Copy slash command (/skill-name)
  const copySlashCommandCmd = vscode.commands.registerCommand(
    "skillNinja.copySlashCommand",
    async (item: SkillTreeItem) =>
      withSlashCommand(item, async (command) => {
        await vscode.env.clipboard.writeText(command);
        vscode.window.showInformationMessage(
          messages.copiedToClipboardWithValue(command),
        );
      }),
  );

  // Command: Insert slash command into the chat input
  const insertSlashCommandInChatCmd = vscode.commands.registerCommand(
    "skillNinja.insertSlashCommandInChat",
    async (item: SkillTreeItem) =>
      withSlashCommand(item, async (command) => {
        try {
          await vscode.commands.executeCommand("workbench.action.chat.open", {
            query: `${command} `,
            isPartialQuery: true,
          });
        } catch (error) {
          console.warn("[Skill Ninja] Failed to open chat with a query", error);
          await vscode.env.clipboard.writeText(command);
          vscode.window.showInformationMessage(
            messages.copiedToClipboardWithValue(command),
          );
        }
      }),
  );

  // Command: Change the invocation mode (auto / manual only / model only)
  const setSkillInvocationCmd = vscode.commands.registerCommand(
    "skillNinja.setSkillInvocation",
    async (item: SkillTreeItem) => {
      const skill = item?.skill as (Skill & Partial<LocalSkill>) | undefined;
      if (!skill?.name || !skill.fullPath) {
        vscode.window.showWarningMessage(messages.commandNeedsSkillSelection());
        return;
      }
      if (skill.isReadOnly) {
        vscode.window.showWarningMessage(messages.invocationReadOnly());
        return;
      }

      const current = normalizeSkillInvocation(skill.invocation);
      const modes: Array<{ mode: SkillInvocation; detail: string }> = [
        { mode: "auto", detail: messages.invocationAutoDetail() },
        { mode: "explicitOnly", detail: messages.invocationExplicitDetail() },
        { mode: "modelOnly", detail: messages.invocationModelDetail() },
      ];
      const picked = await vscode.window.showQuickPick(
        modes.map(({ mode, detail }) => ({
          label: getInvocationLabel(mode),
          description: mode === current ? "✓" : undefined,
          detail,
          mode,
        })),
        { placeHolder: messages.invocationPickPlaceholder(skill.name) },
      );
      if (!picked) {
        return;
      }

      const skillMdUri = vscode.Uri.file(skill.fullPath);
      try {
        const raw = Buffer.from(
          await vscode.workspace.fs.readFile(skillMdUri),
        ).toString("utf-8");
        const next = setSkillInvocationInText(raw, picked.mode);
        if (next === undefined) {
          vscode.window.showWarningMessage(
            messages.invocationNoFrontmatter(skill.name),
          );
          return;
        }
        if (next !== raw) {
          await vscode.workspace.fs.writeFile(
            skillMdUri,
            Buffer.from(next, "utf-8"),
          );
        }
      } catch (error) {
        console.error("[Skill Ninja] Failed to update invocation mode", error);
        vscode.window.showErrorMessage(
          messages.invocationUpdateFailed(skill.name),
        );
        return;
      }

      // 保存済みの meta を先に合わせてから、ビューと出力を更新する
      if (skill.root?.rootUri) {
        await refreshSingleSkillMetadata(skillMdUri, skill.root.rootUri);
      }
      refreshAllViews();
      if (
        vscode.workspace
          .getConfiguration("skillNinja")
          .get<boolean>("autoUpdateInstruction", true)
      ) {
        await scheduleOutputReconcile();
      }
      vscode.window.showInformationMessage(
        messages.invocationUpdated(skill.name, getInvocationLabel(picked.mode)),
      );
    },
  );

  // Commands: Filter and sort the skill views (local = Installed / User-Global, browse = Browse)
  // 戻り値は確定後の設定。Extension Host テストが、ピッカー操作の結果を観測するために使う
  const createViewOptionsHandler =
    (scope: SkillViewScope) => async (): Promise<SkillViewOptions> => {
      await showSkillViewOptionsPicker(
        scope,
        getSkillViewOptions(scope),
        async (next) => {
          // 見た目を先に更新し、保存の遅れで反映が待たされないようにする
          applyViewOptions(scope, next);
          await viewOptionsState.save(scope, next);
        },
      );
      return getSkillViewOptions(scope);
    };
  const localViewOptionsHandler = createViewOptionsHandler("local");
  const browseViewOptionsHandler = createViewOptionsHandler("browse");
  const filterSkillsByInvocationCmd = vscode.commands.registerCommand(
    "skillNinja.filterSkillsByInvocation",
    localViewOptionsHandler,
  );
  const filterSkillsByInvocationActiveCmd = vscode.commands.registerCommand(
    "skillNinja.filterSkillsByInvocationActive",
    localViewOptionsHandler,
  );
  const filterBrowseSkillsCmd = vscode.commands.registerCommand(
    "skillNinja.filterBrowseSkills",
    browseViewOptionsHandler,
  );
  const filterBrowseSkillsActiveCmd = vscode.commands.registerCommand(
    "skillNinja.filterBrowseSkillsActive",
    browseViewOptionsHandler,
  );

  // Command: Copy Path (for Installed/Local skills)
  const copyPathCmd = vscode.commands.registerCommand(
    "skillNinja.copyPath",
    async (item: SkillTreeItem) => {
      if (!item?.resourceUri) {
        vscode.window.showWarningMessage(messages.copyPathUnavailable());
        return;
      }

      const path = item.resourceUri.fsPath;
      await vscode.env.clipboard.writeText(path);
      vscode.window.showInformationMessage(
        messages.copiedToClipboardWithValue(path),
      );
    },
  );

  // Command: Open in Terminal (for Installed/Local skills)
  const openInTerminalCmd = vscode.commands.registerCommand(
    "skillNinja.openInTerminal",
    async (item: SkillTreeItem) => {
      if (!item?.resourceUri) {
        vscode.window.showWarningMessage(messages.openInTerminalUnavailable());
        return;
      }

      const filePath = item.resourceUri.fsPath;
      // ファイルパスをそのまま cwd に渡すとターミナルが開けないので親フォルダへ寄せる
      const folderPath = filePath.replace(/[/\\]SKILL\.md$/i, "");
      const terminal = vscode.window.createTerminal({
        name: `Skill: ${item.label}`,
        cwd: folderPath,
      });
      terminal.show();
    },
  );

  const explainSkillStateCmd = vscode.commands.registerCommand(
    "skillNinja.explainSkillState",
    async (item: SkillTreeItem) => {
      if (!item?.skill) {
        vscode.window.showWarningMessage(messages.skillStateUnavailable());
        return;
      }

      const skill = item.skill as Skill & Partial<LocalSkill>;
      const root = getSkillRootFromItem(item);
      const decision = await getEffectiveOwnership(context);
      const githubAuth = await resolveGitHubToken();
      let markerState = "none";

      if (root?.instructionUri) {
        try {
          const content = await vscode.workspace.fs.readFile(
            root.instructionUri,
          );
          const text = Buffer.from(content).toString("utf-8");
          if (text.includes("<!-- agent-ninja-START -->")) {
            markerState = "agent-ninja";
          } else if (text.includes("<!-- skill-ninja-START -->")) {
            markerState = "skill-ninja";
          }
        } catch {
          markerState = "missing";
        }
      }

      const lines: string[] = [];
      lines.push("=== Agent Skills Ninja: Skill State ===");
      lines.push(`Name             : ${skill.name}`);
      lines.push(
        `Relative Path    : ${skill.relativePath || skill.path || ""}`,
      );
      lines.push(`Display Path     : ${skill.displayPath || ""}`);
      lines.push(
        `Registration     : ${skill.registrationState || (skill.isRegistered ? "registered" : "unknown")}`,
      );
      lines.push(`Registration Src : ${skill.registrationSource || "unknown"}`);
      lines.push(`Registration Why : ${skill.registrationReason || "(none)"}`);
      lines.push(
        `Invocation       : ${normalizeSkillInvocation(skill.invocation)}`,
      );
      lines.push(
        `Manual-only List : ${normalizeExplicitOnlyHandling(
          vscode.workspace
            .getConfiguration("skillNinja")
            .get("explicitOnlySkillsInInstructions"),
        )}`,
      );
      lines.push(`Metadata Present : ${skill.metadataPresent ? "yes" : "no"}`);
      lines.push(`Metadata Path    : ${skill.metadataPath || "(none)"}`);
      lines.push(`Source           : ${skill.source || "(none)"}`);
      lines.push(`Remote Path      : ${skill.remotePath || "(none)"}`);
      lines.push(
        `Reinstall Check  : ${skill.reinstallDisabled ? `disabled (${skill.reinstallDisabledReason || "no reason"})` : "enabled"}`,
      );
      lines.push(`Reinstall Since  : ${skill.reinstallDisabledAt || "(none)"}`);
      lines.push(`Installed Via    : ${skill.installedVia || "(none)"}`);
      lines.push(`Installed At     : ${skill.installedAt || "(none)"}`);
      lines.push(
        `Package Parent   : ${skill.packageParentName || skill.packageParentRelativePath || "(none)"}`,
      );
      lines.push(`Scope            : ${skill.scope || "(none)"}`);
      lines.push(`Root Path        : ${root?.rootPath || "(none)"}`);
      lines.push(`Instruction Path : ${root?.instructionPath || "(none)"}`);
      lines.push(`Marker           : ${markerState}`);
      lines.push(`Owner            : ${decision.owner}`);
      lines.push(`Owner Reason     : ${decision.reason}`);
      lines.push(
        `GitHub Auth Src  : ${githubAuth.source}${
          githubAuth.source === "none" && getLastGhCliFailure() === "timeout"
            ? " (gh CLI timed out)"
            : ""
        }`,
      );
      if (githubAuth.source === "secret") {
        lines.push("GitHub Auth Help : skillNinja.clearGitHubToken");
      }
      lines.push(`GitHub API Usage : ${formatGitHubUsageSummary()}`);

      const rejectedSharedSources = getLastRejectedSharedSources();
      if (rejectedSharedSources.length > 0) {
        lines.push(
          `Shared Src Drops : ${rejectedSharedSources.length} (${rejectedSharedSources.join(", ")})`,
        );
      }

      skillStateChannel.clear();
      skillStateChannel.appendLine(lines.join("\n"));
      skillStateChannel.show(true);
    },
  );

  // Command: Report Bug
  const reportBugCmd = vscode.commands.registerCommand(
    "skillNinja.reportBug",
    async (diagnostics?: unknown) => {
      const extensionVersion =
        vscode.extensions.getExtension("yamapan.agent-skill-ninja")?.packageJSON
          ?.version || "unknown";

      const config = vscode.workspace.getConfiguration("skillNinja");
      const language = config.get<string>("language", "en");
      const isJapaneseLanguage = language === "ja";

      const issueTitle = isJapaneseLanguage ? "[バグ報告] " : "[Bug] ";
      let issueBody = isJapaneseLanguage
        ? `**問題の説明**\n` +
          `<!-- 発生したバグについて説明してください -->\n\n` +
          `**再現手順**\n` +
          `1. \n2. \n3. \n\n` +
          `**期待される動作**\n` +
          `<!-- どのような動作を期待していましたか？ -->\n\n` +
          `**実際の動作**\n` +
          `<!-- 実際に何が起こりましたか？ -->\n\n` +
          `**スクリーンショット**\n` +
          `<!-- 可能であれば、問題がわかるスクリーンショットを添付してください -->\n\n` +
          `**環境**\n` +
          `- 拡張機能バージョン: ${extensionVersion}\n` +
          `- VS Code: ${vscode.version}\n` +
          `- OS: ${process.platform}\n`
        : `**Issue Description**\n` +
          `<!-- Please describe the bug you encountered -->\n\n` +
          `**Steps to Reproduce**\n` +
          `1. \n2. \n3. \n\n` +
          `**Expected Behavior**\n` +
          `<!-- What did you expect to happen? -->\n\n` +
          `**Actual Behavior**\n` +
          `<!-- What actually happened? -->\n\n` +
          `**Screenshots**\n` +
          `<!-- If possible, please attach screenshots that show the issue -->\n\n` +
          `**Environment**\n` +
          `- Extension Version: ${extensionVersion}\n` +
          `- VS Code: ${vscode.version}\n` +
          `- OS: ${process.platform}\n`;

      if (typeof diagnostics === "string") {
        const preview = await vscode.workspace.openTextDocument({
          content: diagnostics,
          language: "markdown",
        });
        await vscode.window.showTextDocument(preview, { preview: true });
        const openReport = isJapanese()
          ? "Issue 作成画面を開く"
          : "Open issue form";
        const confirmation = await vscode.window.showWarningMessage(
          isJapanese()
            ? "表示中の診断情報を GitHub の Issue 下書きに含めます。公開してよい内容か確認してください。投稿は自動では行いません。"
            : "Include the displayed diagnostics in a GitHub issue draft? Check that they are safe to share. Nothing is posted automatically.",
          { modal: true },
          openReport,
        );
        if (confirmation !== openReport) {
          return;
        }
        issueBody += `\n${diagnostics}`;
      }
      const issueUrl = buildIssueUrl(
        "https://github.com/aktsmm/vscode-agent-skill-ninja/issues/new",
        issueTitle,
        issueBody,
      );
      await vscode.env.openExternal(vscode.Uri.parse(issueUrl));
    },
  );

  // Coexistence: status / recompute / orphan cleanup
  const showCoexistenceStatusCmd = vscode.commands.registerCommand(
    "skillNinja.showCoexistenceStatus",
    async () => {
      const decision = await getEffectiveOwnership(context);
      const sibling = decision.siblingBeacon;
      const selfPublished = getPublishedSelfBeacon(context);
      const siblingExt = vscode.extensions.getExtension(SIBLING_EXTENSION_ID);
      const useSharedSourcesManifest = vscode.workspace
        .getConfiguration("skillNinja")
        .get<boolean>("useSharedSourcesManifest", false);
      const sharedSourcesManifest = useSharedSourcesManifest
        ? await readSharedSourcesManifest()
        : undefined;
      const lines: string[] = [];
      lines.push("=== Agent Skills Ninja: Coexistence Status ===");
      lines.push(`Self extensionId : ${SELF_EXTENSION_ID}`);
      lines.push(`Sibling expected : ${SIBLING_EXTENSION_ID}`);
      lines.push(
        `Sibling installed: ${siblingExt ? "yes" : "no"}` +
          (siblingExt ? ` (active=${siblingExt.isActive})` : ""),
      );
      lines.push(
        `Sibling beacon   : ${sibling ? "present (via exports API)" : "absent / not exposed"}`,
      );
      if (sibling) {
        lines.push(`  - version      : ${sibling.version}`);
        lines.push(`  - kinds        : ${sibling.kinds.join(", ")}`);
        lines.push(`  - updatedAt    : ${sibling.updatedAt}`);
        lines.push(
          `  - capabilities : ${(sibling.capabilities || []).join(", ") || "(none)"}`,
        );
        lines.push(`  - protocol     : v${sibling.protocolVersion ?? "?"}`);
      }
      lines.push("");
      if (selfPublished) {
        lines.push(`Self beacon snapshot (diagnostic, in own globalState):`);
        lines.push(`  - version      : ${selfPublished.version}`);
        lines.push(`  - kinds        : ${selfPublished.kinds.join(", ")}`);
        lines.push(`  - updatedAt    : ${selfPublished.updatedAt}`);
      }
      lines.push("");
      lines.push(`Owner            : ${decision.owner}`);
      lines.push(`Reason           : ${decision.reason}`);
      lines.push(`Self kinds       : ${decision.selfKinds.join(", ")}`);
      if (decision.siblingKinds) {
        lines.push(`Sibling kinds    : ${decision.siblingKinds.join(", ")}`);
      }
      lines.push("");
      lines.push(
        `Coexistence mode : ${vscode.workspace.getConfiguration("skillNinja").get<string>("coexistenceMode") ?? "auto"}`,
      );
      lines.push(
        `Shared sources   : ${useSharedSourcesManifest ? (sharedSourcesManifest ? `${sharedSourcesManifest.sources.length} sources via ~/.agent-ninja/sources.json` : "enabled (not initialized)") : "disabled"}`,
      );
      lines.push(
        decision.owner === "self"
          ? "Action           : Skill Ninja will write the shared `<!-- agent-ninja-* -->` block."
          : "Action           : Skill Ninja defers; sibling extension owns the shared block.",
      );
      // Hint: while sibling owns the block, Resources Ninja's
      // `kindsExcluded` is ignored at runtime so skill rows stay visible.
      // Once Resources Ninja becomes standalone, that exclusion re-applies.
      const resourceNinjaConfig =
        vscode.workspace.getConfiguration("resourceNinja");
      const siblingExcluded =
        resourceNinjaConfig.get<string[]>("kindsExcluded") ?? [];
      if (decision.owner === "sibling" && siblingExcluded.includes("skill")) {
        lines.push("");
        lines.push(
          "Hint             : `resourceNinja.kindsExcluded` includes 'skill'.",
        );
        lines.push(
          "                   While Skill Ninja is active, Resources Ninja",
        );
        lines.push(
          "                   ignores this and writes skill rows. If you",
        );
        lines.push("                   uninstall Skill Ninja, those rows will");
        lines.push(
          "                   disappear unless you remove 'skill' from",
        );
        lines.push("                   resourceNinja.kindsExcluded.");
      }
      coexistenceChannel.clear();
      coexistenceChannel.appendLine(lines.join("\n"));
      coexistenceChannel.show(true);
    },
  );

  const recomputeOwnershipCmd = vscode.commands.registerCommand(
    "skillNinja.recomputeOwnership",
    async () => {
      // 自分の beacon を再 publish して updatedAt を更新し、その後 instruction
      // ファイルを更新（owner==self の場合は実書き込み、sibling ならスキップ）。
      await publishBeacon(context);
      await refreshViewRegistrationContext();
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (wsFolder) {
        await updateAllInstructionFiles(wsFolder.uri, context);
        refreshAllViews();
      }
      const decision = await getEffectiveOwnership(context);
      const message = isJapanese()
        ? `共存オーナーを再評価しました: ${decision.owner} (${decision.reason})`
        : `Coexistence ownership recomputed: ${decision.owner} (${decision.reason})`;
      const showStatus = isJapanese() ? "詳細を表示" : "Show Status";
      vscode.window.showInformationMessage(message, showStatus).then((sel) => {
        if (sel === showStatus) {
          void vscode.commands.executeCommand(
            "skillNinja.showCoexistenceStatus",
          );
        }
      });
    },
  );

  const cleanupOrphanBlockCmd = vscode.commands.registerCommand(
    "skillNinja.cleanupOrphanBlock",
    async () => {
      const wsFolder = vscode.workspace.workspaceFolders?.[0];
      if (!wsFolder) {
        vscode.window.showWarningMessage(
          isJapanese()
            ? "ワークスペースが開かれていません"
            : "No workspace folder is open.",
        );
        return;
      }
      const confirm = await vscode.window.showWarningMessage(
        isJapanese()
          ? "AGENTS.md などから skill-ninja / resource-ninja / agent-ninja のマーカーブロックを削除します。よろしいですか？"
          : "This removes skill-ninja / resource-ninja / agent-ninja marker blocks from AGENTS.md and similar files. Continue?",
        { modal: true },
        isJapanese() ? "削除" : "Remove",
      );
      if (!confirm) {
        return;
      }
      const roots = await getManagedSkillRoots(wsFolder.uri);
      for (const root of roots) {
        if (root.instructionUri) {
          await removeSkillSectionFromFile(root.instructionUri);
        }
      }
      vscode.window.showInformationMessage(
        isJapanese()
          ? "孤児ブロックの掃除が完了しました"
          : "Orphan block cleanup complete.",
      );
    },
  );

  // Owner ownership change subscription: re-run instruction sync if our role changes.
  const ownershipDisposable = subscribeOwnershipChanges(async () => {
    if (!isContextActive()) {
      return;
    }
    const wsFolder = vscode.workspace.workspaceFolders?.[0];
    if (!wsFolder) {
      return;
    }
    // Sibling install/uninstall race: small delay so the sibling can publish
    // its beacon (or fully unregister) before we make a decision.
    await new Promise((resolve) =>
      setTimeout(resolve, MIGRATION_GUARD_DELAY_MS),
    );
    if (!isContextActive()) {
      return;
    }
    await refreshViewRegistrationContext();
    await updateAllInstructionFiles(wsFolder.uri, context);
    refreshAllViews();
  });
  context.subscriptions.push(ownershipDisposable);

  context.subscriptions.push(
    searchCmd,
    searchInstalledCmd,
    installCmd,
    uninstallCmd,
    reinstallAllCmd,
    repairIncompleteCmd,
    reinstallRootCmd,
    reinstallCmd,
    uninstallAllCmd,
    installBundleCmd,
    installSelectedSkillsCmd,
    installMultipleCmd,
    installSourceSkillsCmd,
    uninstallMultipleCmd,
    reinstallMultipleCmd,
    showInstalledCmd,
    refreshCmd,
    refreshLocalCmd,
    openSkillFileCmd,
    updateIndexCmd,
    updateSourceIndexCmd,
    resumeSourceIndexUpdateCmd,
    addSourceCmd,
    webSearchCmd,
    removeSourceCmd,
    previewCmd,
    toggleFavoriteCmd,
    showFavoritesCmd,
    openOnGitHubCmd,
    registerLocalSkillCmd,
    unregisterLocalSkillCmd,
    createSkillCmd,
    updateInstructionCmd,
    openInstructionFileCmd,
    openWorkspaceOutputCmd,
    openUserGlobalOutputCmd,
    openSettingsCmd,
    configureOutputTargetsCmd,
    showBuiltInSkillsCmd,
    resetSettingsCmd,
    clearGitHubTokenCmd,
    copyUrlCmd,
    copyPathCmd,
    copySlashCommandCmd,
    insertSlashCommandInChatCmd,
    setSkillInvocationCmd,
    filterSkillsByInvocationCmd,
    filterSkillsByInvocationActiveCmd,
    filterBrowseSkillsCmd,
    filterBrowseSkillsActiveCmd,
    openInTerminalCmd,
    explainSkillStateCmd,
    reportBugCmd,
    openSkillFolderCmd,
    editWhenToUseCmd,
    doubleClickCmd,
    showCoexistenceStatusCmd,
    recomputeOwnershipCmd,
    cleanupOrphanBlockCmd,
    configWatcher,
    installedTreeView,
    userGlobalTreeView,
    browseTreeView,
  );

  const refreshViews = () => {
    refreshAllViews();
  };

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => refreshAllViews()),
    vscode.workspace.onDidCreateFiles(() => refreshViews()),
    vscode.workspace.onDidDeleteFiles(() => refreshViews()),
  );

  // デバウンス用の Map（同じファイルへの連続保存を1回にまとめる）
  const pendingUpdates = new Map<string, NodeJS.Timeout>();

  const handleSkillMdChange = async (uri: vscode.Uri) => {
    if (
      !isContextActive() ||
      uri.fsPath
        .split(/[\\/]/)
        .some((segment) => STAGING_FOLDER.test(segment))
    ) {
      return;
    }

    const key = uri.fsPath;

    // 既存のタイマーをクリア
    if (pendingUpdates.has(key)) {
      clearTimeout(pendingUpdates.get(key));
    }

    // 500ms のデバウンス
    pendingUpdates.set(
      key,
      setTimeout(async () => {
        pendingUpdates.delete(key);

        if (!isContextActive()) {
          return;
        }

        const skillRoot = workspaceFolder
          ? await findManagedRootForSkillFile(workspaceFolder.uri, uri)
          : undefined;
        if (!skillRoot) {
          return;
        }

        try {
          await assertNoSkillUpdateRecovery(context, path.dirname(uri.fsPath));
        } catch (error) {
          if (error instanceof SkillUpdateRecoveryRequiredError) {
            return;
          }
          if (!(error instanceof SkillUpdateRecoveryStoreError)) {
            console.error("[Skill Ninja] Failed to check skill recovery before metadata refresh");
          }
          void notifyInterruptedSkillUpdates(context, isContextActive);
          return;
        }

        const metadataUpdated = await refreshSingleSkillMetadata(
          uri,
          skillRoot.rootUri,
        );
        // metadata を持たない手書きスキルは、保存済みの値と比べて変化を検知できない。
        // 一覧と出力は SKILL.md から直接読まれるので、保存のたびに変更として扱う
        const hasMetadata = await vscode.workspace.fs
          .stat(vscode.Uri.joinPath(uri, "..", ".skill-meta.json"))
          .then(
            () => true,
            () => false,
          );
        const updated = metadataUpdated || !hasMetadata;
        if (updated) {
          // ビューを更新
          refreshAllViews();

          // 自動更新が有効な場合は instruction file も更新
          const autoUpdate = vscode.workspace
            .getConfiguration("skillNinja")
            .get<boolean>("autoUpdateInstruction", true);
          if (autoUpdate) {
            if (initialSyncSettled) {
              await updateInstructionFileForRoot(skillRoot, context);
            } else {
              deferredInstructionRoots.add(skillRoot.rootPath);
            }
          }
        }
      }, 500),
    );
  };

  let skillMdWatchers: vscode.FileSystemWatcher[] = [];
  const createSkillMdWatchers = (): vscode.FileSystemWatcher[] =>
    workspaceFolder
      ? resolveWorkspaceSkillRootUris(workspaceFolder.uri).map((rootUri) =>
          vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(rootUri, "**/SKILL.md"),
          ),
        )
      : [
          vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern("", ".github/skills/**/SKILL.md"),
          ),
        ];

  resetSkillMdWatchers = () => {
    for (const watcher of skillMdWatchers) {
      watcher.dispose();
    }

    skillMdWatchers = createSkillMdWatchers();
    for (const watcher of skillMdWatchers) {
      watcher.onDidChange(handleSkillMdChange);
    }
    context.subscriptions.push(...skillMdWatchers);
  };

  // SKILL.md の変更を監視してメタデータを自動更新
  resetSkillMdWatchers();
  const skillMdSaveWatcher = vscode.workspace.onDidSaveTextDocument(
    async (document) => {
      if (/[/\\]SKILL\.md$/i.test(document.uri.fsPath)) {
        await handleSkillMdChange(document.uri);
      }
    },
  );
  context.subscriptions.push(skillMdSaveWatcher);

  // Expose the coexistence beacon to the sibling extension via
  // `vscode.extensions.getExtension(...).activate()`. globalState is
  // per-extension and not shared, so this exports API is the only reliable
  // cross-extension read path.
  return buildExtensionApi();
}

let upgradeMetadataRefreshing = false;

async function refreshUpgradeMetadata(
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri,
  resumed: boolean,
): Promise<void> {
  if (upgradeMetadataRefreshing) return;
  upgradeMetadataRefreshing = true;
  try {
    for (const root of await getManagedSkillRoots(workspaceUri)) {
      if (root.rootUri.scheme === "file") {
        await assertNoSkillUpdateRecovery(context, root.rootUri.fsPath);
      }
    }
    let metadataRefreshFailed = false;
    const updatedCount = await refreshManagedSkillMetadata(workspaceUri, {
      onFailure: () => {
        metadataRefreshFailed = true;
      },
    });

    if (updatedCount > 0) {
      console.log(`[Skill Ninja] Refreshed metadata for ${updatedCount} skills`);
      const autoUpdate = vscode.workspace
        .getConfiguration("skillNinja")
        .get<boolean>("autoUpdateInstruction") ?? true;
      if (autoUpdate && activeContext === context && !extensionShuttingDown) {
        await updateAllInstructionFiles(workspaceUri, context);
        console.log("[Skill Ninja] Instruction files updated");
      }
    }

    if (metadataRefreshFailed) {
      void vscode.window.showWarningMessage(messages.updateUpgradeMetadataFailed());
      return;
    }

    await context.workspaceState.update(UPGRADE_METADATA_PENDING_KEY, undefined);
    if (resumed) {
      void vscode.window.showInformationMessage(
        messages.updateUpgradeMetadataRetried(updatedCount),
      );
    } else if (updatedCount > 0) {
      void vscode.window.showInformationMessage(
        isJapanese()
          ? `v${EXTENSION_VERSION} にアップデートしました。${updatedCount} 個のスキルのメタデータを更新しました。`
          : `Updated to v${EXTENSION_VERSION}. Refreshed metadata for ${updatedCount} skill(s).`,
      );
    }
  } catch (error) {
    console.error("[Skill Ninja] Failed to refresh metadata:", error);
    void vscode.window.showWarningMessage(messages.updateUpgradeMetadataFailed());
  } finally {
    upgradeMetadataRefreshing = false;
  }
}

async function resumePendingUpgradeMetadata(
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri | undefined,
): Promise<void> {
  if (activeContext !== context || extensionShuttingDown) {
    return;
  }
  const pendingWorkspace = context.workspaceState.get<string>(
    UPGRADE_METADATA_PENDING_KEY,
  );
  if (!pendingWorkspace) {
    return;
  }
  if (!workspaceUri || pendingWorkspace !== workspaceUri.toString()) {
    void vscode.window.showWarningMessage(
      messages.updateUpgradeMetadataWorkspaceChanged(),
    );
    return;
  }
  await refreshUpgradeMetadata(context, workspaceUri, true);
}

/**
 * バージョンアップ時にメタデータを再抽出 & スキルの差分を確認
 * 拡張機能のバージョンが変わった場合、インストール済みスキルの whenToUse を再抽出
 * 設定に応じて配布元の変更を確認し、承認後に更新
 */
async function checkVersionAndRefreshMetadata(
  context: vscode.ExtensionContext,
  workspaceUri: vscode.Uri | undefined,
  formatMigrated: boolean,
  updateOnUpgrade: (
    workspaceUri: vscode.Uri,
  ) => Promise<SkillUpdateSummary | undefined>,
): Promise<void> {
  if (!workspaceUri) return;

  const LAST_VERSION_KEY = "skillNinja.lastVersion";
  const lastVersion = context.globalState.get<string>(LAST_VERSION_KEY);

  // フォーマットがマイグレーションされた場合は、インストラクションファイルを更新
  if (formatMigrated) {
    console.log("[Skill Ninja] Format migrated, updating instruction file...");
    try {
      if (activeContext === context && !extensionShuttingDown) {
        await updateAllInstructionFiles(workspaceUri, context);
      }
      vscode.window.showInformationMessage(
        isJapanese()
          ? "出力フォーマット設定が更新されました。インストラクションファイルを新フォーマットで再生成しました。"
          : "Output format setting migrated. Regenerated instruction file with new format.",
      );
    } catch (error) {
      console.error(
        "[Skill Ninja] Failed to update instruction file after format migration:",
        error,
      );
    }
  }

  const pendingWorkspace = context.workspaceState.get<string>(
    UPGRADE_METADATA_PENDING_KEY,
  );
  const pendingWorkspaceChanged =
    !!pendingWorkspace && pendingWorkspace !== workspaceUri.toString();
  if (pendingWorkspaceChanged || lastVersion === EXTENSION_VERSION) {
    if (pendingWorkspace) {
      const reminder = pendingWorkspaceChanged ? "workspaceChanged" : "pending";
      if (context.workspaceState.get<string>(UPGRADE_METADATA_REMINDER_KEY) === reminder) {
        return;
      }
      await context.workspaceState.update(UPGRADE_METADATA_REMINDER_KEY, reminder);
      void vscode.window.showWarningMessage(
        pendingWorkspaceChanged
          ? messages.updateUpgradeMetadataWorkspaceChanged()
          : messages.updateUpgradeMetadataSkipped(),
      );
    }
    return;
  }

  console.log(
    `[Skill Ninja] Version changed: ${lastVersion || "none"} → ${EXTENSION_VERSION}`,
  );

  // 初回起動（lastVersion がない）の場合はスキップ
  if (!lastVersion) {
    await context.globalState.update(LAST_VERSION_KEY, EXTENSION_VERSION);
    console.log("[Skill Ninja] First activation, skipping metadata refresh");
    return;
  }

  await context.workspaceState.update(UPGRADE_METADATA_REMINDER_KEY, undefined);
  await context.workspaceState.update(
    UPGRADE_METADATA_PENDING_KEY,
    workspaceUri.toString(),
  );
  await context.globalState.update(LAST_VERSION_KEY, EXTENSION_VERSION);

  // スキル自動更新設定を確認
  const config = vscode.workspace.getConfiguration("skillNinja");
  const autoUpdateSkills =
    config.get<string>("autoUpdateSkillsOnUpgrade") ?? "prompt";

  let metadataSafeToRefresh = true;
  if (autoUpdateSkills !== "never") {
    try {
      const installedSkills = await getManagedInstalledSkillsWithMeta(
        workspaceUri,
        { strict: true },
      );
      if (
        installedSkills.some((entry) =>
          shouldAutoUpdateManagedInstalledSkillFromIndex(entry),
        )
      ) {
        const result = await updateOnUpgrade(workspaceUri);
        if (!result || result.checkFailed > 0 || result.updateFailed > 0) {
          metadataSafeToRefresh = false;
        }
      }
    } catch {
      metadataSafeToRefresh = false;
      console.error("[Skill Ninja] Failed to check skill updates.");
      void vscode.window.showWarningMessage(messages.updateUpgradeStartFailed());
    }
  }

  if (metadataSafeToRefresh) {
    await refreshUpgradeMetadata(context, workspaceUri, false);
  } else {
    void vscode.window.showWarningMessage(
      messages.updateUpgradeMetadataSkipped(),
    );
  }

  await showRefFormatUpdateNotice(context);
  await showFrozenOutputMigrationNotice(context);
}

/**
 * `autoUpdateInstruction: false` は以前「凍結」で、古い一覧が残り続けていた。
 * 今は掃除して出力しない挙動へ変えたので、明示的に false にしていた人にだけ 1 回知らせる。
 */
async function showFrozenOutputMigrationNotice(
  context: vscode.ExtensionContext,
): Promise<void> {
  const NOTICE_KEY = "skillNinja.frozenOutputMigrationNoticeShown";
  if (context.globalState.get<boolean>(NOTICE_KEY)) {
    return;
  }

  const config = vscode.workspace.getConfiguration("skillNinja");
  const inspected = config.inspect<boolean>("autoUpdateInstruction");
  const explicitValue =
    inspected?.workspaceFolderValue ??
    inspected?.workspaceValue ??
    inspected?.globalValue;
  if (explicitValue !== false) {
    return;
  }

  // 該当者にだけ出すので、二度と出さない印は表示直前に付ける
  await context.globalState.update(NOTICE_KEY, true);

  const openSettingsLabel = isJapanese() ? "設定を開く" : "Open Settings";
  const selection = await vscode.window.showInformationMessage(
    isJapanese()
      ? "スキル一覧の自動更新を無効にしていたため、これまで古い一覧が残ったままになっていました。今後は管理ブロックと生成 catalog を削除し、何も書かない動作に変わります。自分で書いた本文はそのまま残ります。出力を再開するには Output Format を Ref などに戻してください。"
      : "Automatic skill-list updates were disabled, which used to leave a stale list behind. From now on the managed block and any generated catalog are removed instead, and your own text is kept. Set Output Format back to Ref to start writing again.",
    openSettingsLabel,
  );

  if (selection === openSettingsLabel) {
    await vscode.commands.executeCommand(
      "workbench.action.openSettings",
      "skillNinja.outputFormat",
    );
  }
}

async function showRefFormatUpdateNotice(
  context: vscode.ExtensionContext,
): Promise<void> {
  const REF_FORMAT_NOTICE_KEY =
    "skillNinja.refFormatNoticeShown.ref-default-intro";
  const alreadyShown = context.globalState.get<boolean>(REF_FORMAT_NOTICE_KEY);
  if (alreadyShown) {
    return;
  }

  const config = vscode.workspace.getConfiguration("skillNinja");
  const inspected = config.inspect<string>("outputFormat");
  const explicitValue =
    inspected?.workspaceFolderValue ??
    inspected?.workspaceValue ??
    inspected?.globalValue;
  const currentValue = (config.get<string>("outputFormat") || "ref").trim();

  const message = isJapanese()
    ? explicitValue && currentValue !== "ref"
      ? `出力フォーマットの既定は Ref に変わりました。現在の設定（${currentValue}）はそのまま維持されます。AGENTS.md には参照だけを書き、詳細を別 catalog に分けるので、常時ロードのコンテキストを抑えたいときは Ref を試せます。`
      : "新しい Ref 出力フォーマットが既定になりました。AGENTS.md には参照だけを書き、詳細は別 catalog に分けるので、常時ロードのコンテキストを抑えたいときに向いています。"
    : explicitValue && currentValue !== "ref"
      ? `Ref is now the default output format. Your current setting (${currentValue}) stays as-is. Ref keeps AGENTS.md as a lightweight reference and moves the detailed catalog to a separate file, so it can help reduce always-loaded context.`
      : "Ref is now the default output format. It keeps AGENTS.md as a lightweight reference and writes the detailed catalog to a separate file, which helps reduce always-loaded context.";

  const openSettingsLabel = isJapanese() ? "設定を開く" : "Open Settings";
  const selection = await vscode.window.showInformationMessage(
    message,
    openSettingsLabel,
  );

  await context.globalState.update(REF_FORMAT_NOTICE_KEY, true);

  if (selection === openSettingsLabel) {
    await vscode.commands.executeCommand(
      "workbench.action.openSettings",
      "skillNinja.outputFormat",
    );
  }
}

const INCOMPLETE_SKILL_SCAN_STATE_KEY = "skillNinja.incompleteSkillScanDone";
const LEGACY_INCOMPLETE_SCAN_STATE_KEY =
  "skillNinja.legacyIncompleteContentScanDone";
const ROOT_ARTIFACT_SCAN_STATE_KEY = "skillNinja.rootArtifactScanDone";

/**
 * 通知済み判定に使う修復対象集合の指紋。時刻やエラー文言は含めない。
 */
export function buildRepairFingerprint(
  entries: Array<{
    root: Pick<SkillRoot, "rootPath">;
    meta: Pick<SkillMeta, "name" | "relativePath" | "source" | "repairState">;
  }>,
): string {
  return entries
    .map((entry) =>
      [
        normalizeFileSystemPath(entry.root.rootPath),
        entry.meta.relativePath || entry.meta.name,
        entry.meta.repairState || "legacy",
        entry.meta.source,
      ].join("|"),
    )
    .sort()
    .join("\n");
}

/**
 * スキルルート直下に残った SKILL.md / .skill-meta.json を一度だけ通知する。
 *
 * v0.9.36 以前は空文字へサニタイズされるスキル名がルート自身を指していたため、
 * 検出対象は既に 0.9.36 を使っていたワークスペース。
 * incomplete スキル検出と gate を共有すると、その層に一度も届かない。
 */
async function notifyRootLevelArtifactsOnce(
  context: vscode.ExtensionContext,
  workspaceUri?: vscode.Uri,
): Promise<void> {
  if (!workspaceUri) {
    return;
  }

  if (context.workspaceState.get<boolean>(ROOT_ARTIFACT_SCAN_STATE_KEY)) {
    return;
  }

  try {
    const rootArtifacts = await findRootLevelSkillArtifacts(workspaceUri);

    // 表示前に永続化する。dismiss を待つと、ユーザーが閉じないまま
    // 起動するたびに繰り返す。取りこぼしは update と show の間に
    // ウィンドウが落ちた場合だけで、そちらの方が影響が小さい。
    await context.workspaceState.update(ROOT_ARTIFACT_SCAN_STATE_KEY, true);

    if (rootArtifacts.length > 0) {
      vscode.window.showWarningMessage(
        messages.rootLevelSkillArtifactsDetected(rootArtifacts.join(", ")),
      );
    }
  } catch (error) {
    console.warn(
      "[Skill Ninja] Failed to scan for root-level skill artifacts:",
      error,
    );
  }
}

/**
 * プレースホルダーのまま残ったスキルを検出して通知する。
 * gate は「一度出したら終わり」ではなく対象集合の fingerprint で持ち、
 * 後から発生した partial を取りこぼさない。
 */
async function notifyIncompleteSkillsOnce(
  context: vscode.ExtensionContext,
  workspaceUri?: vscode.Uri,
): Promise<void> {
  if (!workspaceUri) {
    return;
  }

  try {
    // 旧メタデータ向けの SKILL.md 本文走査は一度だけ。以降はメタデータのみ見る
    const legacyScanDone = context.workspaceState.get<boolean>(
      LEGACY_INCOMPLETE_SCAN_STATE_KEY,
    );
    let legacyScanHadReadError = false;
    const incompleteEntries = await findIncompleteInstalledSkills(
      workspaceUri,
      {
        includeLegacyContentScan: !legacyScanDone,
        onContentReadError: () => {
          legacyScanHadReadError = true;
        },
      },
    );
    // 読めなかった SKILL.md がある回は「走査済み」にしない
    if (!legacyScanDone && !legacyScanHadReadError) {
      await context.workspaceState.update(
        LEGACY_INCOMPLETE_SCAN_STATE_KEY,
        true,
      );
    }
    const fingerprint = buildRepairFingerprint(incompleteEntries);
    if (
      context.workspaceState.get<string>(INCOMPLETE_SKILL_SCAN_STATE_KEY) ===
      fingerprint
    ) {
      return;
    }

    // 表示前に永続化して、dismiss したまま再起動しても繰り返さない
    await context.workspaceState.update(
      INCOMPLETE_SKILL_SCAN_STATE_KEY,
      fingerprint,
    );

    if (incompleteEntries.length === 0) {
      return;
    }

    const reinstall = messages.actionRetryInstall();
    const choice = await vscode.window.showWarningMessage(
      messages.incompleteSkillsDetected(
        incompleteEntries.length,
        incompleteEntries
          .slice(0, 5)
          .map((entry) => entry.meta.name)
          .join(", "),
      ),
      reinstall,
    );

    if (choice === reinstall) {
      await vscode.commands.executeCommand("skillNinja.repairIncomplete");
    }
  } catch (error) {
    console.warn(
      "[Skill Ninja] Failed to scan for incomplete installed skills:",
      error,
    );
  }
}

/**
 * 出力フォーマット設定のマイグレーション
 * v0.8.3 で命名を変更:
 *   - markdown → legacy
 *   - compressed-index → compact
 *   - markdown-with-index → full
 * @returns マイグレーションが行われた場合は true
 */
function migrateOutputFormatSetting(): boolean {
  const config = vscode.workspace.getConfiguration("skillNinja");

  // マイグレーションマップ（旧値 → 新値）
  const migrationMap: Record<string, string> = {
    markdown: "legacy",
    "compressed-index": "compact",
    "markdown-with-index": "full",
  };

  let migrated = false;

  // Global / Workspace / WorkspaceFolder の各スコープで独立して確認してマイグレーション
  const inspected = config.inspect<string>("outputFormat");
  const targets: Array<[string | undefined, vscode.ConfigurationTarget]> = [
    [inspected?.globalValue, vscode.ConfigurationTarget.Global],
    [inspected?.workspaceValue, vscode.ConfigurationTarget.Workspace],
    [
      inspected?.workspaceFolderValue,
      vscode.ConfigurationTarget.WorkspaceFolder,
    ],
  ];

  for (const [value, target] of targets) {
    if (value && migrationMap[value]) {
      const newValue = migrationMap[value];
      config.update("outputFormat", newValue, target);
      console.log(
        `[Skill Ninja] Migrated outputFormat (${vscode.ConfigurationTarget[target]}): ${value} → ${newValue}`,
      );
      migrated = true;
    }
  }

  return migrated;
}

export function deactivate(): Thenable<void> | void {
  const ctx = activeContext;
  extensionShuttingDown = true;
  activeContext = undefined;
  if (ctx) {
    return clearBeacon(ctx).catch((err) => {
      console.error("[Skill Ninja] clearBeacon failed:", err);
    });
  }
}
