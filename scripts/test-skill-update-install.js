#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { fork, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const ts = require("typescript");

// 共有ロックは実体を使うので、実際の %APPDATA% や HOME を書かない
const isolatedHome = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ninja-home-"));
process.env.APPDATA = path.join(isolatedHome, "appdata");
process.env.HOME = isolatedHome;
process.env.USERPROFILE = isolatedHome;
process.on("exit", () =>
  fs.rmSync(isolatedHome, { recursive: true, force: true }),
);

const sourceRoot = path.join(__dirname, "../src");
const sha = "a".repeat(40);
const revision = {
  owner: "owner",
  repo: "repo",
  ref: "main",
  remotePath: "skills/demo",
  commitSha: sha,
  contentSha: "b".repeat(40),
  kind: "tree",
};
const skill = {
  name: "demo",
  source: "test-source",
  path: "skills/demo",
  description: "demo",
  categories: [],
};
const downloadTarget = {
  owner: "owner",
  repo: "repo",
  branch: "main",
  remotePath: skill.path,
};
const content = "---\nname: demo\ndescription: Updated\n---\n# Updated\n";
const uri = (fsPath) => ({
  scheme: "file",
  fsPath: path.resolve(fsPath),
  path: path.resolve(fsPath).replace(/\\/g, "/"),
  toString() {
    return `file://${this.path}`;
  },
});
const outputCache = new Map();

function harness(existingTemporary) {
  const temporary =
    existingTemporary ||
    fs.mkdtempSync(path.join(os.tmpdir(), "ninja-update-test-"));
  const rootPath = path.join(temporary, "skills");
  const installedPath = "group/original-name";
  const destination = path.join(rootPath, installedPath);
  fs.mkdirSync(destination, { recursive: true });
  const meta = {
    ...skill,
    remotePath: skill.path,
    relativePath: installedPath,
    installedAt: "2026-01-01T00:00:00.000Z",
    sourceRevision: {
      ...revision,
      commitSha: "c".repeat(40),
      contentSha: "d".repeat(40),
    },
    customWhenToUse: "my custom text",
    registrationDisabled: true,
    description_ja: "インストール時の訳",
  };
  fs.writeFileSync(
    path.join(destination, "SKILL.md"),
    "locally edited original",
  );
  fs.writeFileSync(path.join(destination, "removed.txt"), "deleted upstream");
  fs.writeFileSync(
    path.join(destination, ".skill-meta.json"),
    JSON.stringify(meta),
  );
  const root = {
    rootUri: uri(rootPath),
    rootPath,
    isManaged: true,
    isReadOnly: false,
    scope: "workspace",
    label: "test",
    displayPath: rootPath,
  };
  const context = { globalStorageUri: uri(path.join(temporary, "storage")) };
  const requests = [];
  const requestOptions = [];
  const state = {
    fetchHook: undefined,
    renameHook: undefined,
    afterRenameHook: undefined,
    deleteHook: undefined,
    sourceBranch: undefined,
    token: undefined,
    revisionEntries: undefined,
    textDocuments: [],
    deletes: [],
  };
  const fileType = { File: 1, Directory: 2, SymbolicLink: 64 };
  const workspaceFs = {
    async createDirectory(target) {
      await fs.promises.mkdir(target.fsPath, { recursive: true });
    },
    async readFile(target) {
      return fs.promises.readFile(target.fsPath);
    },
    async writeFile(target, bytes) {
      await fs.promises.writeFile(target.fsPath, bytes);
      await state.writeHook?.(target);
    },
    async readDirectory(target) {
      return (
        await fs.promises.readdir(target.fsPath, { withFileTypes: true })
      ).map((entry) => [
        entry.name,
        entry.isSymbolicLink() ? 64 : entry.isDirectory() ? 2 : 1,
      ]);
    },
    async stat(target) {
      const stat = await fs.promises.lstat(target.fsPath);
      return { type: stat.isSymbolicLink() ? 64 : stat.isDirectory() ? 2 : 1 };
    },
    async rename(from, to) {
      await state.renameHook?.(from, to);
      if (fs.existsSync(to.fsPath)) {
        throw new Error("Destination exists");
      }
      await fs.promises.rename(from.fsPath, to.fsPath);
      await state.afterRenameHook?.(from, to);
    },
    async delete(target, options) {
      state.deletes.push([target.fsPath, options?.useTrash]);
      await state.deleteHook?.(target);
      await fs.promises.rm(target.fsPath, { recursive: true });
      await state.afterDeleteHook?.(target);
    },
  };
  const vscode = {
    Uri: {
      file: uri,
      joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)),
    },
    FileType: fileType,
    FileSystemError: class extends Error {},
    workspace: {
      fs: workspaceFs,
      get textDocuments() {
        return state.textDocuments;
      },
      getConfiguration: () => ({ get: () => undefined }),
    },
    window: {
      showErrorMessage: async () => state.errorChoice,
      showWarningMessage() {},
      showInformationMessage() {},
    },
  };
  const response = (body, status = 200) => ({
    ok: status === 200,
    status,
    statusText: "test",
    headers: { get: () => null },
    json: async () => body,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    arrayBuffer: async () => {
      const data = Buffer.from(
        typeof body === "string" ? body : JSON.stringify(body),
        "utf-8",
      );
      return data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      );
    },
  });
  const fetch = async (url, options) => {
    requests.push(String(url));
    requestOptions.push(options);
    const override = await state.fetchHook?.(String(url), options);
    if (override) {
      return override;
    }
    if (state.revisionEntries) {
      const rootSha = "e".repeat(40);
      if (String(url).includes("/commits/")) {
        return response({ sha, commit: { tree: { sha: rootSha } } });
      }
      if (String(url).includes("/git/trees/")) {
        return response({
          sha: rootSha,
          truncated: false,
          tree: state.revisionEntries,
        });
      }
    }
    if (String(url).includes("api.github.com")) {
      const nested = String(url).includes("/assets?");
      return response(
        nested
          ? [
              {
                name: "nested.txt",
                type: "file",
                download_url:
                  "https://raw.githubusercontent.com/owner/repo/main/stale",
              },
            ]
          : [
              {
                name: "SKILL.md",
                type: "file",
                download_url:
                  "https://raw.githubusercontent.com/owner/repo/main/stale",
              },
              {
                name: "new.txt",
                type: "file",
                download_url:
                  "https://raw.githubusercontent.com/owner/repo/main/stale",
              },
              {
                name: ".skill-meta.json",
                type: "file",
                download_url: "https://example.invalid/metadata",
              },
              { name: "assets", type: "dir" },
            ],
      );
    }
    return response(
      String(url).endsWith("SKILL.md") ? content : "upstream companion",
    );
  };
  const cache = new Map();
  const load = (name) => {
    if (cache.has(name)) {
      return cache.get(name).exports;
    }
    const file = path.join(sourceRoot, `${name}.ts`);
    if (!outputCache.has(file)) {
      outputCache.set(
        file,
        ts.transpileModule(fs.readFileSync(file, "utf8"), {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
          fileName: file,
        }).outputText,
      );
    }
    const module = { exports: {} };
    cache.set(name, module);
    const requireStub = (request) => {
      if (request === "vscode") {
        return vscode;
      }
      if (request === "./skillIndex") {
        return {
          loadSkillIndex: async () => ({
            sources: [
              {
                id: "test-source",
                url: "https://github.com/owner/repo",
                branch: "main",
              },
            ],
          }),
          getSourceBranch: async () => {
            if (state.sourceBranch) {
              return state.sourceBranch;
            }
            throw new Error("Pinned update resolved a mutable branch");
          },
        };
      }
      if (request === "./i18n") {
        return {
          isJapanese: () => false,
          messages: new Proxy({}, { get: () => () => "test message" }),
        };
      }
      if (request === "./githubAuth") {
        return {
          getGitHubToken: async () => state.token,
          hasStoredGitHubToken: async () => false,
        };
      }
      if (request === "./skillLocations") {
        return {
          getManagedSkillRoots: async () => [root],
          resolveWorkspaceSkillsRootUri: (value) => value,
        };
      }
      if (request === "./githubFetch") {
        return {
          fetchGitHubWithOptionalAuthRetry: fetch,
          createGitHubHeaders: () => ({}),
        };
      }
      if (request.startsWith("./")) {
        return load(request.slice(2));
      }
      return require(request);
    };
    vm.runInNewContext(
      outputCache.get(file),
      {
        module,
        exports: module.exports,
        require: requireStub,
        Buffer,
        process,
        URL,
        URLSearchParams,
        AbortController,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        console: { log() {}, warn() {}, error() {} },
      },
      { filename: file },
    );
    return module.exports;
  };
  const installer = load("skillInstaller");
  const snapshot = () => {
    const collect = (folder, prefix = "") =>
      fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const relative = `${prefix}${entry.name}`;
        return entry.isDirectory()
          ? collect(path.join(folder, entry.name), `${relative}/`)
          : [
              [
                relative,
                fs.readFileSync(path.join(folder, entry.name)).toString("hex"),
              ],
            ];
      });
    return collect(destination);
  };
  const original = snapshot();
  return {
    temporary,
    rootPath,
    installedPath,
    destination,
    meta,
    root,
    context,
    state,
    installer,
    recovery: load("skillUpdateRecovery"),
    requests,
    requestOptions,
    response,
    createRevisionResolver: load("skillUpdates").createSkillRevisionResolver,
    runFresh: (options = {}, candidate = skill) => {
      state.sourceBranch = "main";
      return installer.installSkill(candidate, uri(rootPath), context, root, {
        interactive: false,
        ...options,
      });
    },
    readFreshMeta: (installedPath = "demo") =>
      JSON.parse(
        fs.readFileSync(
          path.join(rootPath, installedPath, ".skill-meta.json"),
          "utf8",
        ),
      ),
    run: (options) =>
      installer.installSkillUpdate(
        skill,
        uri(rootPath),
        context,
        root,
        meta,
        revision,
        options,
      ),
    unchanged: () => assert.deepEqual(snapshot(), original),
    clean: () =>
      assert.deepEqual(
        fs
          .readdirSync(rootPath)
          .filter((name) => name.startsWith(".skill-update-")),
        [],
      ),
    dispose: () => fs.rmSync(temporary, { recursive: true, force: true }),
  };
}

let passed = 0;
async function test(name, callback) {
  const env = harness();
  try {
    await callback(env);
    passed += 1;
    console.log(`PASS ${name}`);
  } finally {
    env.dispose();
  }
}

async function main() {
  const treeEntry = {
    path: skill.path,
    sha: revision.contentSha,
    type: "tree",
    mode: "040000",
  };
  for (const interactive of [true, false]) {
    await test(`fresh install resolves and pins a baseline (interactive=${interactive})`, async (env) => {
      env.state.revisionEntries = [treeEntry];
      env.state.token = "fixture-token";
      const controller = new AbortController();
      const result = await env.runFresh({
        interactive,
        signal: controller.signal,
      });
      assert.equal(result.status, "ok");
      assert.deepEqual(
        env.readFreshMeta(result.installedPath).sourceRevision,
        revision,
      );
      assert.ok(env.requests[0].endsWith("/commits/main"));
      assert.ok(env.requests[1].includes("/git/trees/"));
      assert.ok(env.requests.slice(2).every((url) => url.includes(sha)));
      assert.ok(
        env.requestOptions.every(
          (options) => options.token === env.state.token,
        ),
      );
      assert.ok(
        env.requestOptions.every(
          (options) => options.retry.signal === controller.signal,
        ),
      );
      env.unchanged();
    });
  }
  await test("fresh pinned install lists the skill from the resolved tree", async (env) => {
    const blob = (name, digit) => ({
      path: `${skill.path}/${name}`,
      sha: digit.repeat(40),
      type: "blob",
      mode: "100644",
    });
    env.state.revisionEntries = [
      treeEntry,
      blob("SKILL.md", "1"),
      blob("new.txt", "2"),
      {
        path: `${skill.path}/assets`,
        sha: "3".repeat(40),
        type: "tree",
        mode: "040000",
      },
      blob("assets/nested.txt", "4"),
    ];
    const result = await env.runFresh();
    assert.equal(result.status, "ok");
    assert.ok(
      env.requests.every((url) => !url.includes("/contents/")),
      "a resolved tree makes the Contents API unnecessary",
    );
    const installed = path.join(env.rootPath, result.installedPath);
    assert.ok(fs.existsSync(path.join(installed, "SKILL.md")));
    assert.equal(
      fs.readFileSync(path.join(installed, "new.txt"), "utf8"),
      "upstream companion",
    );
    assert.ok(fs.existsSync(path.join(installed, "assets", "nested.txt")));
    assert.ok(env.requests.slice(2).every((url) => url.includes(sha)));
  });
  for (const failure of [403, 404, 429, 500, "malformed", "network"]) {
    await test(`revision ${failure} preserves legacy install without a baseline`, async (env) => {
      env.state.fetchHook = (url) => {
        if (url.includes("/commits/")) {
          if (failure === "network") {
            throw new TypeError("fetch failed");
          }
          return env.response({}, typeof failure === "number" ? failure : 200);
        }
      };
      const result = await env.runFresh();
      assert.equal(result.status, "ok");
      assert.equal(
        env.readFreshMeta(result.installedPath).sourceRevision,
        undefined,
      );
      assert.ok(env.requests.some((url) => url.includes("?ref=main")));
      assert.ok(env.requests.every((url) => !url.includes(sha)));
      env.unchanged();
    });
  }
  for (const outcome of ["partial", "unsafe", "placeholder"]) {
    await test(`fresh pinned ${outcome} has no authoritative baseline`, async (env) => {
      env.state.revisionEntries = [treeEntry];
      env.state.fetchHook = (url) => {
        if (outcome === "partial" && url.endsWith("new.txt")) {
          return env.response("failed", 500);
        }
        if (outcome === "unsafe" && url.includes("/contents/")) {
          return env.response([
            {
              name: "SKILL.md",
              type: "file",
              download_url: "https://example.invalid/stale",
            },
            {
              name: "../unsafe",
              type: "file",
              download_url: "https://example.invalid/unsafe",
            },
          ]);
        }
        if (outcome === "placeholder" && url.endsWith("SKILL.md")) {
          return env.response("failed", 404);
        }
      };
      if (outcome === "placeholder") {
        await assert.rejects(env.runFresh());
      } else {
        const result = await env.runFresh();
        assert.equal(result.status, outcome === "partial" ? "partial" : "ok");
        if (outcome === "unsafe") {
          assert.ok(result.skippedUnsafeEntries.length > 0);
        }
      }
      assert.equal(env.readFreshMeta().sourceRevision, undefined);
      assert.ok(env.requests.slice(2).every((url) => url.includes(sha)));
      env.unchanged();
    });
  }
  await test("fresh single-file install pins a blob baseline", async (env) => {
    const remotePath = "demo.MD";
    env.state.revisionEntries = [
      { ...treeEntry, path: remotePath, type: "blob", mode: "100644" },
    ];
    env.state.fetchHook = (url) =>
      url.endsWith(`/${remotePath}`) ? env.response(content) : undefined;
    const result = await env.runFresh({}, { ...skill, path: remotePath });
    assert.equal(result.status, "ok");
    assert.deepEqual(env.readFreshMeta(result.installedPath).sourceRevision, {
      ...revision,
      remotePath,
      kind: "blob",
    });
    assert.equal(
      env.requests[2],
      `https://raw.githubusercontent.com/owner/repo/${sha}/${remotePath}`,
    );
  });
  await test("bulk callers can share one resolver snapshot without a global cache", async (env) => {
    const second = { ...skill, name: "second", path: "skills/second" };
    env.state.revisionEntries = [
      treeEntry,
      { ...treeEntry, path: second.path },
    ];
    const resolveSourceRevision = env.createRevisionResolver();
    const results = await Promise.all([
      env.runFresh({ resolveSourceRevision }),
      env.runFresh({ resolveSourceRevision }, second),
    ]);
    assert.equal(
      env.requests.filter((url) => url.includes("/commits/")).length,
      1,
    );
    assert.equal(
      env.requests.filter((url) => url.includes("/git/trees/")).length,
      1,
    );
    for (const result of results) {
      assert.equal(result.status, "ok");
      assert.equal(
        env.readFreshMeta(result.installedPath).sourceRevision.commitSha,
        sha,
      );
    }
    await env.runFresh({}, { ...skill, name: "third" });
    assert.equal(
      env.requests.filter((url) => url.includes("/commits/")).length,
      2,
    );
  });
  await test("explicit revision bypasses discovery and retains exact pinned requests", async (env) => {
    const result = await env.runFresh({
      downloadTarget,
      sourceRevision: revision,
      resolveSourceRevision: async () => {
        throw new Error("Must not resolve");
      },
    });
    assert.equal(result.status, "ok");
    assert.deepEqual(
      env.readFreshMeta(result.installedPath).sourceRevision,
      revision,
    );
    assert.ok(env.requests.every((url) => url.includes(sha)));
  });
  for (const options of [
    { sourceRevision: revision },
    { downloadTarget, sourceRevision: { ...revision, commitSha: "main" } },
    { downloadTarget, sourceRevision: { ...revision, owner: "other" } },
    {
      downloadTarget,
      sourceRevision: { ...revision, remotePath: "elsewhere" },
    },
    {
      downloadTarget,
      resolveSourceRevision: async () => ({ ...revision, owner: "other" }),
    },
  ]) {
    await test("invalid explicit or injected revision is refused before downloads", async (env) => {
      await assert.rejects(
        env.runFresh(options),
        /Invalid skill source revision/,
      );
      assert.equal(env.requests.length, 0);
      assert.equal(fs.existsSync(path.join(env.rootPath, "demo")), false);
      env.unchanged();
    });
  }
  await test("metadata scanner excludes staged and backup transaction directories", async (env) => {
    const staged = path.join(
      env.rootPath,
      ".skill-update-fixture",
      "download",
      "demo",
    );
    fs.mkdirSync(staged, { recursive: true });
    fs.writeFileSync(path.join(staged, "SKILL.md"), content);
    fs.writeFileSync(
      path.join(staged, ".skill-meta.json"),
      JSON.stringify({ ...env.meta, name: "staged" }),
    );
    const installed = await env.installer.getInstalledSkillsWithMeta(
      uri(env.rootPath),
    );
    assert.deepEqual(
      Array.from(installed, (meta) => meta.relativePath),
      [env.installedPath],
    );
  });
  await test("pinned recursive update replaces edits and deleted files, preserving nested path and flags", async (env) => {
    const result = await env.run();
    assert.equal(result.status, "ok");
    assert.equal(result.installedRoot, env.rootPath);
    assert.equal(result.installedPath, env.installedPath);
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      content,
    );
    assert.equal(
      fs.existsSync(path.join(env.destination, "removed.txt")),
      false,
    );
    assert.equal(
      fs.readFileSync(path.join(env.destination, "assets/nested.txt"), "utf8"),
      "upstream companion",
    );
    const saved = JSON.parse(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
    );
    assert.deepEqual(saved.sourceRevision, revision);
    assert.equal(saved.customWhenToUse, env.meta.customWhenToUse);
    assert.equal(saved.registrationDisabled, true);
    assert.equal(saved.description_ja, "インストール時の訳");
    assert.equal(saved.relativePath, env.installedPath);
    assert.notEqual(saved.installedAt, env.meta.installedAt);
    assert.ok(env.requests.length >= 5);
    assert.ok(env.requests.every((url) => url.includes(sha)));
    assert.equal(
      (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
      0,
    );
    env.clean();
  });
  for (const failure of [
    "partial",
    "network",
    "cancel",
    "placeholder",
    "unsafe",
  ]) {
    await test(`${failure} preserves original bytes and revision`, async (env) => {
      let cancelled = false;
      env.state.fetchHook = (url) => {
        if (failure === "network") {
          throw new TypeError("fetch failed");
        }
        if (failure === "partial" && url.endsWith("new.txt")) {
          return env.response("failed", 500);
        }
        if (failure === "cancel" && url.endsWith("SKILL.md")) {
          cancelled = true;
        }
        if (failure === "placeholder" && url.endsWith("SKILL.md")) {
          return env.response("failed", 404);
        }
        if (failure === "unsafe" && url.includes("api.github.com")) {
          return env.response([
            {
              name: "../evil",
              type: "file",
              download_url: "https://example.invalid",
            },
          ]);
        }
      };
      await assert.rejects(env.run({ isCancelled: () => cancelled }));
      env.unchanged();
      env.clean();
    });
  }
  await test("pre-aborted signal performs no downloads or modification", async (env) => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(env.run({ signal: controller.signal }), {
      name: "AbortError",
    });
    assert.equal(env.requests.length, 0);
    env.unchanged();
    env.clean();
  });
  for (const filePath of ["demo.md", "demo.MD"]) {
    await test(`single file ${filePath} update pins SHA and keeps installed location`, async (env) => {
      env.state.fetchHook = () => env.response(content);
      const fileRevision = { ...revision, remotePath: filePath, kind: "blob" };
      const fileMeta = {
        ...env.meta,
        remotePath: filePath,
        sourceRevision: {
          ...env.meta.sourceRevision,
          remotePath: filePath,
          kind: "blob",
        },
      };
      fs.writeFileSync(
        path.join(env.destination, ".skill-meta.json"),
        JSON.stringify(fileMeta),
      );
      const result = await env.installer.installSkillUpdate(
        { ...skill, path: filePath },
        uri(env.rootPath),
        env.context,
        env.root,
        fileMeta,
        fileRevision,
      );
      assert.equal(result.status, "ok");
      assert.equal(result.installedPath, env.installedPath);
      assert.deepEqual(env.requests, [
        `https://raw.githubusercontent.com/owner/repo/${sha}/${filePath}`,
      ]);
      env.clean();
    });
  }
  await test("legacy metadata gains a revision only after successful sync", async (env) => {
    delete env.meta.sourceRevision;
    fs.writeFileSync(
      path.join(env.destination, ".skill-meta.json"),
      JSON.stringify(env.meta),
    );
    assert.equal((await env.run()).status, "ok");
    const saved = JSON.parse(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
    );
    assert.deepEqual(saved.sourceRevision, revision);
    assert.equal(saved.customWhenToUse, env.meta.customWhenToUse);
    assert.equal(saved.registrationDisabled, true);
    env.clean();
  });
  await test("custom settings changed during download are preserved", async (env) => {
    env.state.fetchHook = () => {
      fs.writeFileSync(
        path.join(env.destination, ".skill-meta.json"),
        JSON.stringify({
          ...env.meta,
          customWhenToUse: "changed during download",
          registrationDisabled: false,
        }),
      );
    };
    assert.equal((await env.run()).status, "ok");
    const saved = JSON.parse(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
    );
    assert.equal(saved.customWhenToUse, "changed during download");
    assert.equal(saved.registrationDisabled, false);
    assert.deepEqual(saved.sourceRevision, revision);
    env.clean();
  });
  await test("custom settings changed right before the swap are carried over", async (env) => {
    const result = await env.run({
      beforeSwap: async () => {
        fs.writeFileSync(
          path.join(env.destination, ".skill-meta.json"),
          JSON.stringify({
            ...env.meta,
            customWhenToUse: "changed before swap",
            description_ja: "入れ替え直前の訳",
          }),
        );
      },
    });
    assert.equal(result.status, "ok");
    const saved = JSON.parse(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
    );
    assert.equal(saved.customWhenToUse, "changed before swap");
    assert.equal(saved.description_ja, "入れ替え直前の訳");
    assert.deepEqual(saved.sourceRevision, revision);
    env.clean();
  });
  await test("custom settings changed during the backup rename restore the original", async (env) => {
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        fs.writeFileSync(
          path.join(env.destination, ".skill-meta.json"),
          JSON.stringify({ ...env.meta, customWhenToUse: "changed at rename" }),
        );
      }
    };
    await assert.rejects(env.run(), /installed skill changed/);
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      "locally edited original",
    );
    assert.equal(
      JSON.parse(
        fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
      ).customWhenToUse,
      "changed at rename",
    );
    env.clean();
  });
  await test("source metadata changed during the backup rename is preserved", async (env) => {
    const changed = JSON.stringify({ ...env.meta, source: "new-owner" });
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        fs.writeFileSync(
          path.join(env.destination, ".skill-meta.json"),
          changed,
        );
      }
    };
    await assert.rejects(env.run(), /installed skill changed/);
    assert.equal(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
      changed,
    );
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      "locally edited original",
    );
    env.clean();
  });
  await test("malformed metadata introduced during the backup rename is preserved", async (env) => {
    delete env.meta.customWhenToUse;
    delete env.meta.registrationDisabled;
    fs.writeFileSync(
      path.join(env.destination, ".skill-meta.json"),
      JSON.stringify(env.meta),
    );
    const changed = "{ invalid metadata";
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        fs.writeFileSync(
          path.join(env.destination, ".skill-meta.json"),
          changed,
        );
      }
    };
    await assert.rejects(env.run(), /installed skill changed/);
    assert.equal(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
      changed,
    );
    env.clean();
  });
  await test("declining confirmation does not download or change the old copy", async (env) => {
    await assert.rejects(env.run({ confirmReplace: async () => false }), {
      name: "AbortError",
    });
    assert.equal(env.requests.length, 0);
    env.unchanged();
    env.clean();
  });
  await test("a dirty document in the selected directory blocks replacement", async (env) => {
    env.state.textDocuments.push({
      isDirty: true,
      uri: uri(path.join(env.destination, "SKILL.md")),
    });
    await assert.rejects(env.run(), /unsaved edits/);
    assert.equal(env.requests.length, 0);
    env.unchanged();
    env.clean();
  });

  await test("an edit through a linked path during the swap restores the original", async (env) => {
    const alias = path.join(path.dirname(env.rootPath), "alias");
    fs.symlinkSync(env.rootPath, alias, "junction");
    const document = {
      isDirty: false,
      uri: uri(path.join(alias, "group", "original-name", "SKILL.md")),
    };
    env.state.textDocuments.push(document);
    env.state.afterRenameHook = (from) => {
      if (from.fsPath === env.destination) document.isDirty = true;
    };
    await assert.rejects(env.run(), /installed skill changed/);
    env.unchanged();
    env.clean();
  });

  await test("uninstall is refused while the same skill is being updated", async (env) => {
    let refused;
    env.state.renameHook = async (from) => {
      if (from.fsPath === env.destination) {
        refused = env.installer.uninstallSkillByPath(
          env.installedPath,
          env.root.rootUri,
          env.root.rootUri,
        );
        await refused.catch(() => undefined);
      }
    };
    const result = await env.run();
    assert.equal(result.status, "ok");
    await assert.rejects(refused, /test message/);
    assert.ok(fs.existsSync(path.join(env.destination, "SKILL.md")));
  });

  await test("a dirty document with a double-dot prefix blocks replacement", async (env) => {
    env.state.textDocuments.push({
      isDirty: true,
      uri: uri(path.join(env.destination, "..notes", "draft.md")),
    });
    await assert.rejects(env.run());
    assert.equal(env.requests.length, 0);
    env.unchanged();
  });

  for (const scenario of [
    "bundled",
    "scannable",
    "added",
    "removed",
    "independent",
    "modified",
    "extra",
    "unknown",
    "stage-unknown",
    "truncated",
    "legacy",
    "unavailable",
    "declined",
  ]) {
    await test(`nested template ${scenario} respects source ownership`, async (env) => {
      const relative =
        scenario === "scannable"
          ? "assets/inbox/SKILL.md"
          : "assets/workspace-skills/inbox/SKILL.md";
      const child = path.join(env.destination, relative);
      const originalTemplate = "previous bundled template";
      const templateSha = createHash("sha1")
        .update(`blob ${Buffer.byteLength(originalTemplate)}\0`)
        .update(originalTemplate)
        .digest("hex");
      if (scenario !== "added") {
        fs.mkdirSync(path.dirname(child), { recursive: true });
        fs.writeFileSync(child, scenario === "modified" ? "independent local template" : originalTemplate);
      }
      if (scenario === "extra") {
        fs.writeFileSync(path.join(path.dirname(child), "personal.md"), "personal data");
      }
      if (scenario === "independent") {
        fs.writeFileSync(
          path.join(path.dirname(child), ".skill-meta.json"),
          "{}",
        );
      }
      if (scenario === "legacy") {
        delete env.meta.sourceRevision;
        fs.writeFileSync(
          path.join(env.destination, ".skill-meta.json"),
          JSON.stringify(env.meta),
        );
      }
      env.state.fetchHook = async (url) => {
        if (url.includes("/git/trees/")) {
          if (scenario === "unavailable") return env.response({}, 403);
          const treeSha = url.split("/git/trees/")[1].split("?")[0];
          return env.response({
            sha: treeSha,
            truncated: scenario === "truncated",
            tree:
              scenario === "unknown" ||
              (scenario === "stage-unknown" && treeSha === revision.contentSha)
                ? []
                : [{ path: relative, type: "blob", mode: "100644", sha: templateSha }],
          });
        }
        if (
          ["bundled", "scannable", "added", "stage-unknown"].includes(
            scenario,
          ) &&
          url.includes("/contents/skills/demo/assets")
        ) {
          if (url.includes("/inbox?")) {
            return env.response([
              {
                name: "SKILL.md",
                type: "file",
                download_url: "https://example.invalid/template",
              },
            ]);
          }
          return env.response([
            {
              name:
                scenario === "scannable" || url.includes("/workspace-skills?")
                  ? "inbox"
                  : "workspace-skills",
              type: "dir",
            },
          ]);
        }
      };
      if (["bundled", "scannable", "added", "removed"].includes(scenario)) {
        const result = await env.run();
        assert.equal(result.status, "ok");
        assert.equal(fs.existsSync(child), scenario !== "removed");
        if (scenario !== "removed")
          assert.equal(fs.readFileSync(child, "utf8"), content);
        if (scenario === "scannable") {
          const metas = await env.installer.getInstalledSkillsWithMeta(
            uri(env.rootPath),
            env.root.rootUri,
          );
          assert.equal(metas.length, 1);
          await env.installer.refreshSkillMetadata(
            uri(env.rootPath),
            env.root.rootUri,
          );
          assert.equal(
            fs.existsSync(path.join(path.dirname(child), ".skill-meta.json")),
            false,
          );
          const nestedIndependent = path.join(path.dirname(child), "independent");
          fs.mkdirSync(nestedIndependent);
          fs.writeFileSync(path.join(nestedIndependent, "SKILL.md"), "independent");
          fs.writeFileSync(path.join(nestedIndependent, ".skill-meta.json"),
            JSON.stringify({ name: "independent", source: "other", remotePath: "independent" }));
          Object.assign(env.meta, JSON.parse(fs.readFileSync(
            path.join(env.destination, ".skill-meta.json"), "utf8")));
          await assert.rejects(env.run(), /Nested skill ownership/);
          assert.equal(fs.readFileSync(path.join(nestedIndependent, "SKILL.md"), "utf8"), "independent");
          fs.rmSync(nestedIndependent, { recursive: true });
          fs.writeFileSync(
            path.join(path.dirname(child), ".skill-meta.json"),
            JSON.stringify({
              name: "independent-inbox",
              source: "other",
              remotePath: "inbox",
            }),
          );
          const independent = await env.installer.getInstalledSkillsWithMeta(
            uri(env.rootPath),
            env.root.rootUri,
          );
          assert.equal(independent.length, 2);
          assert.equal(
            (await env.runFresh({ downloadTarget, sourceRevision: revision }))
              .status,
            "ok",
          );
          assert.deepEqual(env.readFreshMeta().bundledSkillPaths, [relative]);
          const afterFresh = await env.installer.getInstalledSkillsWithMeta(
            uri(env.rootPath),
            env.root.rootUri,
          );
          assert.ok(
            !afterFresh.some(
              (meta) => meta.relativePath === "demo/assets/inbox",
            ),
          );
          const freshIndependent = path.join(env.rootPath, "demo", "assets", "inbox", "independent");
          fs.mkdirSync(freshIndependent);
          fs.writeFileSync(path.join(freshIndependent, "SKILL.md"), "independent");
          fs.writeFileSync(path.join(freshIndependent, ".skill-meta.json"),
            JSON.stringify({ name: "independent", source: "other", remotePath: "independent" }));
          const descendants = await env.installer.getInstalledSkillsWithMeta(
            uri(env.rootPath), env.root.rootUri,
          );
          assert.ok(descendants.some((meta) =>
            meta.relativePath === "demo/assets/inbox/independent"));
        }
      } else {
        const originalMeta = fs.readFileSync(
          path.join(env.destination, ".skill-meta.json"),
        );
        await assert.rejects(
          env.run(
            scenario === "declined"
              ? { confirmReplace: async () => false }
              : undefined,
          ),
        );
        assert.equal(fs.readFileSync(child, "utf8"),
          scenario === "modified" ? "independent local template" : originalTemplate);
        if (scenario === "extra") {
          assert.equal(fs.readFileSync(path.join(path.dirname(child), "personal.md"), "utf8"), "personal data");
        }
        assert.ok(
          originalMeta.equals(
            fs.readFileSync(path.join(env.destination, ".skill-meta.json")),
          ),
        );
        if (scenario !== "stage-unknown") {
          assert.ok(!env.requests.some((url) => url.includes("/contents/")));
        }
        if (scenario === "declined") assert.equal(env.requests.length, 0);
      }
      env.clean();
    });
  }
  await test("files over the hashing limit do not block an update", async (env) => {
    fs.writeFileSync(
      path.join(env.destination, "big.bin"),
      Buffer.alloc(11 * 1024 * 1024),
    );
    assert.equal((await env.run()).status, "ok");
    assert.equal(fs.existsSync(path.join(env.destination, "big.bin")), false);
    env.clean();
  });
  await test("entry-limit overflow compares files by size and mtime", async (env) => {
    const virtualRoot = path.join(env.temporary, "virtual-snapshot");
    const directories = Array.from(
      { length: 99_999 },
      (_, index) => `a-${String(index).padStart(5, "0")}`,
    );
    const overflowFile = "z-overflow.txt";
    const originalLstat = fs.promises.lstat;
    const originalReaddir = fs.promises.readdir;
    let overflowMtime = 100;
    const isVirtualPath = (filePath) => {
      const resolved = path.resolve(String(filePath));
      return (
        resolved === virtualRoot ||
        resolved.startsWith(`${virtualRoot}${path.sep}`)
      );
    };
    const stat = (directory, size = 0, mtimeMs = 1) => ({
      isDirectory: () => directory,
      isFile: () => !directory,
      size,
      mtimeMs,
    });
    fs.promises.lstat = async (filePath, ...args) => {
      const resolved = path.resolve(String(filePath));
      if (!isVirtualPath(resolved)) {
        return originalLstat.call(fs.promises, filePath, ...args);
      }
      if (
        resolved === virtualRoot ||
        path.basename(resolved).startsWith("a-")
      ) {
        return stat(true);
      }
      return stat(false, 10, overflowMtime);
    };
    fs.promises.readdir = async (directory, ...args) => {
      const resolved = path.resolve(String(directory));
      if (resolved === virtualRoot) {
        return [...directories, overflowFile];
      }
      if (isVirtualPath(resolved)) {
        return [];
      }
      return originalReaddir.call(fs.promises, directory, ...args);
    };
    try {
      const snapshot = await env.installer.snapshotSkillDirectory(
        virtualRoot,
        () => {},
      );
      overflowMtime += 1;
      assert.notEqual(
        await env.installer.snapshotSkillDirectory(virtualRoot, () => {}),
        snapshot,
      );
    } finally {
      fs.promises.lstat = originalLstat;
      fs.promises.readdir = originalReaddir;
    }
  });
  await test("an oversized file changed during download stops the replacement", async (env) => {
    const big = path.join(env.destination, "big.bin");
    fs.writeFileSync(big, Buffer.alloc(11 * 1024 * 1024));
    env.state.fetchHook = () => {
      fs.writeFileSync(big, Buffer.alloc(11 * 1024 * 1024, 1));
      const later = new Date(Date.now() + 60_000);
      fs.utimesSync(big, later, later);
    };
    await assert.rejects(env.run(), /installed skill changed/);
    assert.equal(fs.readFileSync(big)[0], 1);
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      "locally edited original",
    );
    env.clean();
  });
  await test("a save during the backup rename is restored with the old metadata", async (env) => {
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        fs.writeFileSync(
          path.join(env.destination, "SKILL.md"),
          "saved during rename",
        );
      }
    };
    await assert.rejects(env.run(), /installed skill changed/);
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      "saved during rename",
    );
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
      ),
      env.meta,
    );
    env.clean();
  });
  await test("changed on-disk owner during download is not overwritten", async (env) => {
    const changed = JSON.stringify({ ...env.meta, source: "new-owner" });
    env.state.fetchHook = () => {
      fs.writeFileSync(path.join(env.destination, ".skill-meta.json"), changed);
    };
    await assert.rejects(env.run(), /ownership changed/);
    assert.equal(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
      changed,
    );
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      "locally edited original",
    );
    env.clean();
  });
  await test("cancellation after backup rename restores original", async (env) => {
    const controller = new AbortController();
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        controller.abort();
      }
    };
    await assert.rejects(env.run({ signal: controller.signal }), {
      name: "AbortError",
    });
    env.unchanged();
    assert.equal(
      (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
      0,
    );
    env.clean();
  });
  await test("cancellation with failed rollback retains the original backup", async (env) => {
    const controller = new AbortController();
    env.state.renameHook = (from) => {
      if (from.fsPath === env.destination) {
        controller.abort();
      } else if (from.fsPath.endsWith(`${path.sep}backup`)) {
        throw new Error("rollback failed");
      }
    };
    let recovery;
    await assert.rejects(env.run({ signal: controller.signal }), (error) => {
      recovery = error;
      return error instanceof env.installer.SkillUpdateRecoveryRequiredError;
    });
    assert.equal(
      fs.readFileSync(path.join(recovery.backupPath, "SKILL.md"), "utf8"),
      "locally edited original",
    );
    assert.equal(
      JSON.parse(
        fs.readFileSync(
          path.join(recovery.backupPath, ".skill-meta.json"),
          "utf8",
        ),
      ).sourceRevision.commitSha,
      "c".repeat(40),
    );
    const records = await env.recovery.listSkillUpdateRecoveries(env.context);
    assert.equal(records.length, 1);
    assert.equal(records[0].backupPath, recovery.backupPath);
    await assert.rejects(env.run(), /recovery required/);
  });
  await test("retrying an incomplete pinned install keeps the pinned revision", async (env) => {
    let failures = 2; // 取得は内部でもう一度試される
    env.state.fetchHook = (url) =>
      url.endsWith("SKILL.md") && failures-- > 0
        ? env.response("failure", 500)
        : undefined;
    // i18n の stub はすべて同じ文言なので、最初の選択肢（再試行）になる
    env.state.errorChoice = "test message";
    const result = await env.runFresh({
      interactive: true,
      downloadTarget: {
        owner: revision.owner,
        repo: revision.repo,
        remotePath: revision.remotePath,
        branch: "main",
      },
      sourceRevision: revision,
    });
    assert.equal(result.status, "ok");
    assert.equal(env.readFreshMeta().sourceRevision.commitSha, revision.commitSha);
  });
  await test("retrying an incomplete install keeps a copy edited in the meantime", async (env) => {
    let failures = 2;
    env.state.fetchHook = (url) =>
      url.endsWith("SKILL.md") && failures-- > 0
        ? env.response("failure", 500)
        : undefined;
    const skillMd = path.join(env.rootPath, "demo", "SKILL.md");
    const snapshot = () => env.readFreshMeta().incompleteSnapshot;
    // 通知が出ている間に手で直してから「再試行」を押す
    Object.defineProperty(env.state, "errorChoice", {
      get() {
        fs.writeFileSync(skillMd, "---\nname: demo\n---\nfixed by hand");
        return "test message";
      },
    });
    await assert.rejects(env.runFresh({ interactive: true }), /incomplete/i);
    assert.match(fs.readFileSync(skillMd, "utf8"), /fixed by hand/);
    assert.ok(snapshot(), "the incomplete copy records what was written");
    assert.equal(
      await env.installer.detectIncompleteCopyEdits(
        path.dirname(skillMd),
        snapshot(),
      ),
      "edited",
    );
    assert.equal(
      await env.installer.detectIncompleteCopyEdits(
        path.dirname(skillMd),
        undefined,
      ),
      "unverified",
    );
  });
  await test("restore never writes over another copy and leaves nothing on failure", async (env) => {
    const demo = path.join(env.rootPath, "demo");
    const pinned = {
      downloadTarget: {
        owner: revision.owner,
        repo: revision.repo,
        remotePath: revision.remotePath,
        branch: "main",
      },
      sourceRevision: revision,
    };
    const restore = () =>
      env.installer.restoreSkill(
        skill,
        uri(env.rootPath),
        env.context,
        env.root,
        pinned,
        { customWhenToUse: "kept text" },
      );
    const occupied = (error) =>
      error.constructor.name === "SkillTargetOccupiedError";
    const write = () => {
      fs.mkdirSync(demo, { recursive: true });
      fs.writeFileSync(path.join(demo, "SKILL.md"), "newer copy");
    };
    const assertKept = () => {
      assert.deepEqual(fs.readdirSync(demo), ["SKILL.md"]);
      assert.equal(fs.readFileSync(path.join(demo, "SKILL.md"), "utf8"), "newer copy");
      env.clean();
      fs.rmSync(demo, { recursive: true });
    };

    write();
    await assert.rejects(restore(), occupied);
    assertKept();

    // 取得の途中で別の場所から入った場合も残る
    env.state.fetchHook = () => {
      write();
      return undefined;
    };
    await assert.rejects(restore(), occupied);
    assertKept();

    env.state.fetchHook = (url) =>
      url.endsWith("new.txt") ? env.response("failure", 500) : undefined;
    await assert.rejects(restore());
    assert.equal(fs.existsSync(demo), false);
    env.clean();

    env.state.fetchHook = undefined;
    await restore();
    assert.equal(env.readFreshMeta().customWhenToUse, "kept text");
    env.clean();
  });
  await test("a staged reinstall keeps the old copy until the new one is complete", async (env) => {
    const demo = path.join(env.rootPath, "demo");
    const reinstall = (extra = {}) =>
      env.installer.reinstallSkillStaged(
        skill,
        uri(env.rootPath),
        env.context,
        env.root,
        env.installedPath,
        { resolveSourceRevision: async () => revision, ...extra },
      );
    const oldSkill = () =>
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8");
    const assertUntouched = () => {
      assert.equal(oldSkill(), "locally edited original");
      assert.deepEqual(
        env.state.deletes.filter(([target]) => target === env.destination),
        [],
      );
      env.clean();
    };

    env.state.sourceBranch = "main";
    env.state.fetchHook = (url) =>
      url.endsWith("new.txt") ? env.response("failure", 500) : undefined;
    await assert.rejects(reinstall());
    assert.equal(fs.existsSync(demo), false);
    assertUntouched();

    env.state.fetchHook = undefined;
    env.state.textDocuments = [
      { isDirty: true, uri: uri(path.join(env.destination, "SKILL.md")) },
    ];
    await assert.rejects(
      reinstall(),
      (error) => error.constructor.name === "SkillUpdateConflictError",
    );
    assertUntouched();
    env.state.textDocuments = [];

    const approved = await env.installer.snapshotSkillForReinstall(
      env.destination,
    );
    fs.writeFileSync(path.join(env.destination, "later.txt"), "saved later");
    await assert.rejects(
      reinstall({ expectedSnapshot: approved }),
      (error) => error.constructor.name === "SkillUpdateConflictError",
    );
    assertUntouched();
    fs.rmSync(path.join(env.destination, "later.txt"));

    // 引き継いだ後に保存された説明は、置き換えずに残す
    const metaFile = path.join(env.destination, ".skill-meta.json");
    env.state.writeHook = (target) => {
      if (
        target.fsPath.includes(`stage${path.sep}`) &&
        target.fsPath.endsWith(".skill-meta.json") &&
        fs.readFileSync(target.fsPath, "utf8").includes("my custom text")
      ) {
        fs.writeFileSync(
          metaFile,
          JSON.stringify({ ...env.meta, customWhenToUse: "saved during swap" }),
        );
      }
    };
    await assert.rejects(
      reinstall(),
      (error) => error.constructor.name === "SkillUpdateConflictError",
    );
    env.state.writeHook = undefined;
    assert.match(fs.readFileSync(metaFile, "utf8"), /saved during swap/);
    fs.writeFileSync(metaFile, JSON.stringify(env.meta));
    assertUntouched();
    // 配置できなければ、新しい版を復旧記録に残して確認コマンドで置けるようにする
    env.state.afterDeleteHook = (target) => {
      if (target.fsPath === env.destination) {
        fs.mkdirSync(path.join(env.destination, "blocker"), { recursive: true });
      }
    };
    await assert.rejects(
      reinstall(),
      (error) => error.constructor.name === "SkillReinstallPlaceError",
    );
    env.state.afterDeleteHook = undefined;
    fs.rmSync(env.destination, { recursive: true });
    const [record] = await env.recovery.listSkillUpdateRecoveries(env.context);
    assert.equal(record.targetPath, env.destination);
    assert.ok(
      fs.existsSync(path.join(record.transactionPath, "slot-empty")),
      "the next start may place the new copy",
    );    assert.equal(
      fs.readFileSync(path.join(record.backupPath, "SKILL.md"), "utf8"),
      content,
    );
    await env.recovery.restoreSkillUpdateBackup(env.context, record);
    assert.equal(oldSkill(), content);
    fs.rmSync(env.destination, { recursive: true });
    fs.mkdirSync(env.destination);
    fs.writeFileSync(
      path.join(env.destination, "SKILL.md"),
      "locally edited original",
    );
    fs.writeFileSync(
      path.join(env.destination, ".skill-meta.json"),
      JSON.stringify(env.meta),
    );
    env.state.deletes.length = 0;
    // 戻した後の目印は、本来は確認コマンドが消す
    fs.rmSync(path.join(process.env.APPDATA, "agent-ninja", "skill-recovery"), {
      recursive: true,
      force: true,
    });

    const result = await reinstall();
    assert.equal(result.status, "ok");
    assert.equal(result.installedPath, env.installedPath);
    assert.equal(fs.existsSync(demo), false, "the folder keeps its place");
    assert.equal(oldSkill(), content);
    assert.deepEqual(
      env.state.deletes.filter(([target]) => target === env.destination),
      [[env.destination, true]],
      "the old copy goes to the Trash",
    );
    const meta = JSON.parse(
      fs.readFileSync(path.join(env.destination, ".skill-meta.json"), "utf8"),
    );
    assert.equal(meta.relativePath, env.installedPath);
    assert.equal(meta.customWhenToUse, "my custom text");
    assert.equal(meta.registrationDisabled, true);
    assert.deepEqual(
      fs.readdirSync(env.rootPath).filter((name) => name.startsWith(".")),
      [],
    );
  });
  await test("a folder named SKILL.md is not resolved to its parent", async (env) => {
    const { resolveManagedSkillDirUri } = env.installer;
    const resolve = () =>
      resolveManagedSkillDirUri(uri(env.rootPath), "group/SKILL.md").fsPath;
    assert.equal(resolve(), path.join(env.rootPath, "group"));
    fs.mkdirSync(path.join(env.rootPath, "group", "SKILL.md"));
    assert.equal(resolve(), path.join(env.rootPath, "group", "SKILL.md"));
    // 確認の間にそのフォルダが消えたら、親を消さずにやめる
    fs.rmdirSync(path.join(env.rootPath, "group", "SKILL.md"));
    await assert.rejects(
      env.installer.uninstallSkillByPath(
        "group/SKILL.md",
        uri(env.rootPath),
        uri(env.rootPath),
        { expectedDir: path.join(env.rootPath, "group", "SKILL.md") },
      ),
    );
    assert.equal(fs.existsSync(path.join(env.rootPath, "group")), true);
  });
  await test("partial staged install does not persist successful revision", async (env) => {
    env.state.fetchHook = (url) =>
      url.endsWith("new.txt") ? env.response("failure", 500) : undefined;
    const stagePath = path.join(env.temporary, "direct-stage");
    fs.mkdirSync(stagePath);
    const result = await env.installer.installSkill(
      skill,
      uri(stagePath),
      env.context,
      {
        ...env.root,
        rootUri: uri(stagePath),
        rootPath: stagePath,
      },
      {
        interactive: false,
        allowRetry: false,
        downloadTarget: {
          owner: revision.owner,
          repo: revision.repo,
          remotePath: revision.remotePath,
          branch: "main",
        },
        sourceRevision: revision,
      },
    );
    assert.equal(result.status, "partial");
    const saved = JSON.parse(
      fs.readFileSync(path.join(stagePath, "demo/.skill-meta.json"), "utf8"),
    );
    assert.equal(saved.sourceRevision, undefined);
    assert.ok(env.requests.every((url) => url.includes(sha)));
    env.unchanged();
    env.clean();
  });
  await test("failed switch restores original and removes stage", async (env) => {
    env.state.renameHook = (from) => {
      if (from.fsPath.includes(`${path.sep}stage${path.sep}`)) {
        throw new Error("switch failed");
      }
    };
    await assert.rejects(env.run(), /original was restored/);
    env.unchanged();
    env.clean();
  });
  await test("failed backup rename leaves original intact", async (env) => {
    env.state.renameHook = () => {
      throw new Error("rename failed");
    };
    await assert.rejects(env.run());
    env.unchanged();
    assert.equal(
      (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
      0,
    );
    env.clean();
  });
  await test("failed rollback retains the only original backup", async (env) => {
    env.state.renameHook = (from) => {
      if (from.fsPath !== env.destination) {
        throw new Error("rename failed");
      }
    };
    await assert.rejects(env.run(), /recovery required/);
    const transaction = fs
      .readdirSync(env.rootPath)
      .find((name) => name.startsWith(".skill-update-"));
    assert.ok(transaction);
    assert.equal(
      fs.readFileSync(
        path.join(env.rootPath, transaction, "backup/SKILL.md"),
        "utf8",
      ),
      "locally edited original",
    );
    assert.equal(
      JSON.parse(
        fs.readFileSync(
          path.join(env.rootPath, transaction, "backup/.skill-meta.json"),
        ),
      ).sourceRevision.commitSha,
      "c".repeat(40),
    );
    assert.equal(
      (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
      1,
    );
  });
  await test("failed record retirement retains both the new target and original backup", async (env) => {
    const originalRename = fs.promises.rename;
    fs.promises.rename = async (from, to) => {
      if (String(to).includes(`${path.sep}.finished-`)) {
        throw new Error("record retirement failed");
      }
      return originalRename.call(fs.promises, from, to);
    };
    try {
      let failure;
      await assert.rejects(env.run(), (error) => {
        failure = error;
        return error instanceof env.installer.SkillUpdateRecoveryRequiredError;
      });
      assert.equal(
        fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
        content,
      );
      assert.equal(
        fs.readFileSync(path.join(failure.backupPath, "SKILL.md"), "utf8"),
        "locally edited original",
      );
      assert.equal(
        (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
        1,
      );
      await assert.rejects(env.run(), /recovery required/);
    } finally {
      fs.promises.rename = originalRename;
    }
  });
  await test("a damaged recovery store refuses fresh installs and updates without downloads", async (env) => {
    const directory = env.recovery.getSkillRecoveryDirectory(env.context);
    fs.mkdirSync(path.join(directory, "invalid"), { recursive: true });
    await assert.rejects(
      env.run(),
      /recovery records cannot be safely read or written/,
    );
    await assert.rejects(
      env.runFresh(),
      /recovery records cannot be safely read or written/,
    );
    assert.equal(env.requests.length, 0);
    env.unchanged();
  });
  await test("a killed updater leaves a record, blocks retries, and allows explicit manual recovery", async (env) => {
    const child = fork(__filename, ["--interrupt-fixture", env.temporary], {
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    let stderr = "";
    let stopped = false;
    let hasExited = false;
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    const exited = new Promise((resolve) =>
      child.once("exit", (code, signal) => {
        hasExited = true;
        resolve({ code, signal });
      }),
    );
    const moved = new Promise((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error("Child did not move the backup")),
        20000,
      );
      child.once("message", (message) => {
        clearTimeout(deadline);
        resolve(message);
      });
      child.once("error", (error) => {
        clearTimeout(deadline);
        reject(error);
      });
      child.once("exit", () => {
        clearTimeout(deadline);
        reject(new Error(`Child exited before backup: ${stderr}`));
      });
    });
    const stopChild = () => {
      if (
        stopped ||
        hasExited ||
        child.exitCode !== null ||
        child.signalCode !== null
      )
        return;
      stopped = true;
      if (process.platform === "win32") {
        const stopped = spawnSync("powershell.exe", [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Stop-Process -Id ${child.pid} -Force`,
        ]);
        assert.equal(stopped.status, 0, stopped.stderr?.toString());
      } else {
        child.kill("SIGKILL");
      }
    };
    try {
      const message = await moved;
      assert.equal(message.type, "backup-moved");
      assert.equal(fs.existsSync(env.destination), false);
      const active = await env.recovery.listSkillUpdateRecoveries(env.context);
      assert.equal(active.length, 1);
      assert.equal(active[0].processId, child.pid);
      assert.equal(env.recovery.isSkillUpdateRecoveryInUse(active[0]), true);
      stopChild();
      await exited;
      const records = await env.recovery.listSkillUpdateRecoveries(env.context);
      assert.equal(records.length, 1);
      const [record] = records;
      assert.equal(record.processId, child.pid);
      assert.equal(env.recovery.isSkillUpdateRecoveryInUse(record), false);
      assert.equal(
        fs.readFileSync(path.join(record.backupPath, "SKILL.md"), "utf8"),
        "locally edited original",
      );
      await assert.rejects(env.run(), /recovery required/);
      await assert.rejects(
        env.installer.installSkill(
          { ...skill, name: "original-name" },
          uri(path.dirname(env.destination)),
          env.context,
          { ...env.root, rootUri: uri(path.dirname(env.destination)) },
          { interactive: false },
        ),
        /recovery required/,
      );
      assert.equal(env.requests.length, 0);
      fs.renameSync(record.backupPath, env.destination);
      await env.recovery.resolveSkillUpdateRecovery(env.context, record);
      env.unchanged();
      assert.equal(
        (await env.recovery.listSkillUpdateRecoveries(env.context)).length,
        0,
      );
      assert.equal(fs.existsSync(record.transactionPath), true);
    } finally {
      stopChild();
      await exited;
    }
  });
  await test("cleanup failure after swap remains successful", async (env) => {
    env.state.deleteHook = () => {
      throw new Error("cleanup failed");
    };
    assert.equal((await env.run()).status, "ok");
    assert.equal(
      fs.readFileSync(path.join(env.destination, "SKILL.md"), "utf8"),
      content,
    );
  });
  await test("concurrent destination and overlapping parent are locked", async (env) => {
    let release;
    let entered;
    const waiting = new Promise((resolve) => {
      entered = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    env.state.fetchHook = async () => {
      entered();
      await gate;
    };
    const pending = env.run();
    await waiting;
    try {
      await assert.rejects(env.run(), { name: "SkillFolderBusyError" });
      await assert.rejects(
        env.installer.installSkillUpdate(
          skill,
          uri(env.rootPath),
          env.context,
          env.root,
          { ...env.meta, relativePath: "group" },
          revision,
        ),
        { name: "SkillFolderBusyError" },
      );
    } finally {
      release();
    }
    await pending;
    env.clean();
  });
  await test("fresh install cannot overlap an in-flight update in the same host", async (env) => {
    env.state.sourceBranch = "main";
    const groupedRootPath = path.join(env.rootPath, "group");
    const groupedRoot = {
      ...env.root,
      rootUri: uri(groupedRootPath),
      rootPath: groupedRootPath,
    };
    const candidate = { ...skill, name: "original-name" };
    const result = await env.run({
      beforeSwap: async () => {
        await assert.rejects(
          env.installer.installSkill(
            candidate,
            uri(env.rootPath),
            env.context,
            groupedRoot,
            { interactive: false },
          ),
          { name: "SkillFolderBusyError" },
        );
      },
    });
    assert.equal(result.status, "ok");
    env.clean();
  });
  await test("update cannot overlap an in-flight fresh install in the same host", async (env) => {
    env.state.sourceBranch = "main";
    let release;
    let entered;
    const waiting = new Promise((resolve) => {
      entered = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    env.state.fetchHook = async () => {
      entered();
      await gate;
    };
    const groupedRootPath = path.join(env.rootPath, "group");
    const groupedRoot = {
      ...env.root,
      rootUri: uri(groupedRootPath),
      rootPath: groupedRootPath,
    };
    const pending = env.installer.installSkill(
      { ...skill, name: "original-name" },
      uri(env.rootPath),
      env.context,
      groupedRoot,
      { interactive: false },
    );
    await waiting;
    try {
      await assert.rejects(env.run(), { name: "SkillFolderBusyError" });
    } finally {
      release();
    }
    assert.equal((await pending).status, "ok");
  });
  for (const boundary of [
    "readOnly",
    "unmanaged",
    "traversal",
    "absolute",
    "owner",
    "remote",
    "parent",
    "child",
    "symlink",
  ]) {
    await test(`${boundary} boundary refuses mutation`, async (env) => {
      if (boundary === "readOnly") {
        env.root.isReadOnly = true;
      }
      if (boundary === "unmanaged") {
        env.root.isManaged = false;
      }
      if (boundary === "traversal") {
        env.meta.relativePath = "../outside";
      }
      if (boundary === "absolute") {
        env.meta.relativePath = "/group/original-name";
      }
      if (boundary === "owner") {
        env.meta.source = "someone-else";
      }
      if (boundary === "remote") {
        env.meta.remotePath = "another/skill";
      }
      if (boundary === "parent") {
        fs.writeFileSync(
          path.join(env.rootPath, "group/SKILL.md"),
          "parent skill",
        );
      }
      if (boundary === "child") {
        fs.mkdirSync(path.join(env.destination, "child"));
        fs.writeFileSync(
          path.join(env.destination, "child/SKILL.md"),
          "child skill",
        );
        fs.writeFileSync(
          path.join(env.destination, "child/.skill-meta.json"),
          "{}",
        );
      }
      if (boundary === "symlink") {
        const outside = path.join(env.temporary, "outside");
        fs.mkdirSync(outside);
        fs.symlinkSync(outside, path.join(env.rootPath, "escape"), "junction");
        env.meta.relativePath = "escape";
      }
      await assert.rejects(env.run());
      assert.equal(env.requests.length, 0);
      if (boundary === "child") {
        fs.rmSync(path.join(env.destination, "child"), { recursive: true });
      }
      env.unchanged();
      env.clean();
    });
  }
  console.log(`PASS ${passed} skill update transaction tests`);
}

const run =
  process.argv[2] === "--interrupt-fixture"
    ? (async () => {
        const env = harness(process.argv[3]);
        env.state.afterRenameHook = async (from, to) => {
          if (
            from.fsPath === env.destination &&
            path.basename(to.fsPath) === "backup"
          ) {
            process.send({ type: "backup-moved" });
            await new Promise((resolve) => setTimeout(resolve, 30000));
          }
        };
        await env.run();
        throw new Error(
          "Expected the parent to stop the child during the swap",
        );
      })()
    : main();

run.catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
