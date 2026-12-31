// globalStorage を共有する別ウィンドウとの read-modify-write を直列化する、最小の排他ファイル。

import * as fs from "fs/promises";
import * as path from "path";

const WAIT_LIMIT_MS = 30_000;
// 落ちたウィンドウが残した lock は回収する。保存はこれより十分に短い
const STALE_MS = 60_000;

export const INDEX_LOCK_TIMEOUT_MESSAGE =
  "Another window is still saving the skill index.";

export async function withFileLock<T>(
  lockPath: string,
  task: () => Promise<T>,
): Promise<T> {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + WAIT_LIMIT_MS;
  for (;;) {
    try {
      await fs.writeFile(lockPath, String(process.pid), { flag: "wx" });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
      const stats = await fs.stat(lockPath).catch(() => undefined);
      if (stats && Date.now() - stats.mtimeMs > STALE_MS) {
        await fs.rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(INDEX_LOCK_TIMEOUT_MESSAGE);
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  try {
    return await task();
  } finally {
    await fs.rm(lockPath, { force: true });
  }
}
