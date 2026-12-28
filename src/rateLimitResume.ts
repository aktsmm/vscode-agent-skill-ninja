// GitHub の rate limit や 1 回あたりの更新上限で持ち越した source index 更新を、
// あとで再開するための state。
//
// 共有ディレクトリではなく自拡張の globalState に置く。共有ディレクトリは
// 別拡張との契約面なので、こちらの再試行都合でファイルを増やさない。

/** rate-limit は reset 待ちが要る。deferred は 1 回あたりの上限で溢れただけなのですぐ再開してよい */
export type SourceIndexResumeReason = "rate-limit" | "deferred";

export interface RateLimitResumeState {
  sourceIds: string[];
  reason: SourceIndexResumeReason;
  resetAt?: string;
  /** source ごとの再試行時刻。載っていない source はすぐ再開してよい */
  retryAt?: Record<string, string>;
  savedAt: string;
  /** 通知を出さない持ち越し中に rate limit へ当たった。再開も通知しない */
  quiet?: boolean;
}

// 共有マニフェストの entry 上限と揃え、持ち越し先で取りこぼさない
const MAX_RESUME_SOURCE_IDS = 500;
// reset 時刻が取れないときに再開してよいと見なすまでの待ち時間
export const RATE_LIMIT_RESUME_FALLBACK_DELAY_MS = 60 * 60 * 1000;
// 古すぎる resume state を無限に持ち越さない
export const RATE_LIMIT_RESUME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeReason(value: unknown): SourceIndexResumeReason {
  return value === "deferred" ? "deferred" : "rate-limit";
}

export function createRateLimitResumeState(
  sourceIds: readonly string[],
  options: {
    reason: SourceIndexResumeReason;
    resetAt?: string;
    retryAt?: Record<string, string>;
    quiet?: boolean;
  },
  now: Date = new Date(),
): RateLimitResumeState | undefined {
  const uniqueIds = Array.from(
    new Set(sourceIds.filter((id) => typeof id === "string" && id.length > 0)),
  ).slice(0, MAX_RESUME_SOURCE_IDS);

  if (uniqueIds.length === 0) {
    return undefined;
  }

  const retryAt = options.retryAt
    ? pickRetryTimes(options.retryAt, uniqueIds)
    : undefined;
  const earliest = retryAt
    ? Object.values(retryAt).sort(
        (left, right) => Date.parse(left) - Date.parse(right),
      )[0]
    : undefined;
  const resetAt = options.resetAt ?? earliest;

  return {
    sourceIds: uniqueIds,
    reason: options.reason,
    resetAt: Number.isFinite(Date.parse(resetAt ?? "")) ? resetAt : undefined,
    ...(retryAt ? { retryAt } : {}),
    savedAt: now.toISOString(),
    ...(options.quiet ? { quiet: true } : {}),
  };
}

function pickRetryTimes(
  raw: unknown,
  sourceIds: readonly string[],
): Record<string, string> {
  const times: Record<string, string> = {};
  if (!raw || typeof raw !== "object") {
    return times;
  }
  for (const id of sourceIds) {
    const value = (raw as Record<string, unknown>)[id];
    if (
      Object.hasOwn(raw, id) &&
      typeof value === "string" &&
      Number.isFinite(Date.parse(value))
    ) {
      times[id] = value;
    }
  }
  return times;
}

export function normalizeRateLimitResumeState(
  raw: unknown,
): RateLimitResumeState | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }

  const candidate = raw as Partial<RateLimitResumeState>;
  if (!Array.isArray(candidate.sourceIds)) {
    return undefined;
  }

  const sourceIds = candidate.sourceIds
    .filter((id): id is string => typeof id === "string" && id.length > 0)
    .slice(0, MAX_RESUME_SOURCE_IDS);
  if (sourceIds.length === 0) {
    return undefined;
  }

  const savedAt =
    typeof candidate.savedAt === "string" &&
    Number.isFinite(Date.parse(candidate.savedAt))
      ? candidate.savedAt
      : undefined;
  if (!savedAt) {
    return undefined;
  }

  return {
    sourceIds,
    reason: normalizeReason(candidate.reason),
    resetAt:
      typeof candidate.resetAt === "string" &&
      Number.isFinite(Date.parse(candidate.resetAt))
        ? candidate.resetAt
        : undefined,
    ...(candidate.retryAt
      ? { retryAt: pickRetryTimes(candidate.retryAt, sourceIds) }
      : {}),
    savedAt,
    ...(candidate.quiet === true ? { quiet: true } : {}),
  };
}

/**
 * source ごとの再試行時刻。undefined はすぐ再開してよい。
 * retryAt の無い以前の記録は、全体の reset 時刻を使う
 */
export function getSourceRetryTime(
  state: RateLimitResumeState,
  sourceId: string,
): number | undefined {
  if (state.retryAt) {
    const value = state.retryAt[sourceId];
    return value ? Date.parse(value) : undefined;
  }
  if (state.reason === "deferred") {
    return undefined;
  }
  return state.resetAt
    ? Date.parse(state.resetAt)
    : Date.parse(state.savedAt) + RATE_LIMIT_RESUME_FALLBACK_DELAY_MS;
}

export function getDueSourceIds(
  state: RateLimitResumeState,
  now: Date = new Date(),
): string[] {
  return state.sourceIds.filter((id) => {
    const time = getSourceRetryTime(state, id);
    return time === undefined || now.getTime() >= time;
  });
}

/** まだ来ていない再試行時刻のうち最も早いもの */
export function getNextRetryTime(
  state: RateLimitResumeState,
  now: Date = new Date(),
): number | undefined {
  const times = state.sourceIds
    .map((id) => getSourceRetryTime(state, id))
    .filter((time): time is number => time !== undefined);
  const future = times.filter((time) => time > now.getTime());
  if (future.length > 0) {
    return Math.min(...future);
  }
  return times.length > 0 ? Math.max(...times) : undefined;
}

export function isRateLimitResumeExpired(
  state: RateLimitResumeState,
  now: Date = new Date(),
): boolean {
  return (
    now.getTime() - Date.parse(state.savedAt) > RATE_LIMIT_RESUME_MAX_AGE_MS
  );
}

/**
 * 起動時の自動再開は never なら行わない。上限で持ち越した分は通知せずに進める。
 */
export function decideResumeRun(
  state: RateLimitResumeState,
  options: { mode: "always" | "prompt" | "never"; manual?: boolean },
): "skip" | "silent" | "notify" {
  if (options.manual) {
    return "notify";
  }
  if (options.mode === "never") {
    return "skip";
  }
  return state.reason === "deferred" || state.quiet ? "silent" : "notify";
}

export function shouldResumeRateLimitedUpdate(
  state: RateLimitResumeState | undefined,
  now: Date = new Date(),
): boolean {
  if (!state || isRateLimitResumeExpired(state, now)) {
    return false;
  }
  return getDueSourceIds(state, now).length > 0;
}
