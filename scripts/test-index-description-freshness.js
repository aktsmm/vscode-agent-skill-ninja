#!/usr/bin/env node

// Issue #33: 走査で取り直した説明が、次の更新や同梱カタログの読み込みで古い値へ戻らないこと。

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const repoRoot = path.resolve(__dirname, "..");
const src = path.join(repoRoot, "src");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}`);
    console.error(`  ${error.stack || error.message}`);
  }
}

function load(entry, stubs, vscodeStub) {
  const cache = new Map();
  function loadModule(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: file,
    }).outputText;
    const module = { exports: {} };
    cache.set(file, module);
    vm.runInNewContext(
      code,
      {
        module,
        exports: module.exports,
        process,
        console: { log: () => {}, warn: () => {}, error: () => {} },
        Buffer,
        URL,
        AbortController,
        setTimeout,
        clearTimeout,
        require(request) {
          if (request === "vscode") return vscodeStub;
          if (request in stubs) return stubs[request];
          if (request.startsWith(".")) {
            return loadModule(
              path.resolve(path.dirname(file), `${request}.ts`),
            );
          }
          return require(request);
        },
      },
      { filename: file },
    );
    return module.exports;
  }
  return loadModule(entry);
}

const i18nStub = {
  isJapanese: () => false,
  messages: new Proxy({}, { get: (_, key) => () => String(key) }),
};

function response(status, body = "") {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => text,
    json: async () => JSON.parse(text),
    clone() {
      return response(status, text);
    },
  };
}

/** repo ごとの file 一覧と中身を返す偽の GitHub */
function fakeGitHub(repos) {
  const serve = (url) => {
    let match = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/?]+)$/.exec(url);
    if (match) {
      if (repos[match[1]]?.lookupFails) {
        return response(503, {});
      }
      return response(200, {
        full_name: match[1],
        default_branch: "main",
        id: repos[match[1]]?.id ?? 1,
      });
    }
    match = /\/repos\/([^/]+\/[^/]+)\/git\/trees\//.exec(url);
    if (match && repos[match[1]]) {
      const files = Object.keys(repos[match[1]].files);
      const dirs = new Set(
        files.flatMap((file) => {
          const parts = file.split("/").slice(0, -1);
          return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
        }),
      );
      return response(200, {
        truncated: false,
        tree: [
          ...[...dirs].map((dir) => ({ path: dir, type: "tree" })),
          ...files.map((file) => ({ path: file, type: "blob" })),
        ],
      });
    }
    match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/main\/(.+)$/.exec(
      url,
    );
    if (match) {
      const content = repos[match[1]]?.files[decodeURIComponent(match[2])];
      if (content === undefined) return response(404);
      return content === null ? response(500) : response(200, content);
    }
    return response(404);
  };
  return {
    GITHUB_REQUEST_TIMEOUT_MS: 15000,
    resetGitHubSsoCache: () => {},
    resetGitHubSsoCauses: () => {},
    fetchGitHubWithTimeout: async (url) => serve(url),
    fetchGitHubWithRetry: async (url) => serve(url),
    fetchGitHubWithOptionalAuthRetry: async (url) => serve(url),
  };
}

function loadUpdater(repos, presets = []) {
  return load(
    path.join(src, "indexUpdater.ts"),
    {
      "./skillIndex": {
        saveSkillIndex: async () => undefined,
        findBundledPresetSource: async (_context, matches) =>
          structuredClone(presets.find(matches)),
        normalizeGitHubRepoUrl: (url) =>
          String(url).replace(/\.git$/, "").replace(/\/$/, "").toLowerCase(),
      },
      "./githubAuth": {
        getGitHubToken: async () => undefined,
        checkGitHubAuth: async () => ({}),
        hasStoredGitHubToken: async () => false,
      },
      "./githubFetch": fakeGitHub(repos),
      "./i18n": i18nStub,
    },
    {
      window: {
        showWarningMessage: () => {},
        showInformationMessage: () => {},
      },
      workspace: {
        getConfiguration: () => ({ get: (_, fallback) => fallback }),
      },
      Uri: { parse: (value) => value },
    },
  );
}

const skillMd = (name, description) =>
  `---\nname: ${name}\n${description === undefined ? "" : `description: ${description}\n`}---\n`;

const source = (id, repo, extra = {}) => ({
  id,
  name: id,
  url: `https://github.com/${repo}`,
  type: "user-added",
  branch: "main",
  description: "",
  ...extra,
});

const entry = (sourceId, name, skillPath, extra = {}) => ({
  name,
  source: sourceId,
  path: skillPath,
  categories: [],
  description: "",
  ...extra,
});

const indexOf = (sources, skills) => ({
  version: "1.0.0",
  lastUpdated: "2026-01-01",
  categories: [],
  bundles: [],
  sources,
  skills,
});

/** 更新の 4 経路を同じ index に対して実行する */
async function runEveryUpdatePath(repos, before, sourceId) {
  const repoUrl = before.sources.find((s) => s.id === sourceId).url;
  const results = {};
  results.single = (
    await loadUpdater(repos).updateSingleSource(
      {},
      structuredClone(before),
      sourceId,
    )
  ).index;
  results.fromSingle = await loadUpdater(repos).updateIndexFromSingleSource(
    {},
    structuredClone(before),
    sourceId,
  );
  results.all = await loadUpdater(repos).updateIndexFromSources(
    {},
    structuredClone(before),
  );
  results.add = (
    await loadUpdater(repos).addSource({}, structuredClone(before), repoUrl)
  ).index;
  return results;
}

const find = (index, sourceId, skillPath) =>
  index.skills.find((s) => s.source === sourceId && s.path === skillPath);

async function updaterTests() {
  // addSource は owner-repo を id にするので、揃えて全経路を同じ index で比べる
  const id = "acme-skills";
  const files = {
    "a/SKILL.md": skillMd("a", "Beta"),
    "b/SKILL.md": skillMd("b", "Bee"),
  };

  await test("an updated upstream description replaces the stored one", async () => {
    const results = await runEveryUpdatePath(
      { "acme/skills": { files } },
      indexOf([source(id, "acme/skills")], [entry(id, "a", "a", { description: "Alpha" })]),
      id,
    );
    for (const [route, index] of Object.entries(results)) {
      assert.equal(find(index, id, "a").description, "Beta", route);
      assert.equal(find(index, id, "b").description, "Bee", route);
      assert.ok(Date.parse(find(index, id, "a").scannedAt), `${route} stamps`);
    }
  });

  await test("an empty scanned description keeps the stored one", async () => {
    const results = await runEveryUpdatePath(
      { "acme/skills": { files: { "a/SKILL.md": skillMd("a") } } },
      indexOf([source(id, "acme/skills")], [entry(id, "a", "a", { description: "Alpha" })]),
      id,
    );
    for (const [route, index] of Object.entries(results)) {
      assert.equal(find(index, id, "a").description, "Alpha", route);
    }
  });

  await test("scanner placeholders never replace a description and are not saved", async () => {
    // top-level-dirs は SKILL.md の無い repo のフォルダ名から説明を作る
    const dirs = await loadUpdater({
      "acme/dirs": { files: { "tool/readme.md": "x", "fresh/readme.md": "x" } },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source("dirs", "acme/dirs", { scanner: "top-level-dirs" })],
        [entry("dirs", "tool", "tool", { description: "Curated" })],
      ),
      "dirs",
    );
    assert.equal(find(dirs, "dirs", "tool").description, "Curated");
    assert.equal(find(dirs, "dirs", "fresh").description, "fresh skill");
    // 中身を読んでいない項目は、取得できた扱いにしない
    assert.equal(find(dirs, "dirs", "fresh").scannedAt, undefined);

    const commands = await loadUpdater({
      "acme/cmd": { files: { ".claude/commands/go.md": "no title here\n" } },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source("cmd", "acme/cmd", { scanner: "claude-commands" })],
        [entry("cmd", "go", ".claude/commands/go.md", { description: "Curated" })],
      ),
      "cmd",
    );
    assert.equal(
      find(commands, "cmd", ".claude/commands/go.md").description,
      "Curated",
    );
    for (const index of [dirs, commands]) {
      assert.ok(!JSON.stringify(index).includes("placeholder"));
    }
  });

  await test("descriptions follow source and path, not the name alone", async () => {
    const after = await loadUpdater({
      "acme/skills": { files: { "new/a/SKILL.md": skillMd("a") } },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source(id, "acme/skills"), source("other", "acme/other")],
        [
          entry(id, "a", "old/a", { description: "Old place" }),
          entry("other", "a", "new/a", { description: "Other source" }),
        ],
      ),
      id,
    );
    assert.equal(find(after, id, "new/a").description, "");
    assert.equal(find(after, "other", "new/a").description, "Other source");

    // 名前が変わっても同じ path なら引き継ぐ
    const renamed = await loadUpdater({
      "acme/skills": { files: { "a/SKILL.md": skillMd("a2") } },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source(id, "acme/skills")],
        [entry(id, "a", "a", { description: "Alpha", description_ja: "あ" })],
      ),
      id,
    );
    assert.equal(find(renamed, id, "a").description, "Alpha");
    assert.equal(find(renamed, id, "a").description_ja, "あ");
  });

  await test("description_ja survives an update, and Japanese legacy text moves into it", async () => {
    const results = await runEveryUpdatePath(
      {
        "acme/skills": {
          files: {
            "a/SKILL.md": skillMd("a", "New English"),
            "b/SKILL.md": skillMd("b", "New English B"),
            "c/SKILL.md": skillMd("c", "新しい日本語"),
          },
        },
      },
      indexOf(
        [source(id, "acme/skills")],
        [
          entry(id, "a", "a", { description: "Old", description_ja: "訳" }),
          entry(id, "b", "b", { description: "以前に書いた説明です" }),
          entry(id, "c", "c", { description: "古い日本語の説明です" }),
        ],
      ),
      id,
    );
    for (const [route, index] of Object.entries(results)) {
      assert.equal(find(index, id, "a").description_ja, "訳", route);
      assert.equal(find(index, id, "b").description, "New English B", route);
      assert.equal(find(index, id, "b").description_ja, "以前に書いた説明です", route);
      assert.equal(find(index, id, "c").description_ja, undefined, route);
    }
  });

  await test("a failed fetch keeps the entry even when a same-named copy is found elsewhere", async () => {
    const stored = entry(id, "a", "a", { description: "Alpha" });
    const after = await loadUpdater({
      "acme/skills": {
        files: {
          "a/SKILL.md": null,
          "examples/a/SKILL.md": skillMd("a", "Copy"),
        },
      },
    }).updateIndexFromSingleSource(
      {},
      indexOf([source(id, "acme/skills")], [stored]),
      id,
    );
    assert.deepEqual(
      [...after.skills].map((s) => [s.path, s.description]),
      [["a", "Alpha"]],
    );
  });

  await test("a failed fetch also beats a shorter same-named copy", async () => {
    const stored = entry(id, "a", "deep/location/a", { description: "Alpha" });
    const after = await loadUpdater({
      "acme/skills": {
        files: {
          "deep/location/a/SKILL.md": null,
          "a/SKILL.md": skillMd("a", "Copy"),
        },
      },
    }).updateIndexFromSingleSource(
      {},
      indexOf([source(id, "acme/skills")], [stored]),
      id,
    );
    assert.deepEqual(
      [...after.skills].map((s) => [s.path, s.description]),
      [["deep/location/a", "Alpha"]],
    );
  });

  await test("a failed fetch never removes a same-named entry that was already stored", async () => {
    const after = await loadUpdater({
      "acme/skills": {
        files: {
          "a/review/SKILL.md": null,
          "b/review/SKILL.md": skillMd("review", "Beta new"),
        },
      },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source(id, "acme/skills")],
        [
          entry(id, "review", "a/review", { description: "Alpha" }),
          entry(id, "review", "b/review", { description: "Beta" }),
        ],
      ),
      id,
    );
    assert.deepEqual(
      [...after.skills].map((s) => [s.path, s.description]).sort(),
      [["a/review", "Alpha"], ["b/review", "Beta new"]],
    );
  });

  await test("half-width kana counts as Japanese", async () => {
    const after = await loadUpdater({
      "acme/skills": { files: { "a/SKILL.md": skillMd("a", "Server settings") } },
    }).updateIndexFromSingleSource(
      {},
      indexOf(
        [source(id, "acme/skills")],
        [entry(id, "a", "a", { description: "ｻｰﾊﾞｰ設定" })],
      ),
      id,
    );
    assert.equal(find(after, id, "a").description_ja, "ｻｰﾊﾞｰ設定");
  });

  await test("a skill whose fetch fails stays as it was, without a new stamp", async () => {
    const stored = entry(id, "a", "a", {
      description: "Alpha",
      scannedAt: "2026-02-01T00:00:00.000Z",
    });
    const results = await runEveryUpdatePath(
      {
        "acme/skills": {
          files: { "a/SKILL.md": null, "b/SKILL.md": skillMd("b", "Bee") },
        },
      },
      indexOf([source(id, "acme/skills")], [stored]),
      id,
    );
    for (const [route, index] of Object.entries(results)) {
      assert.deepEqual({ ...find(index, id, "a") }, stored, route);
      assert.equal(find(index, id, "b").description, "Bee", route);
    }
  });
}

/** 実ファイルで loadSkillIndex を動かす */
function makeIndexHarness({ sharedManifest = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sn-desc-"));
  const uri = (file) => ({ fsPath: file, path: file.replace(/\\/g, "/") });
  const counters = { writes: 0 };
  const hooks = {};
  const vscodeStub = {
    Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
    workspace: {
      getConfiguration: () => ({
        get: (key, fallback) =>
          key === "useSharedSourcesManifest" ? sharedManifest : fallback,
      }),
      fs: {
        readFile: (target) => fs.promises.readFile(target.fsPath),
        writeFile: async (target, content) => {
          if (path.basename(target.fsPath).startsWith("skill-index.json")) {
            counters.writes += 1;
          }
          await fs.promises.mkdir(path.dirname(target.fsPath), { recursive: true });
          await fs.promises.writeFile(target.fsPath, content);
          if (target.fsPath.endsWith(".tmp")) {
            const hook = hooks.tempWrite;
            hooks.tempWrite = undefined;
            hook?.();
          }
        },
        createDirectory: (target) =>
          fs.promises.mkdir(target.fsPath, { recursive: true }),
        rename: async (from, to) => {
          const hook = hooks.rename;
          hooks.rename = undefined;
          await hook?.();
          await fs.promises.rename(from.fsPath, to.fsPath);
        },
        delete: (target) => fs.promises.rm(target.fsPath, { force: true }),
        stat: async (target) => {
          const stats = await fs.promises.stat(target.fsPath);
          return { mtime: stats.mtimeMs, size: stats.size };
        },
      },
    },
  };
  const module = load(
    path.join(src, "skillIndex.ts"),
    {
      "./githubFetch": {
        createGitHubHeaders: () => ({}),
        fetchGitHubWithOptionalAuthRetry: async () => ({ ok: false }),
      },
      "./i18n": i18nStub,
    },
    vscodeStub,
  );
  const context = {
    extensionUri: uri(path.join(root, "extension")),
    globalStorageUri: uri(path.join(root, "storage")),
  };
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value));
  };
  return {
    module,
    context,
    counters,
    onRename: (hook) => {
      hooks.rename = hook;
    },
    onTempWrite: (hook) => {
      hooks.tempWrite = hook;
    },
    bundled: (value) =>
      write(path.join(root, "extension", "resources", "skill-index.json"), value),
    local: (value) => write(path.join(root, "storage", "skill-index.json"), value),
    stored: () =>
      JSON.parse(fs.readFileSync(path.join(root, "storage", "skill-index.json"), "utf8")),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

async function mergeTests() {
  const preset = source("preset", "acme/preset", {
    type: "official",
    lastIndexedAt: "2026-03-01T00:00:00.000Z",
  });
  const bundled = indexOf(
    [preset],
    ["newer", "older", "unstamped"].map((name) =>
      entry("preset", name, `bundled/${name}`, {
        description: "Bundled",
        description_ja: "同梱の訳",
        categories: ["curated"],
        license: "MIT",
        version: "1.0",
        argumentHint: "old hint",
      }),
    ),
  );
  bundled.lastUpdated = "2026-04-01";
  const scanned = (name, scannedAt) =>
    entry("preset", name, `scanned/${name}`, {
      description: "Scanned",
      categories: ["scanned"],
      version: "2.0",
      ...(scannedAt ? { scannedAt } : {}),
    });
  const local = () =>
    indexOf(
      [preset],
      [
        scanned("newer", "2026-03-02T00:00:00.000Z"),
        scanned("older", "2026-02-28T00:00:00.000Z"),
        scanned("unstamped"),
      ],
    );

  for (const sharedManifest of [false, true]) {
    await test(`a newer scan wins over the bundled catalog (shared manifest ${sharedManifest})`, async () => {
      const harness = makeIndexHarness({ sharedManifest });
      try {
        harness.bundled(bundled);
        harness.local(local());
        const merged = await harness.module.loadSkillIndex(harness.context);
        const by = (name) => merged.skills.find((s) => s.name === name);
        assert.equal(by("newer").description, "Scanned");
        assert.equal(by("newer").path, "scanned/newer");
        assert.equal(by("newer").version, "2.0");
        // 配布元で消えた項目は、古い同梱値で戻さない
        assert.equal(by("newer").argumentHint, undefined);
        // 翻訳と分類は同梱が優先のまま
        assert.equal(by("newer").description_ja, "同梱の訳");
        assert.deepEqual([...by("newer").categories], ["curated"]);
        assert.equal(by("newer").license, "MIT");
        for (const name of ["older", "unstamped"]) {
          assert.equal(by(name).description, "Bundled", name);
          assert.equal(by(name).path, `bundled/${name}`, name);
        }
        assert.equal(by("newer").scannedAt, "2026-03-02T00:00:00.000Z");
        assert.equal(
          harness.stored().skills.find((s) => s.name === "newer").scannedAt,
          "2026-03-02T00:00:00.000Z",
        );

        // 2 回目と、別の window の読み込みは書き直さない
        const writes = harness.counters.writes;
        await harness.module.loadSkillIndex(harness.context);
        const otherWindow = makeIndexHarness({ sharedManifest });
        otherWindow.cleanup();
        const again = await otherWindow.module.loadSkillIndex(harness.context);
        assert.equal(harness.counters.writes, writes);
        assert.equal(otherWindow.counters.writes, 0, "another window");
        assert.equal(again.skills.find((s) => s.name === "newer").description, "Scanned");
      } finally {
        harness.cleanup();
      }
    });
  }

  await test("a moved skill with no description does not borrow the old path's text", async () => {
    const harness = makeIndexHarness();
    try {
      harness.bundled(bundled);
      harness.local(
        indexOf([preset], [
          entry("preset", "newer", "moved/newer", {
            scannedAt: "2026-03-02T00:00:00.000Z",
          }),
        ]),
      );
      const merged = await harness.module.loadSkillIndex(harness.context);
      const moved = merged.skills.find((s) => s.name === "newer");
      assert.equal(moved.path, "moved/newer");
      assert.equal(moved.description, "");
    } finally {
      harness.cleanup();
    }
  });

  await test("a load never overwrites what another window saved meanwhile", async () => {
    const harness = makeIndexHarness();
    try {
      harness.bundled(bundled);
      harness.local(local());
      const saved = indexOf([preset], [scanned("newer", "2026-03-09T00:00:00.000Z")]);
      saved.skills[0].description = "Saved by another window";
      // load が書き出す一時ファイルを作った時点で、別 window が保存する
      harness.onTempWrite(() => harness.local(saved));
      await harness.module.loadSkillIndex(harness.context);
      assert.equal(harness.stored().skills[0].description, "Saved by another window");
    } finally {
      harness.cleanup();
    }
  });

  await test("a save that lands during a load's write is not erased", async () => {
    const harness = makeIndexHarness();
    try {
      harness.bundled(bundled);
      harness.local(local());
      const other = makeIndexHarness();
      other.cleanup();
      const saved = indexOf([preset], [scanned("newer", "2026-03-09T00:00:00.000Z")]);
      saved.skills[0].description = "Saved by another window";
      let save;
      // load の rename 直前に、別 window が保存を始める
      harness.onRename(async () => {
        save = other.module.saveSkillIndex(harness.context, saved);
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      await harness.module.loadSkillIndex(harness.context);
      await save;
      assert.equal(harness.stored().skills[0].description, "Saved by another window");
    } finally {
      harness.cleanup();
    }
  });

  await test("without a source stamp, the catalog date decides", async () => {
    const harness = makeIndexHarness();
    try {
      const undated = structuredClone(bundled);
      delete undated.sources[0].lastIndexedAt;
      harness.bundled(undated);
      harness.local(
        indexOf([preset], [
          scanned("newer", "2026-04-02T00:00:00.000Z"),
          scanned("older", "2026-03-31T00:00:00.000Z"),
          scanned("unstamped"),
        ]),
      );
      const merged = await harness.module.loadSkillIndex(harness.context);
      const by = (name) => merged.skills.find((s) => s.name === name);
      assert.equal(by("newer").description, "Scanned");
      assert.equal(by("older").description, "Bundled");
    } finally {
      harness.cleanup();
    }
  });
}

async function completeScanTests() {
  const id = "acme-skills";
  const files = {
    "a/SKILL.md": skillMd("a", "Alpha"),
    "b/SKILL.md": skillMd("b", "Bee"),
  };

  await test("completeScanAt is set only when every item was read", async () => {
    const complete = await runEveryUpdatePath(
      { "acme/skills": { files } },
      indexOf([source(id, "acme/skills")], []),
      id,
    );
    for (const [route, index] of Object.entries(complete)) {
      assert.ok(Date.parse(index.sources[0].completeScanAt), route);
    }
    const before = source(id, "acme/skills", {
      completeScanAt: "2026-01-02T00:00:00.000Z",
    });
    const partial = await runEveryUpdatePath(
      { "acme/skills": { files: { ...files, "a/SKILL.md": null } } },
      indexOf([before], []),
      id,
    );
    for (const [route, index] of Object.entries(partial)) {
      assert.equal(
        index.sources[0].completeScanAt,
        "2026-01-02T00:00:00.000Z",
        route,
      );
    }
    // 一覧そのものが欠けた走査は、以前の印を残すと同梱の項目が隠れるので消す
    const noBundles = await runEveryUpdatePath(
      { "acme/skills": { files: { ...files, "bundle.json": null } } },
      indexOf([before], []),
      id,
    );
    for (const [route, index] of Object.entries(noBundles)) {
      assert.equal(
        index.sources[0].completeScanAt,
        undefined,
        `bundle.json ${route}`,
      );
    }
    for (const [total, stamped] of [
      [1, true],
      [2, false],
    ]) {
      const registry = source(id, "acme/skills", {
        scanner: "registry-json",
        completeScanAt: "2026-01-02T00:00:00.000Z",
      });
      const { index } = await loadUpdater({
        "acme/skills": {
          files: {
            "registry.json": JSON.stringify({
              total,
              skills: [{ name: "a", path: "a" }],
            }),
          },
        },
      }).updateSingleSource({}, indexOf([registry], []), id);
      assert.equal(
        index.sources[0].completeScanAt > "2026-01-02T00:00:00.000Z",
        stamped,
        `registry total ${total}`,
      );
    }
  });

  await test("a complete scan keeps removed skills out of the bundled merge", async () => {
    const preset = source("preset", "acme/preset", {
      type: "official",
      lastIndexedAt: "2026-03-01T00:00:00.000Z",
    });
    const bundled = indexOf(
      [preset],
      [
        entry("preset", "kept", "kept", { description: "Kept" }),
        entry("preset", "gone", "gone", { description: "Gone" }),
      ],
    );
    bundled.bundles = [
      { id: "set", source: "preset", name: "Set", description: "", skills: ["gone"] },
      // 手書きの bundle は、1 件でも残っていれば戻す
      { id: "live", source: "preset", name: "Live", description: "", skills: ["gone", "kept"] },
    ];
    for (const [completeScanAt, expected, bundleIds] of [
      ["2026-03-02T00:00:00.000Z", ["kept"], ["live"]],
      ["2026-02-28T00:00:00.000Z", ["gone", "kept"], ["live", "set"]],
      [undefined, ["gone", "kept"], ["live", "set"]],
    ]) {
      for (const sharedManifest of [false, true]) {
        const harness = makeIndexHarness({ sharedManifest });
        try {
          harness.bundled(bundled);
          harness.local(
            indexOf(
              [{ ...preset, ...(completeScanAt ? { completeScanAt } : {}) }],
              [entry("preset", "kept", "kept", { description: "Kept" })],
            ),
          );
          const merged = await harness.module.loadSkillIndex(harness.context);
          const names = [...merged.skills].map((s) => s.name).sort();
          assert.deepEqual(names, expected, `${completeScanAt} ${sharedManifest}`);
          assert.deepEqual(
            [...(merged.bundles || [])].map((b) => b.id).sort(),
            bundleIds,
            `${completeScanAt} ${sharedManifest}`,
          );
          assert.equal(merged.sources[0].completeScanAt, completeScanAt);
          const writes = harness.counters.writes;
          await harness.module.loadSkillIndex(harness.context);
          assert.equal(harness.counters.writes, writes, "second load");
        } finally {
          harness.cleanup();
        }
      }
    }
  });

  await test("a curated bundle returns after the preset is removed and added again", async () => {
    // preset の id は owner-repo と違うことがある（pai-packs と同じ形）
    const preset = source("packs", "acme/packs", {
      name: "Packs",
      type: "official",
      lastIndexedAt: "2026-03-01T00:00:00.000Z",
    });
    const files = { "a/SKILL.md": skillMd("a", "Alpha") };
    const bundled = indexOf([preset], [entry("packs", "a", "a")]);
    bundled.bundles = [
      { id: "kai", source: "packs", name: "Kai", description: "", skills: ["a"] },
    ];
    const local = indexOf([preset], [entry("packs", "a", "a")]);
    local.bundles = bundled.bundles;
    const updater = loadUpdater({ "acme/packs": { files } }, [preset]);
    const removed = (await updater.removeSource({}, local, "packs")).index;
    const readded = (
      await updater.addSource({}, removed, "https://github.com/acme/packs")
    ).index;
    assert.deepEqual(
      [...readded.sources].map((s) => `${s.id} ${s.name} ${s.type}`),
      ["packs Packs official"],
    );
    // 同梱の id を別の URL が使っていたら、上書きせず owner-repo で追加する
    const taken = source("packs", "acme/custom", { name: "Custom" });
    const occupied = await loadUpdater({ "acme/packs": { files } }, [preset]).addSource(
      {},
      indexOf([taken], [entry("packs", "mine", "mine")]),
      "https://github.com/acme/packs",
    );
    assert.deepEqual(
      [...occupied.index.sources].map((s) => `${s.id} ${s.url}`),
      [`packs ${taken.url}`, "acme-packs https://github.com/acme/packs"],
    );
    assert.ok(occupied.index.skills.some((s) => s.name === "mine"));
    // 0.9.78 で bundle を失った index は、1 件の更新の後でも読み込みで戻る
    const updated = (
      await updater.updateSingleSource({}, structuredClone(readded), "packs")
    ).index;
    for (const [route, index] of Object.entries({ readded, updated })) {
      const harness = makeIndexHarness();
      try {
        harness.bundled(bundled);
        harness.local(JSON.parse(JSON.stringify(index)));
        const merged = await harness.module.loadSkillIndex(harness.context);
        assert.ok(Date.parse(merged.sources[0].completeScanAt), route);
        assert.deepEqual(
          [...(merged.bundles || [])].map((b) => b.id),
          ["kai"],
          route,
        );
        const writes = harness.counters.writes;
        await harness.module.loadSkillIndex(harness.context);
        assert.equal(harness.counters.writes, writes, `${route} second load`);
      } finally {
        harness.cleanup();
      }
    }
  });
}

async function readdTests() {
  await test("re-adding a preset keeps its id and settings", async () => {
    const preset = source("acme-best", "acme/skills", {
      name: "Acme Best",
      type: "official",
      description: "Curated",
      includePaths: ["a"],
    });
    const harness = loadUpdater({
      "acme/skills": {
        files: {
          "a/SKILL.md": skillMd("a", "Alpha"),
          "b/SKILL.md": skillMd("b", "Bee"),
        },
      },
    });
    const { index } = await harness.addSource(
      {},
      indexOf([preset], [entry("acme-best", "a", "a")]),
      "https://github.com/acme/skills",
    );
    const plain = (value) => JSON.parse(JSON.stringify(value));
    assert.deepEqual(
      plain(index.sources.map((s) => [s.id, s.name, s.type, s.description])),
      [["acme-best", "Acme Best", "official", "Curated"]],
    );
    assert.deepEqual(
      plain(index.skills.map((s) => [s.source, s.path, s.description])),
      [["acme-best", "a", "Alpha"]],
    );
    const preset2 = source("acme-skills", "acme/skills", { repoId: 1 });
    for (const url of [
      "https://github.com/acme/skills",
      "https://github.com/Acme/Skills",
    ]) {
      const replaced = loadUpdater({
        "acme/skills": { id: 2, files: { "a/SKILL.md": skillMd("a", "A") } },
        "Acme/Skills": { id: 2, files: { "a/SKILL.md": skillMd("a", "A") } },
      });
      await assert.rejects(
        replaced.addSource({}, indexOf([preset2], []), url),
        (error) => error.kind === "identity-changed",
        url,
      );
    }
    const cased = loadUpdater({
      "Acme/Skills": { files: { "a/SKILL.md": skillMd("a", "A") } },
    });
    const readded = await cased.addSource(
      {},
      indexOf([source("acme-best", "acme/skills")], []),
      "https://github.com/Acme/Skills",
    );
    assert.deepEqual(
      plain(readded.index.sources.map((s) => s.id)),
      ["acme-best"],
    );

    // 同じセッションで作り直されても古い ID で通さず、ID を確認できない時は残す
    const repos = {
      "acme/skills": { id: 1, files: { "a/SKILL.md": skillMd("a", "A") } },
    };
    const session = loadUpdater(repos);
    const first = await session.addSource(
      {},
      indexOf([], []),
      "https://github.com/acme/skills",
    );
    repos["acme/skills"].lookupFails = true;
    const unverified = await session.addSource(
      {},
      first.index,
      "https://github.com/acme/skills",
    );
    assert.equal(unverified.index.sources[0].repoId, 1);
    repos["acme/skills"] = { id: 2, files: repos["acme/skills"].files };
    await assert.rejects(
      session.addSource({}, unverified.index, "https://github.com/acme/skills"),
      (error) => error.kind === "identity-changed",
    );
  });
}

async function main() {
  // 共有マニフェストの場所（Windows は APPDATA、他は home）を一時フォルダへ向ける
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sn-desc-home-"));
  Object.assign(process.env, { HOME: home, USERPROFILE: home, APPDATA: home });
  await updaterTests();
  await mergeTests();
  await completeScanTests();
  await readdTests();
  fs.rmSync(home, { recursive: true, force: true });
  if (failures > 0) {
    console.error(`\n${failures} index description freshness test(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("\nIndex description freshness tests passed.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
