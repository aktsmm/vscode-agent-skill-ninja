/**
 * インストール済みスキルのフォルダを書き換える処理の排他と、復旧待ちの目印。
 * Agent Resources Ninja と共有する契約（skill folder lock contract v1）。
 */
import { createHash, randomUUID } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";

import { messages } from "./i18n";
import { isContainedPath } from "./pathSafety";
import { getAgentNinjaSharedDirectoryPath } from "./shared-manifest";
import {
  readActiveLock,
  SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE,
  type SharedStoreLease,
  withLockFile,
} from "./shared-store-lock";
import {
  canonicalPath,
  SkillUpdateRecoveryRequiredError,
} from "./skillUpdateRecovery";

export const SKILL_LOCKS_DIRECTORY = "skill-locks";
export const SKILL_RECOVERY_DIRECTORY = "skill-recovery";
const MAX_BYTES = 16 * 1024;
const MAX_ENTRIES = 4096;
const EXTENSION_ID = "yamapan.agent-skill-ninja";

export class SkillFolderBusyError extends Error {
  constructor() {
    super(messages.skillWriteBusy());
    this.name = "SkillFolderBusyError";
  }
}

export class SkillRecoveryPendingError extends Error {
  constructor(
    readonly extensionId: string,
    readonly backupPath: string,
  ) {
    super(messages.skillRecoveryPending(extensionId, backupPath));
    this.name = "SkillRecoveryPendingError";
  }
}

/** 書き換え中や中断した更新で断られたときの理由。相手の拡張とバックアップを含む */
export function describeBlockedSkillFolder(error: unknown): string | undefined {
  const { name, message } = (error ?? {}) as {
    name?: unknown;
    message?: unknown;
  };
  return (name === "SkillFolderBusyError" ||
    name === "SkillRecoveryPendingError") &&
    typeof message === "string"
    ? message
    : undefined;
}

export interface SkillRecoveryMarker {
  version: 1;
  id: string;
  extensionId: string;
  pid: number;
  startedAt: string;
  targetPath: string;
  backupPath: string;
}

function comparable(filePath: string): string {
  return process.platform === "win32" ? filePath.toLowerCase() : filePath;
}

export async function skillFolderKey(
  target: string,
): Promise<{ key: string; canonical: string }> {
  const canonical = comparable(await canonicalPath(target));
  return {
    canonical,
    key: createHash("sha256").update(canonical, "utf8").digest("hex"),
  };
}

function overlaps(left: string, right: string): boolean {
  return (
    isContainedPath(comparable(left), comparable(right)) ||
    isContainedPath(comparable(right), comparable(left))
  );
}

async function listEntries(directory: string, suffix: string) {
  try {
    const names = await fs.readdir(directory);
    return names.filter((name) => name.endsWith(suffix)).slice(0, MAX_ENTRIES);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function readMarker(
  filePath: string,
): Promise<SkillRecoveryMarker | undefined | "unreadable"> {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.size > MAX_BYTES) {
      return "unreadable";
    }
    const value = JSON.parse(
      await fs.readFile(filePath, "utf8"),
    ) as Partial<SkillRecoveryMarker>;
    return value?.version === 1 &&
      typeof value.extensionId === "string" &&
      typeof value.targetPath === "string" &&
      typeof value.backupPath === "string" &&
      typeof value.pid === "number"
      ? (value as SkillRecoveryMarker)
      : "unreadable";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? undefined
      : "unreadable";
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/**
 * 対象に重なる復旧待ちがあれば書かない。戻すものが残っていない古い目印は消す。
 * ownRecovery は、自分の復旧を解決する処理だけが自分の目印を無視するために使う
 */
export async function assertNoSharedRecovery(
  target: string,
  ownRecovery = false,
): Promise<void> {
  const { key, canonical } = await skillFolderKey(target);
  const directory = path.join(
    getAgentNinjaSharedDirectoryPath(),
    SKILL_RECOVERY_DIRECTORY,
  );
  for (const name of await listEntries(directory, ".json")) {
    const filePath = path.join(directory, name);
    const marker = await readMarker(filePath);
    if (marker === undefined) {
      continue;
    }
    if (marker === "unreadable") {
      if (name === `${key}.json`) {
        throw new SkillRecoveryPendingError("unknown", filePath);
      }
      continue;
    }
    if (
      !overlaps(marker.targetPath, canonical) ||
      (ownRecovery && marker.extensionId === EXTENSION_ID)
    ) {
      continue;
    }
    const retained = await fs.lstat(marker.backupPath).then(
      () => true,
      (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
    );
    if (!retained && !isProcessAlive(marker.pid)) {
      await fs.rm(filePath, { force: true });
      continue;
    }
    // 自分の拡張の目印は、今までの復旧待ちと同じ案内にする
    throw marker.extensionId === EXTENSION_ID
      ? new SkillUpdateRecoveryRequiredError(marker.backupPath)
      : new SkillRecoveryPendingError(marker.extensionId, marker.backupPath);
  }
}

export async function writeSharedRecoveryMarker(
  target: string,
  backupPath: string,
): Promise<string> {
  const { key, canonical } = await skillFolderKey(target);
  const directory = path.join(
    getAgentNinjaSharedDirectoryPath(),
    SKILL_RECOVERY_DIRECTORY,
  );
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const marker: SkillRecoveryMarker = {
    version: 1,
    id: randomUUID(),
    extensionId: EXTENSION_ID,
    pid: process.pid,
    startedAt: new Date().toISOString(),
    targetPath: canonical,
    backupPath,
  };
  const temporary = path.join(directory, `${key}.${marker.id}.tmp`);
  const filePath = path.join(directory, `${key}.json`);
  await fs.writeFile(temporary, JSON.stringify(marker), { mode: 0o600 });
  await fs.rename(temporary, filePath);
  return filePath;
}

/**
 * 自分の目印だけを消す。backupPath を渡せばその処理の目印に限る。
 * 読めない・消せないときは投げて、呼び出し側の復旧記録を残す
 */
export async function removeSharedRecoveryMarker(
  target: string,
  backupPath?: string,
): Promise<void> {
  const { key } = await skillFolderKey(target);
  const filePath = path.join(
    getAgentNinjaSharedDirectoryPath(),
    SKILL_RECOVERY_DIRECTORY,
    `${key}.json`,
  );
  for (let attempt = 0; ; attempt++) {
    const marker = await readMarker(filePath);
    if (marker === undefined) {
      return;
    }
    if (marker !== "unreadable") {
      if (
        marker.extensionId === EXTENSION_ID &&
        (backupPath === undefined ||
          comparable(path.resolve(marker.backupPath)) ===
            comparable(path.resolve(backupPath)))
      ) {
        await fs.rm(filePath, { force: true, maxRetries: 3, retryDelay: 100 });
      }
      return;
    }
    if (attempt >= 4) {
      throw new Error("The shared recovery marker could not be verified");
    }
    await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
  }
}

/**
 * 対象と重なるフォルダを誰も書いていない間だけ task を実行する。
 * 取れなければ SkillFolderBusyError
 */
export async function withSkillFolderLock<T>(
  target: string,
  task: (lease: SharedStoreLease) => Promise<T>,
  options: { resolvingOwnRecovery?: boolean } = {},
): Promise<T> {
  const { key, canonical } = await skillFolderKey(target);
  const directory = path.join(
    getAgentNinjaSharedDirectoryPath(),
    SKILL_LOCKS_DIRECTORY,
  );
  const lockName = `${key}.lock`;
  try {
    return await withLockFile(
      {
        lockPath: path.join(directory, lockName),
        maxBytes: MAX_BYTES,
        targetPath: canonical,
        accept: async () => {
          for (const name of await listEntries(directory, ".lock")) {
            if (name === lockName) {
              continue;
            }
            const other = await readActiveLock(
              path.join(directory, name),
              MAX_BYTES,
            );
            if (other?.targetPath && overlaps(other.targetPath, canonical)) {
              return false;
            }
          }
          return true;
        },
      },
      EXTENSION_ID,
      async (lease) => {
        await assertNoSharedRecovery(target, options.resolvingOwnRecovery);
        return task(lease);
      },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE
    ) {
      throw new SkillFolderBusyError();
    }
    throw error;
  }
}
