// 上書き前に、インストール済みスキルがローカルで編集されていないかを調べる。
// 比較の基準はインストール時に記録した revision。基準が無い・読めないときは未確認とする。

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { classifyTransportError, isGitHubResponseError } from "./githubResponse";
import { messages } from "./i18n";
import type { SkillMeta } from "./skillInstaller";
import { readLocalSkillFiles } from "./skillReinstall";
import { diffLocalAgainstRemote } from "./skillReinstallPlan";
import { primeSkillSnapshot, readSkillRemoteFiles } from "./skillUpdates";
import { formatSourceIndexResetAt } from "./sourceIndexUpdatePresentation";

export type LocalEditState = "clean" | "edited" | "unverified";

/** 同じ commit のスキルがこれ以上あれば、commit の tree を 1 回だけ取得して使い回す */
const SNAPSHOT_GROUP_SIZE = 3;
const CHECK_CONCURRENCY = 6;

/**
 * 通信・レート制限・サーバー障害・中断。確認できないまま上書きを聞かず、呼び出し側で中止する
 */
export function isSourceUnreachableError(error: unknown): boolean {
  if (isGitHubResponseError(error)) {
    return ["rate-limit", "server-error", "transport"].includes(error.kind);
  }
  const name = (error as { name?: unknown } | undefined)?.name;
  return (
    name === "AbortError" || classifyTransportError(error) === "transport"
  );
}

/** 中止の理由を利用者に示す文にする */
export function describeSourceUnreachable(error: unknown): string {
  const kind = isGitHubResponseError(error) ? error.kind : "transport";
  let reason =
    isGitHubResponseError(error) && error.ssoCause?.anonymousLimitReached
      ? messages.githubSsoAnonymousReason(error.ssoCause.owner)
      : kind === "rate-limit"
        ? messages.githubRateLimitReason()
        : kind === "server-error"
          ? messages.githubServerErrorReason()
          : messages.githubUnreachableReason();
  if (isGitHubResponseError(error) && error.resetAt) {
    reason += `。${messages.githubRateLimitResetAt(
      formatSourceIndexResetAt(error.resetAt, vscode.env.language),
    )}`;
  }
  return messages.reinstallCheckAborted(reason);
}

export async function detectLocalEdits(
  skillDir: string,
  meta: Pick<SkillMeta, "sourceRevision">,
  token?: string,
  readRemote: typeof readSkillRemoteFiles = readSkillRemoteFiles,
  options: { strict?: boolean } = {},
): Promise<LocalEditState> {
  // 壊れた配置も編集されていることがあるので、同じように比較する
  if (!fs.existsSync(skillDir)) {
    return "clean";
  }
  if (!meta.sourceRevision) {
    return "unverified";
  }
  try {
    const local = await readLocalSkillFiles(skillDir);
    const remote = await readRemote(meta.sourceRevision, token);
    if (remote.truncated) {
      return "unverified";
    }
    // 配布元に無くなった分は編集とみなさない。改行と BOM だけの違いも無視する。
    // 上書きを聞かずに進める更新（strict）では、手元で消したファイルも編集とみなす
    const diff = diffLocalAgainstRemote(local, remote.files);
    const edited =
      diff.added.length > 0 ||
      (options.strict === true && diff.removed.length > 0) ||
      (diff.details ?? []).some(
        (detail) => detail.kind === "changed" && !detail.difference,
      );
    return edited ? "edited" : "clean";
  } catch (error) {
    if (isSourceUnreachableError(error)) {
      throw error;
    }
    return "unverified";
  }
}

export interface LocalEditTarget {
  skillDir: string;
  meta: Pick<SkillMeta, "sourceRevision">;
}

/**
 * 一括操作の編集確認。配布元に届かなければ最初の失敗で全体を打ち切って投げる
 */
export async function detectLocalEditsForAll(
  targets: LocalEditTarget[],
  token?: string,
  options: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    prime?: typeof primeSkillSnapshot;
    readRemote?: typeof readSkillRemoteFiles;
    strict?: boolean;
  } = {},
): Promise<LocalEditState[]> {
  const prime = options.prime ?? primeSkillSnapshot;
  const readRemote = options.readRemote ?? readSkillRemoteFiles;
  const stop = new AbortController();
  const cancel = () => stop.abort();
  options.signal?.addEventListener("abort", cancel);
  if (options.signal?.aborted) {
    stop.abort();
  }

  const states: LocalEditState[] = targets.map(() => "unverified");
  let done = 0;
  let failure: { error: unknown } | undefined;
  const check = async (index: number) => {
    const { skillDir, meta } = targets[index];
    states[index] = await detectLocalEdits(
      skillDir,
      meta,
      token,
      (target, auth) => readRemote(target, auth, stop.signal),
      { strict: options.strict },
    );
    options.onProgress?.(++done, targets.length);
  };
  const runAll = async (indexes: number[]) => {
    let next = 0;
    const worker = async () => {
      while (next < indexes.length && !failure && !stop.signal.aborted) {
        try {
          await check(indexes[next++]);
        } catch (error) {
          failure ??= { error };
          stop.abort();
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(CHECK_CONCURRENCY, indexes.length) },
        worker,
      ),
    );
  };

  // 応答が止まった要求を待たず、取り消したらすぐに返す
  const cancelled = new Promise<never>((_, reject) =>
    options.signal?.addEventListener(
      "abort",
      () =>
        reject(
          Object.assign(new Error("Local edit check cancelled"), {
            name: "AbortError",
          }),
        ),
      { once: true },
    ),
  );
  const checkAll = async () => {
    const groups = new Map<string, number[]>();
    targets.forEach(({ meta }, index) => {
      const revision = meta.sourceRevision;
      const key =
        revision?.kind === "tree"
          ? `${revision.owner}/${revision.repo}@${revision.commitSha}`.toLowerCase()
          : "";
      groups.set(key, [...(groups.get(key) ?? []), index]);
    });
    const rest: number[] = [];
    for (const [key, indexes] of groups) {
      if (!key || indexes.length < SNAPSHOT_GROUP_SIZE) {
        rest.push(...indexes);
        continue;
      }
      if (failure || stop.signal.aborted) {
        break;
      }
      const revision = targets[indexes[0]].meta.sourceRevision!;
      try {
        await prime(
          revision.owner,
          revision.repo,
          revision.commitSha,
          token,
          stop.signal,
        );
      } catch (error) {
        if (isSourceUnreachableError(error)) {
          throw error;
        }
        // まとめて取れない場合はスキルごとに確認する
      }
      // tree は少数しか覚えないので、取得した group はすぐに確認する
      await runAll(indexes);
    }
    await runAll(rest);
    if (failure) {
      throw failure.error;
    }
    if (options.signal?.aborted) {
      throw Object.assign(new Error("Local edit check cancelled"), {
        name: "AbortError",
      });
    }
    return states;
  };

  try {
    return await Promise.race([checkAll(), cancelled]);
  } finally {
    options.signal?.removeEventListener("abort", cancel);
  }
}

/** 上書き先に同じ配布元のコピーがあるか */
export async function installTargetHoldsSource(
  rootDir: string,
  folderName: string,
  source: string,
): Promise<boolean> {
  return (await readInstallTargetMeta(rootDir, folderName, source)) !== null;
}

async function readInstallTargetMeta(
  rootDir: string,
  folderName: string,
  source: string,
): Promise<SkillMeta | null> {
  try {
    const meta = JSON.parse(
      await fs.promises.readFile(
        path.join(rootDir, folderName, ".skill-meta.json"),
        "utf8",
      ),
    ) as SkillMeta;
    return meta?.source?.toLowerCase() === source.toLowerCase() ? meta : null;
  } catch {
    return null;
  }
}

/**
 * これから同じ source のスキルを上書きする配置先を調べる。
 * 別 source やメタの無いフォルダは、インストーラー側の占有確認に任せる。
 */
export async function detectInstallTargetEdits(
  rootDir: string,
  folderName: string,
  source: string,
  token?: string,
  readRemote: typeof readSkillRemoteFiles = readSkillRemoteFiles,
): Promise<LocalEditState> {
  const meta = await readInstallTargetMeta(rootDir, folderName, source);
  return meta
    ? detectLocalEdits(
        path.join(rootDir, folderName),
        meta,
        token,
        readRemote,
      )
    : "clean";
}
