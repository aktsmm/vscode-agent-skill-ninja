#!/usr/bin/env node

// SSO で拒否された資格情報を外して匿名で取り、匿名の上限に当たった失敗に
// SSO の補足を付ける範囲を固定する。要求は注入するので、実際の匿名枠は使わない。

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const util = require("node:util");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");

function load(name, mocks, clock) {
  const filename = path.join(root, "src", `${name}.ts`);
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) => (Object.hasOwn(mocks, id) ? mocks[id] : require(id)),
      URL,
      Date: clock,
      AbortController,
      setTimeout,
      clearTimeout,
      console: { warn: () => {}, log: () => {} },
    },
    { filename },
  );
  return module.exports;
}

let now = Date.parse("2026-12-27T00:00:00Z");
class Clock extends Date {
  static now() {
    return now;
  }
}

function reply(status, body = "", headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? null,
    },
    clone() {
      return this;
    },
    text: async () => body,
  };
}

const SSO_HEADERS = {
  "x-github-sso":
    "required; url=https://github.com/orgs/acme/sso?authorization_request=SECRET",
};
const RATE_HEADERS = {
  "x-ratelimit-remaining": "0",
  "x-ratelimit-limit": "60",
  "x-ratelimit-reset": String(Math.floor(now / 1000) + 3600),
};

/** token 付きは SSO 拒否、匿名は anonymous() の結果を返す */
function github(anonymous) {
  return async (_url, init) =>
    init.headers.Authorization === "token ghp_good"
      ? reply(200, "{}")
      : init.headers.Authorization
        ? reply(403, "Resource protected by organization SAML enforcement", SSO_HEADERS)
        : anonymous();
}

const limited = () => reply(403, "API rate limit exceeded", RATE_HEADERS);

function setup() {
  const response = load("githubResponse", {}, Clock);
  const fetch = load(
    "githubFetch",
    {
      "./githubAuth": {
        resolveGitHubTokenAfterFailure: async () => undefined,
      },
      "./githubUsage": { recordGitHubResponse: () => {} },
      "./githubResponse": response,
    },
    Clock,
  );
  // 短い名前は classic PAT とみなす（認可の query を使うのは classic だけ）
  const get = async (url, token, request) =>
    fetch.fetchGitHubWithOptionalAuthRetry(url, {
      accept: "application/json",
      token: token && (token.startsWith("gho_") ? token : `ghp_${token}`),
      request,
      retry: { maxAttempts: 1 },
    });
  const failure = async (url, token, request) => {
    const result = await get(url, token, request);
    return response.createGitHubResponseError(
      result,
      await result.text(),
      "test",
    );
  };
  return { response, fetch, get, failure };
}

const tree = "https://api.github.com/repos/acme/widgets/git/trees/main";
const other = "https://api.github.com/repos/other/tools/git/trees/main";

async function test(name, run) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

async function main() {
  await test("SSO then anonymous 403 keeps the SSO cause, also later", async () => {
    const env = setup();
    const first = await env.failure(tree, "bad", github(limited));
    // 拒否された本人の失敗は従来どおりの分類。匿名の上限も補足する
    assert.equal(first.kind, "sso-required");
    assert.equal(first.ssoCause.owner, "acme");
    assert.equal(first.ssoCause.anonymousLimitReached, true);
    // 次の要求は最初から匿名。上限の分類のまま SSO を補足する
    const later = await env.failure(tree, "bad", github(limited));
    assert.equal(later.kind, "rate-limit");
    assert.equal(later.ssoCause.owner, "acme");
    assert.equal(
      env.response.resolveSsoAuthorizationUrl(later, now),
      "https://github.com/orgs/acme/sso?authorization_request=SECRET",
    );
    assert.equal(later.request.authenticated, false);
    const line = env.response.formatGitHubFailureLogLine("acme-src", later);
    assert.match(line, /kind=rate-limit auth=anonymous remaining=0\/60 reset=/);
    assert.ok(!line.includes("SECRET") && !line.includes("bad"));
    assert.ok(!util.inspect(later).includes("SECRET"));
  });

  await test("an enterprise SSO url keeps the requested owner", async () => {
    const env = setup();
    const enterprise = async (_url, init) =>
      init.headers.Authorization
        ? reply(403, "Resource protected by organization SAML enforcement", {
            "x-github-sso":
              "required; url=https://github.com/enterprises/microsoftopensource/sso?authorization_request=SECRET",
          })
        : limited();
    const url =
      "https://api.github.com/repos/MicrosoftDocs/Agent-Skills/git/trees/main";
    await env.failure(url, "bad", enterprise);
    const later = await env.failure(url, "bad", enterprise);
    assert.equal(later.ssoCause.owner, "MicrosoftDocs");
    assert.equal(
      env.response.resolveSsoAuthorizationUrl(later, now),
      "https://github.com/enterprises/microsoftopensource/sso?authorization_request=SECRET",
    );
  });

  await test("a gh or OAuth token never gets the authorization query", async () => {
    const env = setup();
    const direct = await env.failure(tree, "gho_cli", github(limited));
    assert.equal(direct.kind, "sso-required");
    assert.equal(direct.ssoCredential, "session");
    assert.equal(
      env.response.resolveSsoAuthorizationUrl(direct, now),
      "https://github.com/orgs/acme/sso",
    );
    const later = await env.failure(tree, "gho_cli", github(limited));
    assert.equal(later.kind, "rate-limit");
    assert.equal(later.ssoCredential, "session");
    assert.equal(
      env.response.resolveSsoAuthorizationUrl(later, now),
      "https://github.com/orgs/acme/sso",
    );
    assert.ok(!util.inspect(later, { showHidden: true }).includes("SECRET"));
  });

  await test("another owner gets no SSO cause", async () => {
    const env = setup();
    await env.failure(tree, "bad", github(limited));
    const elsewhere = await env.failure(other, "bad", async () => limited());
    assert.equal(elsewhere.kind, "rate-limit");
    assert.equal(elsewhere.ssoCause, undefined);
  });

  await test("another credential gets no SSO cause", async () => {
    const env = setup();
    await env.failure(tree, "bad", github(limited));
    const changed = await env.failure(tree, "new", async () => limited());
    assert.equal(changed.ssoCause, undefined);
    const none = await env.failure(tree, undefined, async () => limited());
    assert.equal(none.ssoCause, undefined);
  });

  await test("credential reset drops the SSO cause", async () => {
    const env = setup();
    await env.failure(tree, "bad", github(limited));
    env.fetch.resetGitHubSsoCauses();
    const after = await env.failure(tree, "bad", async () => limited());
    assert.equal(after.ssoCause, undefined);
  });

  await test("the SSO cause and URL expire", async () => {
    const env = setup();
    await env.failure(tree, "bad", github(limited));
    const later = await env.failure(tree, "bad", github(limited));
    now += 61 * 60 * 1000;
    assert.equal(
      env.response.resolveSsoAuthorizationUrl(later, now),
      "https://github.com/orgs/acme/sso",
    );
    const expired = await env.failure(tree, "bad", github(limited));
    assert.equal(expired.ssoCause, undefined);
    now -= 61 * 60 * 1000;
  });

  await test("a successful authorized request clears the cause", async () => {
    const env = setup();
    await env.failure(tree, "good-later", github(limited));
    env.fetch.resetGitHubSsoCache();
    const ok = await env.get(tree, "good-later", async () => reply(200));
    assert.equal(ok.status, 200);
    env.fetch.resetGitHubSsoCache();
    const after = await env.failure(tree, "good-later", async () => limited());
    assert.equal(after.ssoCause, undefined);
  });

  await test("classic PAT rejection is not mixed into SSO", async () => {
    const env = setup();
    const forbidden = async (_url, init) =>
      init.headers.Authorization
        ? reply(403, "forbids access via a personal access tokens (classic)")
        : limited();
    const first = await env.failure(tree, "pat", forbidden);
    assert.equal(first.kind, "classic-pat-forbidden");
    assert.equal(first.ssoCause, undefined);
    const later = await env.failure(tree, "pat", forbidden);
    assert.equal(later.kind, "rate-limit");
    assert.equal(later.ssoCause, undefined);
  });

  await test("an anonymous success or 404 adds nothing", async () => {
    const env = setup();
    const missing = await env.failure(tree, "bad", github(() => reply(404)));
    assert.equal(missing.kind, "not-found");
    assert.equal(missing.ssoCause, undefined);
    assert.equal(missing.request.repository, "acme/widgets");
  });

  await test("the rethrown revision error keeps the SSO cause", async () => {
    const env = setup();
    const updates = load(
      "skillUpdates",
      {
        "./githubFetch": env.fetch,
        "./githubResponse": env.response,
      },
      Clock,
    );
    const resolve = updates.createSkillRevisionResolver(
      "ghp_bad",
      undefined,
      (url, options) =>
        env.fetch.fetchGitHubWithOptionalAuthRetry(url, {
          ...options,
          request: github(limited),
          retry: { maxAttempts: 1 },
        }),
    );
    const error = await resolve({
      owner: "acme",
      repo: "widgets",
      branch: "main",
      remotePath: "skills/demo",
    }).then(
      () => assert.fail("must reject"),
      (failure) => failure,
    );
    // 拒否された本人の失敗（token 付き）。匿名の上限は補足で持つ
    assert.equal(error.kind, "sso-required");
    assert.equal(error.ssoCause.owner, "acme");
    assert.equal(error.ssoCause.anonymousLimitReached, true);
    assert.equal(error.request.authenticated, true);
    assert.ok(env.response.resolveSsoAuthorizationUrl(error, now));
    assert.ok(!util.inspect(error).includes("SECRET"));
  });

  await test("automatic notices are once a day per cause", async () => {
    const env = setup();
    const notices = load(
      "failureNotices",
      { "./githubResponse": env.response },
      Clock,
    );
    await env.failure(tree, "bad", github(limited));
    const error = await env.failure(tree, "bad", github(limited));
    const key = notices.getFailureNoticeKey(error);
    assert.equal(key, "sso:acme");
    const first = notices.claimDailyNotice(undefined, key, "2026-12-27");
    assert.equal(first.notify, true);
    assert.equal(
      notices.claimDailyNotice(first.days, key, "2026-12-27").notify,
      false,
    );
    assert.equal(
      notices.claimDailyNotice(first.days, "github:rate-limit", "2026-12-27")
        .notify,
      true,
    );
    assert.equal(
      notices.claimDailyNotice(first.days, key, "2026-12-28").notify,
      true,
    );
  });
}

main();
