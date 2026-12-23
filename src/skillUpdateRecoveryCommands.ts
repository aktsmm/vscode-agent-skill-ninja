import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { messages } from "./i18n";
import {
  canRestoreSkillUpdateBackup,
  discardSkillUpdateRecovery,
  getSkillRecoveryDirectory,
  hasSkillUpdateRecoveryTarget,
  isSkillUpdateRecoveryInUse,
  listSkillUpdateRecoveries,
  resolveSkillUpdateRecovery,
  restoreSkillUpdateBackup,
  SKILL_SLOT_EMPTY_FILE,
  SkillUpdateRecoveryInUseError,
  SkillUpdateRecoveryTargetMissingError,
  type SkillUpdateRecoveryRecord,
} from "./skillUpdateRecovery";
import {
  describeBlockedSkillFolder,
  removeSharedRecoveryMarker,
  withSkillFolderLock,
} from "./skillFolderLock";

const RECOVERY_NOTICE_KEY = "skillNinja.recoveryNoticeFingerprint";
const REVIEW_COMMAND = "skillNinja.reviewInterruptedUpdates";

interface RecoveryItem extends vscode.QuickPickItem {
  record: SkillUpdateRecoveryRecord;
}

async function clearNotice(context: vscode.ExtensionContext): Promise<void> {
  try {
    await context.globalState.update(RECOVERY_NOTICE_KEY, undefined);
  } catch {
    console.warn("[Skill Ninja] Failed to clear the recovery notification state");
  }
}

/**
 * 落ちた window が残した入れ替えを起動時に片付ける。スキルが無ければ退避分を置き、
 * 置き終わっていれば記録だけを消す。判断できないものは確認コマンドに残す。
 * 戻り値は戻したスキルのフォルダ
 */
export async function recoverInterruptedSkillSwaps(
  context: vscode.ExtensionContext,
  isActive: () => boolean,
  // 落ちた window のロックは 60 秒で回収できる
  retryDelayMs = 75_000,
): Promise<string[]> {
  const restored: string[] = [];
  const attempt = async (): Promise<boolean> => {
    let records: SkillUpdateRecoveryRecord[];
    try {
      records = await listSkillUpdateRecoveries(context);
    } catch {
      return false;
    }
    let busy = false;
    for (const record of records) {
      if (!record.autoRecover || isSkillUpdateRecoveryInUse(record)) {
        continue;
      }
      try {
        await withSkillFolderLock(
          record.targetPath,
          async (lease) => {
            const current = (await listSkillUpdateRecoveries(context)).some(
              (candidate) => candidate.id === record.id,
            );
            if (!current) {
              return;
            }
            const removeMarker = () =>
              removeSharedRecoveryMarker(record.targetPath, record.backupPath);
            await lease.assertStillOwned();
            if (await canRestoreSkillUpdateBackup(record)) {
              // 入れ替え中に空けた証拠が無い、または親ごと消えていれば、利用者が消した可能性がある
              if (
                (await isMissingPath(
                  path.join(record.transactionPath, SKILL_SLOT_EMPTY_FILE),
                )) ||
                (await isMissingPath(path.dirname(record.targetPath)))
              ) {
                return;
              }
              await restoreSkillUpdateBackup(
                context,
                record,
                removeMarker,
                false,
              );
              restored.push(record.targetPath);
            } else if (
              (await hasSkillUpdateRecoveryTarget(record)) &&
              (await isMissingPath(record.backupPath))
            ) {
              await removeMarker();
              await resolveSkillUpdateRecovery(context, record);
            }
          },
          { resolvingOwnRecovery: true },
        );
      } catch (error) {
        busy ||= (error as { name?: unknown }).name === "SkillFolderBusyError";
        console.warn("[Skill Ninja] Interrupted skill swap not recovered", error);
      }
    }
    return busy;
  };

  if ((await attempt()) && isActive()) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    if (isActive()) {
      await attempt();
    }
  }
  if (restored.length && isActive()) {
    void vscode.window.showInformationMessage(
      messages.recoveryAutoRestored(
        restored.map((target) => path.basename(target)).join(", "),
      ),
    );
  }
  return restored;
}

async function isMissingPath(filePath: string): Promise<boolean> {
  try {
    await fs.lstat(filePath);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

export function registerSkillRecoveryCommand(
  context: vscode.ExtensionContext,
  channel: vscode.OutputChannel,
): vscode.Disposable {
  return vscode.commands.registerCommand(REVIEW_COMMAND, async () => {
    let records: SkillUpdateRecoveryRecord[];
    try {
      records = await listSkillUpdateRecoveries(context);
    } catch {
      let directory: string | undefined;
      try {
        directory = getSkillRecoveryDirectory(context);
        channel.appendLine(`${messages.recoveryRecordsLabel()}: ${directory}`);
      } catch {
        channel.appendLine(messages.recoveryStoreUnavailable());
      }
      channel.show(true);
      const open = messages.recoveryOpenRecordsAction();
      const choice = await vscode.window.showErrorMessage(
        messages.recoveryStoreUnavailable(),
        ...(directory ? [open] : []),
      );
      if (directory && choice === open) {
        try {
          await vscode.commands.executeCommand(
            "revealFileInOS",
            vscode.Uri.file(directory),
          );
        } catch {
          void vscode.window.showErrorMessage(messages.recoveryResolveFailed());
        }
      }
      return;
    }

    if (records.length === 0) {
      void vscode.window.showInformationMessage(messages.recoveryNone());
      return;
    }
    const items: RecoveryItem[] = records.map((record) => ({
      label: path.basename(record.targetPath),
      description: record.startedAt,
      detail: record.targetPath,
      record,
    }));
    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: messages.recoveryPickerPlaceholder(),
    });
    if (!selected) {
      return;
    }
    const { record } = selected;
    channel.appendLine(`${messages.recoveryTargetLabel()}: ${record.targetPath}`);
    channel.appendLine(`${messages.recoveryBackupLabel()}: ${record.backupPath}`);
    channel.appendLine(
      `${messages.recoveryTransactionLabel()}: ${record.transactionPath}`,
    );
    channel.show(true);
    // 別の window が先に解決した古い確認では、何も変えない
    const applyUnderLock = (mutate: () => Promise<void>) =>
      withSkillFolderLock(
        record.targetPath,
        async (lease) => {
          const current = (await listSkillUpdateRecoveries(context)).some(
            (candidate) => candidate.id === record.id,
          );
          if (!current) {
            throw new Error("The recovery record was already resolved");
          }
          await lease.assertStillOwned();
          await mutate();
        },
        { resolvingOwnRecovery: true },
      );
    const removeMarker = () =>
      removeSharedRecoveryMarker(record.targetPath, record.backupPath);
    try {
      if (isSkillUpdateRecoveryInUse(record)) {
        throw new SkillUpdateRecoveryInUseError();
      }
      if (!(await hasSkillUpdateRecoveryTarget(record))) {
        const restore = messages.recoveryRestoreAction();
        const forget = messages.recoveryForgetAction();
        const restorable = await canRestoreSkillUpdateBackup(record);
        const choice = await vscode.window.showWarningMessage(
          restorable
            ? messages.recoveryMissingRestorable()
            : messages.recoveryMissingTarget(),
          { modal: true },
          ...(restorable ? [restore, forget] : [forget]),
        );
        if (choice !== restore && choice !== forget) {
          return;
        }
        await applyUnderLock(async () => {
          if (choice === restore) {
            // 戻す→目印を消す→記録を消す の順にし、どこで失敗しても解決し直せる
            await restoreSkillUpdateBackup(context, record, removeMarker);
          } else {
            // 記録だけを解除するので、目印を先に消す
            await removeMarker();
            await discardSkillUpdateRecovery(context, record);
          }
        });
        await clearNotice(context);
        void vscode.window.showInformationMessage(
          choice === restore
            ? messages.recoveryRestored()
            : messages.recoveryResolved(),
        );
        return;
      }
      const action = messages.recoveryResolveAction();
      const choice = await vscode.window.showWarningMessage(
        messages.recoveryConfirm(),
        { modal: true },
        action,
      );
      if (choice !== action) {
        return;
      }
      await applyUnderLock(async () => {
        await removeMarker();
        await resolveSkillUpdateRecovery(context, record);
      });
      await clearNotice(context);
      void vscode.window.showInformationMessage(messages.recoveryResolved());
    } catch (error) {
      const message =
        error instanceof SkillUpdateRecoveryInUseError
          ? messages.recoveryInUse()
          : error instanceof SkillUpdateRecoveryTargetMissingError
            ? messages.recoveryMissingTarget()
            : (describeBlockedSkillFolder(error) ??
              messages.recoveryResolveFailed());
      void vscode.window.showErrorMessage(message);
    }
  });
}

export async function notifyInterruptedSkillUpdates(
  context: vscode.ExtensionContext,
  isActive: () => boolean,
): Promise<void> {
  let fingerprint: string;
  let message: string;
  try {
    const records = (await listSkillUpdateRecoveries(context)).filter(
      (record) => !isSkillUpdateRecoveryInUse(record),
    );
    if (records.length === 0) {
      if (isActive() && context.globalState.get<string>(RECOVERY_NOTICE_KEY) !== undefined) {
        try {
          await context.globalState.update(RECOVERY_NOTICE_KEY, undefined);
        } catch {
          console.warn("[Skill Ninja] Failed to clear the recovery notification state");
        }
      }
      return;
    }
    fingerprint = records.map((record) => record.id).sort().join(",");
    message = messages.recoveryStartup(records.length);
  } catch {
    fingerprint = "unreadable";
    message = messages.recoveryStoreUnavailable();
  }
  if (!isActive() || context.globalState.get<string>(RECOVERY_NOTICE_KEY) === fingerprint) {
    return;
  }
  try {
    await context.globalState.update(RECOVERY_NOTICE_KEY, fingerprint);
  } catch {
    console.warn("[Skill Ninja] Failed to remember the recovery notification");
  }
  if (!isActive()) {
    return;
  }
  const action = messages.recoveryReviewAction();
  void vscode.window.showWarningMessage(message, action).then((choice) => {
    if (choice === action && isActive()) {
      void vscode.commands.executeCommand(REVIEW_COMMAND);
    }
  });
}
