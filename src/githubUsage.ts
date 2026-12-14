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
let since = new Date().toISOString();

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
  const nextRemaining = readNumberHeader(
    response.headers,
    "x-ratelimit-remaining",
  );
  if (nextRemaining !== undefined) {
    remaining = nextRemaining;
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
  remaining = undefined;
  limit = undefined;
  resetAt = undefined;
  since = new Date().toISOString();
}

/**
 * 残り枠が少ないとき true。一括操作が枠を 0 まで使い切らず、他のツールの分を残して止まるために使う。
 * リセット時刻を過ぎていれば、古い残り回数は判断に使わない。
 */
export function isGitHubQuotaLow(now: number = Date.now()): boolean {
  if (remaining === undefined || limit === undefined) {
    return false;
  }
  if (resetAt !== undefined && Date.parse(resetAt) <= now) {
    return false;
  }
  return remaining <= Math.max(10, Math.floor(limit * 0.01));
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
