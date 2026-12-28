// GitHub API の消費量をプロセス内で数える。どの操作が枠を使っているかを後から確認するための診断用。

export type GitHubUsageCategory =
  | "contents"
  | "trees"
  | "commits"
  | "repos"
  | "search"
  | "other"
  | "raw";

export interface GitHubUsageSnapshot {
  /** raw.githubusercontent.com を除く、REST API への応答数 */
  apiCalls: number;
  /** 304 Not Modified など、枠を消費しない応答 */
  notModified: number;
  byCategory: Record<GitHubUsageCategory, number>;
  /** 最後に見た x-ratelimit-* の値。トークンが切り替わると別の枠を指す */
  remaining?: number;
  limit?: number;
  resetAt?: string;
  since: string;
}

const CATEGORIES: GitHubUsageCategory[] = [
  "contents",
  "trees",
  "commits",
  "repos",
  "search",
  "other",
  "raw",
];

function createCounts(): Record<GitHubUsageCategory, number> {
  return Object.fromEntries(
    CATEGORIES.map((category) => [category, 0]),
  ) as Record<GitHubUsageCategory, number>;
}

let apiCalls = 0;
let notModified = 0;
let byCategory = createCounts();
let remaining: number | undefined;
let limit: number | undefined;
let resetAt: string | undefined;
let quotaObservedAt = 0;
/** 認証ありの枠を見たら、匿名（SSO 拒否後など）の枠で一括操作を止めない */
let authenticatedQuotaSeen = false;
/** git の代替がある間は、残り 0 でも止めない（守る枠が無く、公開 repo は読める） */
let apiFallbackAvailable = false;

export function setGitHubApiFallbackAvailable(available: boolean): void {
  apiFallbackAvailable = available;
}
let since = new Date().toISOString();

const QUOTA_OBSERVATION_TTL_MS = 5 * 60 * 1000;
/**
 * 残り回数は最後に使った認証の枠を指す。認証が変わったら、前の枠の値で
 * 一括操作を止めないよう、残り回数だけを捨てる（呼び出し数の集計は残す）。
 */
export function resetGitHubQuota(): void {
  remaining = undefined;
  limit = undefined;
  resetAt = undefined;
  quotaObservedAt = 0;
  authenticatedQuotaSeen = false;
}

export function classifyGitHubUsageUrl(
  url: string,
): GitHubUsageCategory | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.host === "raw.githubusercontent.com") {
    return "raw";
  }
  if (parsed.host !== "api.github.com") {
    return undefined;
  }
  const path = parsed.pathname;
  if (path.startsWith("/search/")) {
    return "search";
  }
  if (/^\/repos\/[^/]+\/[^/]+\/contents(\/|$)/.test(path)) {
    return "contents";
  }
  if (/^\/repos\/[^/]+\/[^/]+\/git\/trees\//.test(path)) {
    return "trees";
  }
  if (/^\/repos\/[^/]+\/[^/]+\/(commits|compare)(\/|$)/.test(path)) {
    return "commits";
  }
  if (/^\/repos\/[^/]+\/[^/]+\/?$/.test(path)) {
    return "repos";
  }
  return "other";
}

function readNumberHeader(
  headers: Pick<Response, "headers">["headers"] | undefined,
  name: string,
): number | undefined {
  if (typeof headers?.get !== "function") {
    return undefined;
  }
  const raw = headers.get(name);
  if (raw === null || raw === undefined || raw === "") {
    return undefined;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

export function recordGitHubResponse(
  url: string,
  response: Pick<Response, "status" | "headers">,
  authenticated?: boolean,
): void {
  const category = classifyGitHubUsageUrl(url);
  if (!category) {
    return;
  }
  byCategory[category] += 1;
  if (category === "raw") {
    return;
  }

  apiCalls += 1;
  if (response.status === 304) {
    notModified += 1;
  }
  if (authenticated === false && authenticatedQuotaSeen) {
    return;
  }
  const nextRemaining = readNumberHeader(
    response.headers,
    "x-ratelimit-remaining",
  );
  if (nextRemaining !== undefined) {
    authenticatedQuotaSeen ||= authenticated === true;
    remaining = nextRemaining;
    quotaObservedAt = Date.now();
    limit = readNumberHeader(response.headers, "x-ratelimit-limit") ?? limit;
    const reset = readNumberHeader(response.headers, "x-ratelimit-reset");
    if (reset !== undefined && reset > 0) {
      resetAt = new Date(reset * 1000).toISOString();
    }
  }
}

export function getGitHubUsageSnapshot(): GitHubUsageSnapshot {
  return {
    apiCalls,
    notModified,
    byCategory: { ...byCategory },
    remaining,
    limit,
    resetAt,
    since,
  };
}

export function resetGitHubUsage(): void {
  apiCalls = 0;
  notModified = 0;
  byCategory = createCounts();
  resetGitHubQuota();
  since = new Date().toISOString();
}

/**
 * 残り枠が少ないとき true。一括操作が枠を 0 まで使い切らず、他のツールの分を残して止まるために使う。
 * 止まっている間は新しい応答が来ず値が更新されないので、観測から一定時間たった値は使わない
 * （次の 1 回が通り、その応答で値が更新される）。リセット時刻を過ぎた値も使わない。
 */
export function isGitHubQuotaLow(now: number = Date.now()): boolean {
  if (remaining === undefined || limit === undefined) {
    return false;
  }
  if (now - quotaObservedAt > QUOTA_OBSERVATION_TTL_MS) {
    return false;
  }
  if (resetAt !== undefined && Date.parse(resetAt) <= now) {
    return false;
  }
  if (remaining === 0 && apiFallbackAvailable) {
    return false;
  }
  return remaining <= Math.max(10, Math.floor(limit * 0.01));
}

/** 観測した枠がまだリセットされていないとき、そのリセット時刻（ISO）を返す */
export function getGitHubQuotaResetAt(
  now: number = Date.now(),
): string | undefined {
  if (resetAt === undefined || Date.parse(resetAt) <= now) {
    return undefined;
  }
  return resetAt;
}

/** Skill State など診断出力向けの 1 行 */
export function formatGitHubUsageSummary(
  snapshot: GitHubUsageSnapshot = getGitHubUsageSnapshot(),
): string {
  const parts = CATEGORIES.filter(
    (category) => category !== "raw" && snapshot.byCategory[category] > 0,
  ).map((category) => `${category}=${snapshot.byCategory[category]}`);
  const quota =
    snapshot.remaining !== undefined && snapshot.limit !== undefined
      ? `, remaining ${snapshot.remaining}/${snapshot.limit}${
          snapshot.resetAt ? ` (resets ${snapshot.resetAt})` : ""
        }`
      : "";
  return `${snapshot.apiCalls} API calls${
    parts.length > 0 ? ` (${parts.join(", ")})` : ""
  }, raw=${snapshot.byCategory.raw}${quota}`;
}
