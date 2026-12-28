// 持ち越しの記録。globalState は別 window の書き込みが遅れて届くので、
// globalStorage の 1 ファイルを lock の下で読み直して書く。

import * as fs from "fs";
import * as path from "path";
import {
  normalizeRateLimitResumeState,
  type RateLimitResumeState,
} from "./rateLimitResume";
import { withLockFile } from "./shared-store-lock";

export function createSourceResumeStore(options: {
  directory: () => string;
  /** 以前の版が globalState に残した記録。ファイルが無い間だけ読む */
  legacy: () => unknown;
}) {
  const file = () => path.join(options.directory(), "source-resume.json");

  function read(): RateLimitResumeState | undefined {
    let text: string;
    try {
      text = fs.readFileSync(file(), "utf8");
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT"
        ? normalizeRateLimitResumeState(options.legacy())
        : undefined;
    }
    try {
      return normalizeRateLimitResumeState(JSON.parse(text));
    } catch {
      return undefined;
    }
  }

  async function update(
    mutate: (
      current: RateLimitResumeState | undefined,
    ) => RateLimitResumeState | undefined,
  ): Promise<RateLimitResumeState | undefined> {
    await fs.promises.mkdir(options.directory(), { recursive: true });
    return withLockFile(
      { lockPath: path.join(options.directory(), "source-resume-record.lock") },
      "yamapan.agent-skill-ninja",
      async () => {
        const next = mutate(read());
        const temporary = `${file()}.${process.pid}.tmp`;
        await fs.promises.writeFile(temporary, JSON.stringify(next ?? null));
        await fs.promises.rename(temporary, file());
        return next;
      },
    );
  }

  return { read, update };
}
