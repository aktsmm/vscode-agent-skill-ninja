#!/usr/bin/env node
// GitHub API 使用量カウンターの分類・集計・表示を固定する。

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const moduleExports = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(path.join(__dirname, "../src/githubUsage.ts"), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  { exports: moduleExports, URL, Date, Number, Object, Math },
);
const {
  classifyGitHubUsageUrl,
  recordGitHubResponse,
  getGitHubUsageSnapshot,
  resetGitHubUsage,
  formatGitHubUsageSummary,
  isGitHubQuotaLow,
  getGitHubQuotaResetAt,
  resetGitHubQuota,
} = moduleExports;

const api = "https://api.github.com/repos/o/r";
for (const [url, expected] of [
  [`${api}/contents/skills/a?ref=main`, "contents"],
  [`${api}/git/trees/${"a".repeat(40)}?recursive=1`, "trees"],
  [`${api}/commits/main`, "commits"],
  [`${api}/compare/a...b`, "commits"],
  [api, "repos"],
  ["https://api.github.com/search/code?q=x", "search"],
  ["https://api.github.com/user", "other"],
  ["https://raw.githubusercontent.com/o/r/main/SKILL.md", "raw"],
  ["https://example.com/x", undefined],
  ["not a url", undefined],
]) {
  assert.equal(classifyGitHubUsageUrl(url), expected, url);
}

resetGitHubUsage();
const headers = (values) => ({
  get: (name) => values[name.toLowerCase()] ?? null,
});
recordGitHubResponse(`${api}/contents/a`, {
  status: 200,
  headers: headers({
    "x-ratelimit-remaining": "4990",
    "x-ratelimit-limit": "5000",
    "x-ratelimit-reset": "1797233736",
  }),
});
recordGitHubResponse(`${api}/git/trees/x?recursive=1`, {
  status: 304,
  headers: headers({ "x-ratelimit-remaining": "4990" }),
});
recordGitHubResponse("https://raw.githubusercontent.com/o/r/main/a", {
  status: 200,
  headers: headers({}),
});
// ヘッダーを持たない応答でも落とさない
recordGitHubResponse(`${api}/commits/main`, { status: 200 });

const snapshot = getGitHubUsageSnapshot();
assert.equal(snapshot.apiCalls, 3, "raw downloads are not API calls");
assert.equal(snapshot.notModified, 1);
assert.equal(snapshot.byCategory.contents, 1);
assert.equal(snapshot.byCategory.trees, 1);
assert.equal(snapshot.byCategory.commits, 1);
assert.equal(snapshot.byCategory.raw, 1);
assert.equal(snapshot.remaining, 4990);
assert.equal(snapshot.limit, 5000);
assert.equal(snapshot.resetAt, "2026-12-14T07:35:36.000Z");

const summary = formatGitHubUsageSummary();
assert.match(summary, /^3 API calls \(contents=1, trees=1, commits=1\), raw=1/);
assert.match(summary, /remaining 4990\/5000/);

resetGitHubUsage();
assert.equal(getGitHubUsageSnapshot().apiCalls, 0);
assert.equal(getGitHubUsageSnapshot().remaining, undefined);

// 残り枠の判定: 上限の 1%（最低 10）以下で true、リセット後と未観測は false
assert.equal(isGitHubQuotaLow(), false, "unobserved quota is not low");
const quota = (remainingValue, limitValue, resetSeconds) =>
  recordGitHubResponse(`${api}/contents/a`, {
    status: 200,
    headers: headers({
      "x-ratelimit-remaining": String(remainingValue),
      "x-ratelimit-limit": String(limitValue),
      "x-ratelimit-reset": String(resetSeconds),
    }),
  });
const future = Math.floor(Date.now() / 1000) + 3600;
quota(51, 5000, future);
assert.equal(isGitHubQuotaLow(), false);
quota(50, 5000, future);
assert.equal(isGitHubQuotaLow(), true);
assert.equal(
  isGitHubQuotaLow(Date.now() + 6 * 60 * 1000),
  false,
  "an old observation must not block forever; the next request refreshes it",
);
resetGitHubQuota();
assert.equal(isGitHubQuotaLow(), false, "a changed credential drops the old quota");
assert.equal(getGitHubUsageSnapshot().remaining, undefined);
// 認証付きの枠を見た後は、SSO 拒否で匿名に切り替えた枠を判定に使わない
const observe = (remainingValue, limitValue, authenticated) =>
  recordGitHubResponse(
    `${api}/contents/a`,
    {
      status: 200,
      headers: headers({
        "x-ratelimit-remaining": String(remainingValue),
        "x-ratelimit-limit": String(limitValue),
        "x-ratelimit-reset": String(future),
      }),
    },
    authenticated,
  );
observe(4000, 5000, true);
observe(0, 60, false);
assert.equal(isGitHubQuotaLow(), false, "an anonymous count must not block");
resetGitHubQuota();
observe(0, 60, false);
assert.equal(isGitHubQuotaLow(), true, "without a credential it still counts");
resetGitHubQuota();
quota(10, 60, future);
assert.equal(isGitHubQuotaLow(), true, "the unauthenticated limit keeps a floor");
quota(11, 60, future);
assert.equal(isGitHubQuotaLow(), false);
quota(1, 5000, Math.floor(Date.now() / 1000) - 10);
assert.equal(isGitHubQuotaLow(), false, "a passed reset makes the old count stale");
assert.equal(getGitHubQuotaResetAt(), undefined, "a passed reset is not shown");
resetGitHubUsage();
assert.equal(getGitHubQuotaResetAt(), undefined, "nothing observed yet");
quota(500, 5000, future);
assert.equal(
  getGitHubQuotaResetAt(),
  new Date(future * 1000).toISOString(),
  "the pending reset time is exposed for stop messages",
);
resetGitHubUsage();

console.log("PASS github usage counter");
