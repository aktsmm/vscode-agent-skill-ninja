#!/usr/bin/env node

// 索引に無いスキルの警告は一度だけ出し、上流で削除・改名されたものには更新を勧めない。
// あわせて、配布元の宣言と Git 履歴の読み方を検証する。

const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const os = require("os");
const path = require("path");
const ts = require("typescript");

const dialogs = [];
let nextAction;
const vscodeStub = {
  env: { language: "en", openExternal: async () => true },
  Uri: { parse: (value) => value },
  workspace: { getConfiguration: () => ({ get: () => "auto" }) },
  window: {
    showWarningMessage: async (message, ...actions) => {
      dialogs.push({ message, actions });
      return nextAction;
    },
    showQuickPick: async (items) => items[0],
  },
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") {
    return vscodeStub;
  }
  // 通信は各テストの request で差し替えるので、認証層は読み込まない
  if (request === "./githubFetch") {
    return {};
  }
  return originalLoad.call(this, request, ...rest);
};
require.extensions[".ts"] = function compileTypeScript(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: filename,
    }).outputText,
    filename,
  );
};

const srcDir = path.join(__dirname, "..", "src");
const {
  claimMissingSkillNotice,
  inspectMissingSkill,
  runMissingSkillWarning,
} = require(path.join(srcDir, "missingSkillWarning.ts"));
const {
  findDeclaredRedirect,
  parseSkillRedirectsFile,
} = require(path.join(srcDir, "skillRedirects.ts"));
const { createUpstreamInspector } = require(
  path.join(srcDir, "upstreamSkillStatus.ts"),
);
const { clearSkillSnapshotCache } = require(
  path.join(srcDir, "skillUpdates.ts"),
);

let failures = 0;
async function test(name, fn) {
  try {
    dialogs.length = 0;
    nextAction = undefined;
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}`);
    console.error(error);
  }
}

function memento() {
  const values = new Map();
  return {
    get: (key, fallback) => (values.has(key) ? values.get(key) : fallback),
    update: async (key, value) => void values.set(key, value),
  };
}

const entry = (name, root = "a") => ({
  root,
  meta: {
    name,
    source: "s",
    remotePath: `skills/${name}`,
    installedAt: "2026-11-01T00:00:00.000Z",
    categories: [],
  },
});

const sha = (character) => character.repeat(40);

function fakeGitHub(routes) {
  const calls = [];
  const request = async (url) => {
    calls.push(url);
    const match = routes.find(([pattern]) => url.includes(pattern));
    const body = match ? match[1] : undefined;
    return {
      ok: body !== undefined,
      status: body !== undefined ? 200 : 404,
      headers: { get: () => null },
      json: async () => body,
      text: async () =>
        typeof body === "string" ? body : JSON.stringify(body ?? "not found"),
    };
  };
  return { calls, request };
}

async function main() {
  await test("each missing skill is warned once across windows and roots", async () => {
    const state = memento();
    const run = (entries) =>
      runMissingSkillWarning({
        entries,
        state,
        inspect: async () => ({ kind: "unknown" }),
        updateIndex: async () => {},
        stopChecking: async () => {},
      });
    await run([entry("one"), entry("one", "b")]);
    assert.strictEqual(dialogs.length, 1);
    assert.match(dialogs[0].message, /^⚠️ 1 skill\(s\)/);
    await run([entry("one")]);
    assert.strictEqual(dialogs.length, 1, "no repeat in another folder");
    await run([entry("one"), entry("two")]);
    assert.strictEqual(dialogs.length, 2);
    assert.match(dialogs[1].message, /two/);
    assert.doesNotMatch(dialogs[1].message, /one/);
  });

  await test("windows opened at once show each warning only once", async () => {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ninja-claim-"));
    try {
      const run = () =>
        runMissingSkillWarning({
          entries: [entry("one")],
          // 同時起動では、どちらの globalState にもまだ記録が無い
          state: memento(),
          claim: (key) => claimMissingSkillNotice(storage, key),
          inspect: async () => ({ kind: "unknown" }),
          updateIndex: async () => {},
          stopChecking: async () => {},
        });
      await Promise.all([run(), run()]);
      assert.strictEqual(dialogs.length, 1);
    } finally {
      fs.rmSync(storage, { recursive: true, force: true });
    }
  });

  await test("removed or renamed skills are reported without offering an update", async () => {
    const statuses = {
      gone: { kind: "removed", url: "https://github.com/o/r/commit/x" },
      old: {
        kind: "moved",
        to: "skills/new",
        via: "declared",
        url: "https://github.com/o/r/tree/main/skills/new",
      },
    };
    await runMissingSkillWarning({
      entries: [entry("gone"), entry("old")],
      state: memento(),
      inspect: async ({ meta }) => statuses[meta.name],
      updateIndex: async () => assert.fail("must not update"),
      stopChecking: async () => {},
    });
    assert.ok(!dialogs[0].actions.includes("Update Index"));
    assert.ok(dialogs[0].actions.includes("Show Upstream Change"));
    assert.match(dialogs[0].message, /old → skills\/new/);
    assert.match(dialogs[0].message, /Removed upstream: gone/);
  });

  await test("an update is offered only for skills it can resolve", async () => {
    const updated = [];
    nextAction = "Update Index";
    await runMissingSkillWarning({
      entries: [entry("present"), entry("gone")],
      state: memento(),
      inspect: async ({ meta }) =>
        meta.name === "gone"
          ? { kind: "removed", url: "u" }
          : { kind: "present" },
      updateIndex: async (entries) =>
        updated.push(...entries.map(({ meta }) => meta.name)),
      stopChecking: async () => {},
    });
    assert.deepStrictEqual(updated, ["present"]);
  });

  await test("redirects only apply to older installs and never chain a same-day swap", () => {
    const redirects = [
      { from: "project", to: "poc", date: "2026-12-15" },
      { from: "customer", to: "project", date: "2026-12-15" },
      { from: "poc", to: "poc-next", date: "2027-01-01" },
    ];
    const before = "2026-12-01T00:00:00.000Z";
    assert.strictEqual(
      findDeclaredRedirect(redirects, "customer", before).to,
      "project",
    );
    assert.strictEqual(
      findDeclaredRedirect(redirects, "project", before).to,
      "poc-next",
    );
    assert.strictEqual(
      findDeclaredRedirect(redirects, "project", "2026-12-20T00:00:00Z"),
      undefined,
    );
  });

  await test("redirect files are treated as untrusted input", () => {
    const parsed = parseSkillRedirectsFile(
      JSON.stringify({
        version: 1,
        redirects: [
          { from: "a", to: "../x", date: "2026-01-01" },
          { from: "a", to: "/etc", date: "2026-01-01" },
          { from: "a", to: "b\\c", date: "2026-01-01" },
          { from: "a", to: "a/SKILL.md", date: "2026-01-01" },
          { from: "a", to: "b", date: "yesterday" },
          { from: "a/SKILL.md", to: "b/", date: "2026-01-01" },
        ],
      }),
    );
    assert.deepStrictEqual(parsed, [
      { from: "a", to: "b", date: "2026-01-01" },
    ]);
    assert.deepStrictEqual(parseSkillRedirectsFile('{"version":2}'), []);
  });

  const index = (redirects) => ({
    sources: [{ id: "s", url: "https://github.com/o/r", branch: "main" }],
    redirects,
  });
  const tree = (paths) => [
    [
      "/commits/main",
      { sha: sha("c"), commit: { tree: { sha: sha("d") } } },
    ],
    [
      "/git/trees/",
      {
        sha: sha("d"),
        truncated: false,
        tree: paths.map((item) => ({
          path: item,
          sha: sha("e"),
          ...(item.endsWith(".md")
            ? { type: "blob", mode: "100644" }
            : { type: "tree", mode: "040000" }),
        })),
      },
    ],
  ];

  await test("declarations win over Git history", async () => {
    clearSkillSnapshotCache();
    const { request } = fakeGitHub([
      [
        "skill-redirects.json",
        {
          version: 1,
          redirects: [
            { from: "skills/old", to: "skills/repo-new", date: "2026-12-01" },
          ],
        },
      ],
    ]);
    const status = await inspectMissingSkill(
      index([
        {
          source: "s",
          from: "skills/old",
          to: "skills/bundled-new",
          date: "2026-12-01",
        },
      ]),
      entry("old").meta,
      createUpstreamInspector(undefined, undefined, request),
    );
    assert.strictEqual(status.kind, "moved");
    assert.strictEqual(status.to, "skills/repo-new");
    assert.strictEqual(status.via, "declared");
  });

  await test("Git history reports renames and removals with a commit link", async () => {
    for (const [files, expected] of [
      [
        [
          {
            status: "renamed",
            previous_filename: "skills/old/SKILL.md",
            filename: "skills/new/SKILL.md",
          },
        ],
        { kind: "moved", to: "skills/new" },
      ],
      [
        [{ status: "removed", filename: "skills/old/SKILL.md" }],
        { kind: "removed" },
      ],
    ]) {
      clearSkillSnapshotCache();
      const { request } = fakeGitHub([
        ["?sha=main&path=skills%2Fold", [{ sha: sha("f") }]],
        [`/commits/${sha("f")}?`, { files }],
        ...tree(["skills/other"]),
      ]);
      const status = await inspectMissingSkill(
        index(),
        entry("old").meta,
        createUpstreamInspector(undefined, undefined, request),
      );
      assert.strictEqual(status.kind, expected.kind);
      assert.strictEqual(status.to, expected.to);
      assert.strictEqual(
        status.url,
        `https://github.com/o/r/commit/${sha("f")}`,
      );
    }
  });

  await test("a path that still exists can be resolved by an index update", async () => {
    clearSkillSnapshotCache();
    const { request } = fakeGitHub(
      tree(["skills", "skills/old", "skills/old/SKILL.md"]),
    );
    const inspector = createUpstreamInspector(undefined, undefined, request);
    assert.deepStrictEqual(
      await inspectMissingSkill(index(), entry("old").meta, inspector),
      { kind: "present" },
    );
    assert.deepStrictEqual(
      await inspectMissingSkill({ sources: [] }, entry("old").meta, inspector),
      { kind: "source-missing" },
    );
  });

  if (failures > 0) {
    console.error(`${failures} test(s) failed`);
    process.exitCode = 1;
  }
}

main();
