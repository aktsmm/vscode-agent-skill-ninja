import * as crypto from "crypto";
import * as fs from "fs/promises";
import * as path from "path";

import {
  getAgentNinjaSharedDirectoryPath,
  SHARED_STORE_LOCK_FILE,
  SHARED_STORE_LOCK_HARD_STALE_MS,
  SHARED_STORE_LOCK_HEARTBEAT_MS,
  SHARED_STORE_LOCK_MAX_BYTES,
  SHARED_STORE_LOCK_RECLAIM_SUFFIX,
  SHARED_STORE_LOCK_RETRY_COUNT,
  SHARED_STORE_LOCK_STALE_MS,
  SHARED_STORE_RETRY_DELAY_MS,
  SHARED_STORE_STAGING_MAX_DELETIONS,
  SHARED_STORE_STAGING_MIN_AGE_MS,
  SHARED_STORE_STAGING_PATTERN,
} from "./shared-manifest";

export interface SharedStoreLockPayload {
  pid: number;
  acquiredAt: string;
  extensionId: string;
  generation: string;
  /** スキルフォルダのロックだけが持つ、保護している場所 */
  targetPath?: string;
}

/**
 * ロックを保持している間だけ共有 state を書いてよい、という契約。
 * stale 判定で他プロセスに奪われたら書き込みを止める。
 */
export interface SharedStoreLease {
  readonly generation: string;
  assertHeld(): void;
  /**
   * ローカルのフラグだけでは fence にならない。
   * 停止中に契約を奪われたプロセスは heartbeat 未実行のまま再開し得るので、
   * 共有 state を commit する直前にディスク上の世代を確かめる。
   */
  assertStillOwned(): Promise<void>;
}

export class SharedStoreLeaseLostError extends Error {
  constructor(generation: string) {
    super(`Shared store lease was lost (generation: ${generation})`);
    this.name = "SharedStoreLeaseLostError";
  }
}

export const SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE =
  "Failed to acquire shared store lock";

/**
 * 共有ストアを他ツールと共有する以上、lock を取れないのは想定内の結果。
 * 呼び出し側が message 一致を書かなくて済むよう、ここで分類する。
 */
export function describeSharedStoreLockFailure(
  error: unknown,
): "lease-lost" | "lock-unavailable" | undefined {
  if (error instanceof SharedStoreLeaseLostError) {
    return "lease-lost";
  }
  if (!(error instanceof Error)) {
    return undefined;
  }
  return error.message === SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE
    ? "lock-unavailable"
    : undefined;
}

interface SharedStoreLockRuntime {
  now(): number;
  isProcessAlive(pid: number): boolean;
  createGeneration(): string;
}

const DEFAULT_RUNTIME: SharedStoreLockRuntime = {
  now: () => Date.now(),
  isProcessAlive: isProcessAliveBySignal,
  createGeneration: () => crypto.randomUUID(),
};

let runtime: SharedStoreLockRuntime = { ...DEFAULT_RUNTIME };
let stagingSweepDone = false;

/** 時刻・生存・世代は環境であって振る舞いではないので、テストから差し替えられるようにする。 */
export function configureSharedStoreLockRuntime(
  overrides: Partial<SharedStoreLockRuntime>,
): void {
  runtime = { ...runtime, ...overrides };
}

export function resetSharedStoreLockRuntime(): void {
  runtime = { ...DEFAULT_RUNTIME };
  stagingSweepDone = false;
}

async function delay(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function getSharedStoreLockPath(): string {
  return path.join(getAgentNinjaSharedDirectoryPath(), SHARED_STORE_LOCK_FILE);
}

function normalizeLockPayload(
  raw: unknown,
): SharedStoreLockPayload | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }

  const candidate = raw as Partial<SharedStoreLockPayload>;
  if (
    typeof candidate.acquiredAt !== "string" ||
    typeof candidate.extensionId !== "string"
  ) {
    return undefined;
  }

  return {
    pid: typeof candidate.pid === "number" ? candidate.pid : -1,
    acquiredAt: candidate.acquiredAt,
    extensionId: candidate.extensionId,
    generation:
      typeof candidate.generation === "string" ? candidate.generation : "",
    ...(typeof candidate.targetPath === "string"
      ? { targetPath: candidate.targetPath }
      : {}),
  };
}

interface SharedStoreLockState {
  exists: boolean;
  payload?: SharedStoreLockPayload;
  mtimeMs?: number;
}

async function readLockState(
  lockPath: string,
  maxBytes = SHARED_STORE_LOCK_MAX_BYTES,
): Promise<SharedStoreLockState> {
  let handle: fs.FileHandle | undefined;
  try {
    // stat と read を同じ handle で行う。別々に開くと、間に差し替えて上限を迂回できる
    handle = await fs.open(lockPath, "r");
    const stats = await handle.stat();
    if (stats.size > maxBytes) {
      return { exists: true, mtimeMs: stats.mtimeMs };
    }

    const content = await handle.readFile("utf8");

    let payload: SharedStoreLockPayload | undefined;
    try {
      payload = normalizeLockPayload(JSON.parse(content));
    } catch {
      payload = undefined;
    }

    return { exists: true, payload, mtimeMs: stats.mtimeMs };
  } catch {
    return { exists: false };
  } finally {
    try {
      await handle?.close();
    } catch {
      // 既に閉じている場合は無視
    }
  }
}

async function readLockPayload(
  lockPath: string,
  maxBytes?: number,
): Promise<SharedStoreLockPayload | undefined> {
  return (await readLockState(lockPath, maxBytes)).payload;
}

/** 他の処理が保持中のロック。古くて回収できるものは無いとみなす */
export async function readActiveLock(
  lockPath: string,
  maxBytes: number,
): Promise<SharedStoreLockPayload | undefined> {
  const { payload } = await readLockState(lockPath, maxBytes);
  if (!payload) {
    return undefined;
  }
  const age = runtime.now() - Date.parse(payload.acquiredAt);
  const stale =
    age > SHARED_STORE_LOCK_HARD_STALE_MS ||
    (age > SHARED_STORE_LOCK_STALE_MS && !runtime.isProcessAlive(payload.pid));
  return stale ? undefined : payload;
}

/** 記録された pid が生きているなら、その所有者はまだ動いている可能性が高い */
function isProcessAliveBySignal(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM は「存在するが操作権限が無い」なので生存扱いにする
    return (
      !!error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "EPERM"
    );
  }
}

/**
 * 読めるロックは、世代と acquiredAt が変わっておらず、かつ所有プロセスが
 * 生きていないときだけ回収する。停止中の生存プロセスからロックを奪うと、
 * その所有者が再開したときに fence をすり抜けて両者が書ける。
 * PID 再利用で恒久停止しないよう、十分に古いロックは生存判定に関わらず回収する。
 * 読めないロックは、書き込み途中で落ちた残骸なのでファイル自体の古さで判断する。
 */
async function removeStaleLock(
  lockPath: string,
  maxBytes?: number,
): Promise<void> {
  const state = await readLockState(lockPath, maxBytes);
  if (!state.exists) {
    return;
  }

  if (state.payload) {
    const acquiredAt = Date.parse(state.payload.acquiredAt);
    if (!Number.isFinite(acquiredAt)) {
      return;
    }

    const age = runtime.now() - acquiredAt;
    if (age <= SHARED_STORE_LOCK_STALE_MS) {
      return;
    }

    if (
      age <= SHARED_STORE_LOCK_HARD_STALE_MS &&
      runtime.isProcessAlive(state.payload.pid)
    ) {
      return;
    }

    // 読み直しの間に heartbeat が延長した、または別プロセスが取り直したなら触らない
    const current = await readLockState(lockPath, maxBytes);
    if (
      !current.payload ||
      current.payload.generation !== state.payload.generation ||
      current.payload.acquiredAt !== state.payload.acquiredAt
    ) {
      return;
    }

    await reclaimLockFile(lockPath);
    return;
  }
  if (
    state.mtimeMs === undefined ||
    runtime.now() - state.mtimeMs <= SHARED_STORE_LOCK_STALE_MS
  ) {
    return;
  }

  const current = await readLockState(lockPath, maxBytes);
  if (current.payload || current.mtimeMs !== state.mtimeMs) {
    return;
  }

  console.warn(
    "[Skill Ninja] Reclaiming an unreadable shared store lock that is older than the stale window",
  );
  await reclaimLockFile(lockPath);
}

/**
 * 消す側も rename で 1 プロセスだけが勝つようにする。
 * read してから rm までの間に heartbeat が延長すると、生きているロックを消してしまう。
 * rename を奪われた所有者は heartbeat の世代不一致で lease 喪失を検知して書き込みを止める。
 */
async function reclaimLockFile(lockPath: string): Promise<void> {
  const reclaimPath = `${lockPath}${SHARED_STORE_LOCK_RECLAIM_SUFFIX}${runtime.createGeneration()}`;
  try {
    await fs.rename(lockPath, reclaimPath);
  } catch {
    return;
  }

  await fs.rm(reclaimPath, { force: true });
}

function isAlreadyExistsError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === "EEXIST"
  );
}

/**
 * payload を書いてから link するので、中身の無いロックが観測される窓が無い。
 * link は既存ファイルがあると EEXIST で失敗するため、排他生成としても機能する。
 */
async function publishLockFile(
  lockPath: string,
  payload: SharedStoreLockPayload,
): Promise<boolean> {
  const stagingPath = `${lockPath}.${payload.generation}`;
  const body = JSON.stringify(payload, null, 2);

  try {
    await fs.writeFile(stagingPath, body, "utf8");
    try {
      await fs.link(stagingPath, lockPath);
      return true;
    } catch (error) {
      if (isAlreadyExistsError(error)) {
        return false;
      }

      // link が使えない環境向けのフォールバック。空ファイルの窓は残る
      try {
        const handle = await fs.open(lockPath, "wx");
        try {
          await handle.writeFile(body, "utf8");
        } finally {
          await handle.close();
        }
        return true;
      } catch (fallbackError) {
        // 競合を例外にすると retry ループごと抜けるので、取得失敗として返す
        if (isAlreadyExistsError(fallbackError)) {
          return false;
        }
        throw fallbackError;
      }
    }
  } finally {
    await fs.rm(stagingPath, { force: true });
  }
}

/**
 * 書き込みと finally の間で落ちたプロセスが残す staging ファイルを掃除する。
 * 対象は契約で固定した名前だけで、`index.lock` 本体と `.reclaim-` は触らない。
 * 失敗は無視する。掃除できなくても共有 state の正しさには影響しないため。
 */
async function sweepStaleStagingFiles(sharedDir: string): Promise<void> {
  if (stagingSweepDone) {
    return;
  }
  stagingSweepDone = true;

  try {
    const names = await fs.readdir(sharedDir);
    const now = runtime.now();
    let deleted = 0;

    for (const name of names) {
      if (deleted >= SHARED_STORE_STAGING_MAX_DELETIONS) {
        break;
      }
      if (
        name === SHARED_STORE_LOCK_FILE ||
        name.includes(SHARED_STORE_LOCK_RECLAIM_SUFFIX) ||
        !SHARED_STORE_STAGING_PATTERN.test(name)
      ) {
        continue;
      }

      const filePath = path.join(sharedDir, name);
      try {
        const stats = await fs.lstat(filePath);
        if (
          !stats.isFile() ||
          now - stats.mtimeMs <= SHARED_STORE_STAGING_MIN_AGE_MS
        ) {
          continue;
        }
        await fs.rm(filePath, { force: true });
        deleted += 1;
      } catch {
        // 他プロセスが先に消した、または権限が無い場合は次の候補へ進む
      }
    }
  } catch {
    // 一覧できない場合は何もしない
  }
}

async function releaseOwnedLock(
  lockPath: string,
  generation: string,
  maxBytes?: number,
): Promise<void> {
  const payload = await readLockPayload(lockPath, maxBytes);
  if (!payload || payload.generation !== generation) {
    // 奪われた後のロックは他プロセスの所有物なので消さない
    return;
  }

  await fs.rm(lockPath, { force: true });
}

export interface LockFileOptions {
  lockPath: string;
  maxBytes?: number;
  targetPath?: string;
  /** 取得直後の確認。false ならロックを返して取り直す */
  accept?: (generation: string) => Promise<boolean>;
}

export async function withSharedStoreLock<T>(
  extensionId: string,
  task: (lease: SharedStoreLease) => Promise<T>,
): Promise<T> {
  const sharedDir = getAgentNinjaSharedDirectoryPath();
  await fs.mkdir(sharedDir, { recursive: true });
  return withLockFile(
    { lockPath: getSharedStoreLockPath() },
    extensionId,
    async (lease) => {
      await sweepStaleStagingFiles(sharedDir);
      return task(lease);
    },
  );
}

/** `index.lock` と同じ手順で任意のロックファイルを保持する */
export async function withLockFile<T>(
  options: LockFileOptions,
  extensionId: string,
  task: (lease: SharedStoreLease) => Promise<T>,
): Promise<T> {
  const { lockPath, maxBytes, targetPath, accept } = options;
  await fs.mkdir(path.dirname(lockPath), { recursive: true });

  for (let attempt = 0; attempt < SHARED_STORE_LOCK_RETRY_COUNT; attempt += 1) {
    const generation = runtime.createGeneration();
    const payload: SharedStoreLockPayload = {
      pid: typeof process.pid === "number" ? process.pid : -1,
      acquiredAt: new Date(runtime.now()).toISOString(),
      extensionId,
      generation,
      ...(targetPath ? { targetPath } : {}),
    };

    let acquired = await publishLockFile(lockPath, payload);
    if (!acquired) {
      await removeStaleLock(lockPath, maxBytes);
    } else if (accept && !(await accept(generation))) {
      await releaseOwnedLock(lockPath, generation, maxBytes);
      acquired = false;
    }
    if (!acquired) {
      // retry 予算は payload や stale しきい値と違いプロセス間契約ではないので、待ちだけ伸ばす
      await delay(SHARED_STORE_RETRY_DELAY_MS * 2 ** attempt);
      continue;
    }

    let held = true;
    const lease: SharedStoreLease = {
      generation,
      assertHeld: () => {
        if (!held) {
          throw new SharedStoreLeaseLostError(generation);
        }
      },
      assertStillOwned: async () => {
        const current = await readLockPayload(lockPath, maxBytes);
        if (!current || current.generation !== generation) {
          held = false;
          throw new SharedStoreLeaseLostError(generation);
        }
      },
    };

    // 解放と重なった heartbeat が、削除済みのロックを書き戻さないようにする
    let pendingHeartbeat: Promise<void> | undefined;
    const runHeartbeat = async (): Promise<void> => {
      if (!held) {
        return;
      }

      const current = await readLockPayload(lockPath, maxBytes);
      if (!current || current.generation !== generation) {
        held = false;
        return;
      }

      try {
        // in-place で書くと、途中で落ちたとき truncate された payload が残る
        const refreshPath = `${lockPath}.refresh-${generation}`;
        await fs.writeFile(
          refreshPath,
          JSON.stringify(
            { ...current, acquiredAt: new Date(runtime.now()).toISOString() },
            null,
            2,
          ),
          "utf8",
        );

        if (!held) {
          await fs.rm(refreshPath, { force: true });
          return;
        }

        await fs.rename(refreshPath, lockPath);
      } catch {
        held = false;
      }
    };

    // stale 閾値より短い間隔で acquiredAt を延長し、長い task が奪われるのを防ぐ
    const heartbeat =
      typeof setInterval === "function"
        ? setInterval(() => {
            if (pendingHeartbeat) {
              return;
            }

            pendingHeartbeat = runHeartbeat().finally(() => {
              pendingHeartbeat = undefined;
            });
          }, SHARED_STORE_LOCK_HEARTBEAT_MS)
        : undefined;
    if (heartbeat && typeof heartbeat.unref === "function") {
      heartbeat.unref();
    }

    try {
      return await task(lease);
    } finally {
      if (heartbeat) {
        clearInterval(heartbeat);
      }
      held = false;
      await pendingHeartbeat;
      await releaseOwnedLock(lockPath, generation, maxBytes);
    }
  }

  throw new Error(SHARED_STORE_LOCK_UNAVAILABLE_MESSAGE);
}
