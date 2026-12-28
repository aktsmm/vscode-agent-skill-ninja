// バッチの結果から、持ち越す source と source ごとの再試行時刻を組み立てる。

import { isGitHubResponseError } from "./githubResponse";
import {
  createRateLimitResumeState,
  getSourceRetryTime,
  RATE_LIMIT_RESUME_FALLBACK_DELAY_MS,
  type RateLimitResumeState,
} from "./rateLimitResume";
import {
  getOwnerLimit,
  getSourceIndexUpdateRetryEntries,
  getSourceOwner,
  type SourceIndexUpdateBatchResult,
} from "./sourceIndexUpdateBatch";

export interface SourceResumeEntry {
  source: { id: string; url?: string };
}

/** 全体を止めた上限（SSO 拒否後の匿名上限は owner ごとなので含めない） */
export function findBatchRateLimit<TEntry, TValue>(
  result: Pick<SourceIndexUpdateBatchResult<TEntry, TValue>, "failures">,
): { entry: TEntry; error: unknown } | undefined {
  return result.failures.find(
    (failure) =>
      isGitHubResponseError(failure.error) &&
      failure.error.kind === "rate-limit" &&
      !getOwnerLimit(failure.error),
  );
}

export function buildResumeState<TEntry extends SourceResumeEntry, TValue>(
  batch: SourceIndexUpdateBatchResult<TEntry, TValue>,
  deferred: TEntry[],
  previous: RateLimitResumeState | undefined,
  options: {
    silent?: boolean;
    /** 前回からの持ち越しで、今回扱わなくても残す source */
    keepPrevious: (sourceId: string) => boolean;
    now?: Date;
  },
): RateLimitResumeState | undefined {
  const now = options.now ?? new Date();
  const toTime = (value: string | undefined) =>
    value && Number.isFinite(Date.parse(value))
      ? value
      : new Date(
          now.getTime() + RATE_LIMIT_RESUME_FALLBACK_DELAY_MS,
        ).toISOString();
  const rateLimit = findBatchRateLimit(batch);
  const retryAt: Record<string, string> = {};
  const limitedOwners = new Map<string, string>();
  for (const item of batch.deferredByOwner) {
    retryAt[item.entry.source.id] = toTime(item.retryAt);
    limitedOwners.set(item.owner, retryAt[item.entry.source.id]);
  }
  // 1 回の上限で溢れた同じ owner の分も、上限が解けるまで待つ
  for (const entry of deferred) {
    const time = limitedOwners.get(getSourceOwner(entry.source.url) ?? "");
    if (time) {
      retryAt[entry.source.id] = time;
    }
  }
  const stopped = rateLimit
    ? [...getSourceIndexUpdateRetryEntries(batch), ...deferred]
    : [];
  if (rateLimit && isGitHubResponseError(rateLimit.error)) {
    const resetAt = toTime(rateLimit.error.resetAt);
    for (const entry of stopped) {
      retryAt[entry.source.id] ??= resetAt;
    }
  }
  const newIds = [
    ...batch.deferredByOwner.map((item) => item.entry.source.id),
    ...stopped.map((entry) => entry.source.id),
    ...deferred.map((entry) => entry.source.id),
  ];

  const handled = new Set(
    [
      ...batch.succeeded,
      ...batch.failures.map((failure) => failure.entry),
      ...batch.skipped,
      ...batch.deferredByOwner.map((item) => item.entry),
      ...deferred,
    ].map((entry) => entry.source.id),
  );
  const carried = (previous?.sourceIds ?? []).filter(
    (id) => !handled.has(id) && options.keepPrevious(id),
  );
  for (const id of carried) {
    const time = getSourceRetryTime(previous!, id);
    if (time !== undefined && time > now.getTime()) {
      retryAt[id] = new Date(time).toISOString();
    }
  }

  const timed = Object.keys(retryAt).length > 0;
  return createRateLimitResumeState(
    [...newIds, ...carried],
    {
      reason: timed ? "rate-limit" : "deferred",
      retryAt: timed ? retryAt : undefined,
      quiet:
        options.silent ||
        (newIds.length === 0 && carried.length > 0 && previous?.quiet),
    },
    // 持ち越しだけなら期限を延ばさない
    newIds.length === 0 && previous ? new Date(previous.savedAt) : now,
  );
}

/** 手動の更新で owner ごとに持ち越した source を、記録へ足す */
export function addOwnerDeferrals(
  previous: RateLimitResumeState | undefined,
  items: Array<{ sourceId: string; retryAt?: string }>,
  now: Date = new Date(),
): RateLimitResumeState | undefined {
  if (items.length === 0) {
    return previous;
  }
  return buildResumeState(
    {
      value: undefined,
      succeeded: [],
      failures: [],
      skipped: [],
      deferredByOwner: items.map((item) => ({
        entry: { source: { id: item.sourceId } },
        owner: "",
        retryAt: item.retryAt,
      })),
    },
    [],
    previous,
    { keepPrevious: () => true, now },
  );
}
