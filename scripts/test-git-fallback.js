#!/usr/bin/env node

// API が使えないときの git 代替。ローカルの fixture repo と HTTP サーバーだけを使い、
// GitHub には接続しない。

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const ts = require("typescript");

require.extensions[".ts"] = function compileTypeScript(module, filename) {
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: filename,
    }).outputText,
    filename,
  );
};
const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === "./githubAuth") {
    return { resolveGitHubTokenAfterFailure: async () => undefined };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const src = path.join(__dirname, "..", "src");
const { createGitApiFallback, parseApiUrl } = require(
  path.join(src, "gitFallback.ts"),
);
const githubFetch = require(path.join(src, "githubFetch.ts"));
const updates = require(path.join(src, "skillUpdates.ts"));

const base = fs.mkdtempSync(path.join(os.tmpdir(), "sn-git-test-"));
const bare = path.join(base, "widgets.git");
const work = path.join(base, "tmp");
fs.mkdirSync(work);
// 利用者の設定が git の操作に混ざらないよう、fixture 作成も専用の HOME で行う
const fixtureEnv = {
  ...process.env,
  HOME: base,
  USERPROFILE: base,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
};

function git(args, input) {
  return execFileSync("git", ["--git-dir", bare, ...args], {
    cwd: base,
    env: fixtureEnv,
    input,
    encoding: "utf8",
  }).trim();
}

function commit(files, message, parent) {
  git(["read-tree", "--empty"]);
  for (const [mode, filePath, content] of files) {
    const sha =
      mode === "160000"
        ? "1".repeat(40)
        : git(["hash-object", "-w", "--stdin"], content);
    git(["update-index", "--add", "--cacheinfo", `${mode},${sha},${filePath}`]);
  }
  const tree = git(["write-tree"]);
  return git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]);
}

const FILES = [
  ["100644", "skills/a/SKILL.md", "---\nname: a\n---\n"],
  ["100644", "skills/a/references/x.md", "x\n"],
  ["100644", "skills/b/SKILL.md", "b\n"],
  ["100755", "run.sh", "#!/bin/sh\n"],
  ["120000", "link", "skills/a"],
  ["160000", "vendor/sub"],
];

fs.mkdirSync(bare);
execFileSync("git", ["init", "--bare", "--quiet", "--initial-branch=main", bare], {
  env: fixtureEnv,
});
git(["config", "uploadpack.allowFilter", "true"]);
git(["config", "uploadpack.allowAnySHA1InWant", "true"]);
const first = commit(FILES, "first");
const second = commit(
  [["100644", "skills/a/SKILL.md", "---\nname: a\n---\nv2\n"], ...FILES.slice(1)],
  "second",
  first,
);
git(["update-ref", "refs/heads/main", second]);

function page(id = 123, nwo = "acme/widgets") {
  return `<head><meta name="octolytics-dimension-repository_id" content="${id}" /><meta name="octolytics-dimension-repository_nwo" content="${nwo}" /></head>`;
}

function fakeFetch(options = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://raw.githubusercontent.com/")) {
      return new Response("skills/a");
    }
    return options.pageStatus
      ? new Response("", { status: options.pageStatus })
      : new Response(page(options.id));
  };
  return { fetch, calls };
}

function fallback(overrides = {}) {
  const logs = [];
  const run = createGitApiFallback({
    fetch: fakeFetch().fetch,
    tmpDir: work,
    remoteUrl: () => pathToFileURL(bare).href,
    allowProtocol: "file",
    log: (line) => logs.push(line),
    ...overrides,
  });
  return { run, logs };
}

const API = "https://api.github.com/repos/acme/widgets";
const limited = () =>
  new Response('{"message":"API rate limit exceeded"}', {
    status: 403,
    headers: { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "60" },
  });

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

async function main() {
  await test("trees have the API shape, including symlinks and submodules", async () => {
    const { run, logs } = fallback();
    const body = await (await run(`${API}/git/trees/main?recursive=1`)).json();
    assert.equal(body.truncated, false);
    assert.equal(body.sha, git(["rev-parse", "main^{tree}"]));
    const expected = git(["ls-tree", "-r", "-t", "main"])
      .split("\n")
      .map((line) => {
        const [meta, filePath] = line.split("\t");
        const [mode, type, sha] = meta.split(" ");
        return { path: filePath, mode, type, sha };
      });
    assert.deepEqual(body.tree, expected);
    const by = Object.fromEntries(body.tree.map((e) => [e.path, e]));
    assert.equal(by.link.mode, "120000");
    assert.equal(by["vendor/sub"].type, "commit");
    assert.equal(by["skills/a"].mode, "040000");
    assert.ok(logs.some((line) => line.includes("anonymous git")));

    const listing = await (await run(`${API}/contents/skills/a?ref=main`)).json();
    assert.deepEqual(
      listing.map((e) => [e.name, e.type, e.download_url]),
      [
        [
          "SKILL.md",
          "file",
          `https://raw.githubusercontent.com/acme/widgets/${second}/skills/a/SKILL.md`,
        ],
        ["references", "dir", null],
      ],
    );
    const link = await (await run(`${API}/contents/link?ref=main`)).json();
    assert.deepEqual(link, { type: "symlink", path: "link", target: "skills/a" });
    assert.equal((await run(`${API}/contents/none?ref=main`)).status, 404);
    assert.equal((await run(`${API}/git/trees/nope?recursive=1`)).status, 404);
    const repository = await (await run(API)).json();
    assert.deepEqual(
      [repository.id, repository.full_name, repository.default_branch],
      [123, "acme/widgets", "main"],
    );
  });

  await test("revision resolution and old-tree comparison work while the API is limited", async () => {
    const { run } = fallback();
    githubFetch.setGitHubApiFallback(run);
    try {
      const request = (url, options) =>
        githubFetch.fetchGitHubWithOptionalAuthRetry(url, {
          ...options,
          request: async () => limited(),
          retry: { maxAttempts: 1 },
        });
      updates.clearSkillSnapshotCache();
      const resolve = updates.createSkillRevisionResolver(
        undefined,
        undefined,
        request,
      );
      const revision = await resolve({
        owner: "acme",
        repo: "widgets",
        branch: "main",
        remotePath: "skills/a",
      });
      assert.equal(revision.commitSha, second);
      assert.equal(revision.contentSha, git(["rev-parse", "main:skills/a"]));
      assert.ok(
        updates.listSnapshotDirectory("acme", "widgets", second, "skills/a"),
      );
      // 以前の版は木の SHA で取る
      updates.clearSkillSnapshotCache();
      const old = await updates.readSkillRemoteFiles(
        {
          ...revision,
          commitSha: first,
          contentSha: git(["rev-parse", `${first}:skills/a`]),
        },
        undefined,
        undefined,
        request,
      );
      assert.equal(old.files.get("SKILL.md"), git(["rev-parse", `${first}:skills/a/SKILL.md`]));
      assert.ok(old.files.has("references/x.md"));
    } finally {
      githubFetch.setGitHubApiFallback(undefined);
    }
  });

  await test("only SSO and rate-limit failures of API GETs reach the fallback", async () => {
    const asked = [];
    githubFetch.setGitHubApiFallback(async (url) => {
      asked.push(url);
      return undefined;
    });
    try {
      const call = (url, reply, method) =>
        githubFetch.fetchGitHubWithOptionalAuthRetry(url, {
          accept: "application/json",
          method,
          request: async () => reply(),
          retry: { maxAttempts: 1 },
        });
      const sso = () =>
        new Response("Resource protected by organization SAML enforcement", {
          status: 403,
        });
      await call(`${API}/git/trees/main`, () => new Response("{}"));
      await call(`${API}/git/trees/main`, () => new Response("", { status: 404 }));
      await call(
        `${API}/git/trees/main`,
        () =>
          new Response('{"message":"Not Found"}', {
            status: 404,
            headers: { "x-ratelimit-remaining": "0" },
          }),
      );
      await call("https://raw.githubusercontent.com/acme/widgets/main/a", limited);
      await call(`${API}/git/trees/main`, limited, "HEAD");
      assert.deepEqual(asked, []);
      const returned = await call(`${API}/git/trees/main`, limited);
      assert.equal(returned.status, 403, "no replacement keeps the original failure");
      await call(`${API}/commits/main`, sso);
      assert.equal(asked.length, 2);
    } finally {
      githubFetch.setGitHubApiFallback(undefined);
    }
  });

  await test("history URLs and option-like values are not handled", async () => {
    for (const url of [
      `${API}/compare/${first}...main`,
      `${API}/commits?sha=main&path=a`,
      `${API}/commits/${first}?per_page=100&page=1`,
      "https://api.github.com/search/code?q=x",
      "https://api.github.com/repos/-acme/widgets",
      `${API}/git/trees/${encodeURIComponent("--upload-pack=x")}`,
      `${API}/commits/${encodeURIComponent("a b")}`,
      `${API}/contents/a?ref=${encodeURIComponent("main:x")}`,
      "https://evil.example/repos/acme/widgets",
    ]) {
      assert.equal(parseApiUrl(url), undefined, url);
    }
    assert.equal(
      parseApiUrl(`${API}/commits/${encodeURIComponent("release/1.0")}`).request.ref,
      "release/1.0",
    );
  });

  await test("a changed repository ID is not used, an unreadable page neither", async () => {
    const changed = fallback({ expectedRepoId: () => 999 });
    assert.equal(await changed.run(`${API}/git/trees/main?recursive=1`), undefined);
    // 走査はメタデータの ID で API と同じように止める
    assert.equal((await (await changed.run(API)).json()).id, 123);
    const privateRepo = fallback({
      fetch: fakeFetch({ pageStatus: 404 }).fetch,
      gitPath: () => "must-not-run",
    });
    assert.equal(await privateRepo.run(`${API}/git/trees/main`), undefined);
    assert.ok(privateRepo.logs.every((line) => !line.includes("not available")));
  });

  await test("a repository replaced while cached is refused", async () => {
    let id = 123;
    const fetch = async () => new Response(page(id));
    const { run, logs } = fallback({ fetch, expectedRepoId: () => 123 });
    assert.equal((await run(API)).status, 200);
    // ID を覚えている間に、同じ名前の別 repository になった
    id = 999;
    assert.equal(await run(`${API}/git/trees/main?recursive=1`), undefined);
    assert.ok(logs.some((line) => line.includes("repository id changed")));
  });

  await test("a repository replaced after its tree was cached is refused", async () => {
    let id = 123;
    const fetch = async () => new Response(page(id));
    const { run } = fallback({ fetch });
    assert.equal((await run(`${API}/git/trees/main?recursive=1`)).status, 200);
    id = 999;
    assert.equal(await run(`${API}/git/trees/main?recursive=1`), undefined);
  });

  await test("a missing git keeps the original failure", async () => {
    let missing = 0;
    const { run } = fallback({
      gitPath: () => path.join(base, "no-such-git"),
      onGitMissing: () => (missing += 1),
    });
    assert.equal(await run(`${API}/git/trees/main`), undefined);
    assert.equal(missing, 1);
  });

  await test("credentials, rewrites and git environment variables are ignored", async () => {
    const home = path.join(base, "user-home");
    fs.mkdirSync(home);
    const authorizations = [];
    const server = http.createServer((request, response) => {
      authorizations.push(request.headers.authorization);
      response.writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' });
      response.end();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${server.address().port}/acme/widgets.git`;
    fs.writeFileSync(
      path.join(home, ".gitconfig"),
      `[credential]\n\thelper = "!f() { echo username=u; echo password=SECRET; }; f"\n[http]\n\textraHeader = Authorization: Basic U0VDUkVU\n[url "http://127.0.0.1:1/"]\n\tinsteadOf = ${pathToFileURL(bare).href}\n`,
    );
    const userEnv = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
    };
    try {
      // 利用者の設定のままなら資格情報が飛ぶことを先に確かめる
      await new Promise((resolve) =>
        require("node:child_process").execFile(
          "git",
          ["ls-remote", url],
          { env: userEnv, cwd: work },
          resolve,
        ),
      );
      assert.ok(authorizations.some(Boolean), "control run must send a header");
      authorizations.length = 0;
      const env = {
        ...userEnv,
        GIT_DIR: path.join(base, "nowhere"),
        GIT_CONFIG_PARAMETERS: `'http.extraheader'='Authorization: Basic U0VDUkVU'`,
      };
      const overHttp = fallback({
        env,
        remoteUrl: () => url,
        allowProtocol: "http",
      });
      assert.equal(await overHttp.run(`${API}/git/trees/main`), undefined);
      assert.ok(authorizations.length > 0);
      assert.deepEqual(authorizations.filter(Boolean), []);
      assert.ok(overHttp.logs.every((line) => !/SECRET|U0VDUkVU/.test(line)));
      // insteadOf は効かず、指定した取得先を読む
      const overFile = fallback({ env });
      assert.equal((await overFile.run(`${API}/git/trees/main?recursive=1`)).status, 200);
    } finally {
      server.close();
    }
  });

  await test("cancel stops a hanging transfer and removes temporary folders", async () => {
    const server = http.createServer(() => {});
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { run } = fallback({
        remoteUrl: () => `http://127.0.0.1:${server.address().port}/a.git`,
        allowProtocol: "http",
      });
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 1500);
      const started = Date.now();
      await assert.rejects(
        run(`${API}/git/trees/main`, controller.signal),
        (error) => error.name === "AbortError",
      );
      assert.ok(Date.now() - started < 10_000);
      const deadline = Date.now() + 10_000;
      while (fs.readdirSync(work).length > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual(fs.readdirSync(work), []);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  });
