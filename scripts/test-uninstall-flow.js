const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ninja-uninstall-"));
const dialogs = [];
const toasts = [];
const errors = [];
let dialogAnswer = () => undefined;
let toastAnswer = () => undefined;

const vscodeStub = {
  env: { language: "en" },
  ProgressLocation: { Window: 10 },
  workspace: { getConfiguration: () => ({ get: (_key, value) => value }) },
  window: {
    withProgress: (_options, task) => task({ report: () => {} }),
    showWarningMessage: (message, options, ...actions) => {
      dialogs.push({ message, detail: options.detail, actions });
      return Promise.resolve(dialogAnswer(actions));
    },
    showInformationMessage: (message, ...actions) => {
      toasts.push({ message, actions });
      return Promise.resolve(toastAnswer(actions));
    },
    showErrorMessage: (message) => {
      errors.push(message);
      return Promise.resolve(undefined);
    },
  },
};

const originalLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === "vscode") {
    return vscodeStub;
  }
  return originalLoad.call(this, request, ...args);
};

const {
  assessUninstall,
  normalizeUninstallConfirmation,
  runUninstall,
} = require("./load-src-module").loadSrcModule("uninstallFlow");

const skillRoot = { rootUri: { fsPath: root }, displayPath: "skills" };

function writeSkill(folder, meta) {
  const skillDir = path.join(root, folder);
  fs.mkdirSync(skillDir, { recursive: true });
  if (meta) {
    fs.writeFileSync(
      path.join(skillDir, ".skill-meta.json"),
      JSON.stringify(meta),
    );
  }
  return { name: folder, root: skillRoot, relativePath: folder, skillDir };
}

const index = {
  sources: [{ id: "owner-repo" }],
  skills: [{ name: "alpha", source: "owner-repo", path: "skills/alpha" }],
};
const meta = {
  name: "alpha",
  source: "owner-repo",
  remotePath: "skills/alpha",
};
const assessDeps = (overrides = {}) => ({
  folderName: (skill) => skill.name,
  detectEdits: async () => "clean",
  hasUnsavedEdits: () => false,
  ...overrides,
});

async function testAssessment() {
  const target = writeSkill("alpha", meta);
  const clean = await assessUninstall(target, index, assessDeps());
  assert.strictEqual(clean.state, "clean");
  assert.strictEqual(clean.reinstall.skill.name, "alpha");

  for (const [state, overrides] of [
    ["edited", { detectEdits: async () => "edited" }],
    ["edited", { hasUnsavedEdits: () => true }],
    ["unverified", { detectEdits: async () => "unverified" }],
    // 入れ直すと別のフォルダになる
    ["unverified", { folderName: () => "other" }],
  ]) {
    const result = await assessUninstall(target, index, assessDeps(overrides));
    assert.strictEqual(result.state, state);
  }

  for (const lost of [
    writeSkill("self-made", undefined),
    writeSkill("local", { name: "local", source: "local" }),
    writeSkill("removed", { ...meta, remotePath: "skills/removed" }),
    writeSkill("gone-source", { ...meta, source: "someone-else" }),
  ]) {
    const result = await assessUninstall(lost, index, assessDeps());
    assert.strictEqual(result.state, "unavailable", lost.name);
    assert.strictEqual(result.reinstall, undefined);
  }

  // 記録した版が別のパスなら、入れ直しても同じ内容にならない
  const moved = writeSkill("moved", {
    ...meta,
    sourceRevision: { remotePath: "skills/old" },
  });
  assert.strictEqual(
    (await assessUninstall(moved, index, assessDeps({ folderName: () => "moved" })))
      .state,
    "unverified",
  );

  // 独自の使いどころは入れ直すと消えるので、編集とみなす
  const custom = writeSkill("custom", { ...meta, customWhenToUse: "mine" });
  assert.strictEqual(
    (await assessUninstall(custom, index, assessDeps({ folderName: () => "custom" })))
      .state,
    "edited",
  );

  // 内側に別管理のスキルがあれば、確認なしにしない
  const parent = writeSkill("parent", meta);
  writeSkill(path.join("parent", "child"), { name: "child", source: "local" });
  const withChild = await assessUninstall(
    parent,
    index,
    assessDeps({ folderName: () => "parent" }),
  );
  assert.strictEqual(withChild.state, "unverified");
  assert.deepStrictEqual(withChild.nested, ["child"]);

  // 中身が同じ書き直しは変化とみなさない
  const rewritten = writeSkill("rewritten", meta);
  const stable = await assessUninstall(
    rewritten,
    index,
    assessDeps({ folderName: () => "rewritten" }),
  );
  writeSkill("rewritten", { ...meta, whenToUse: "" });
  assert.strictEqual(await stable.unchanged(), true);

  // 内側に別の管理ルートがあれば、確認なしにしない
  const outer = await assessUninstall(
    writeSkill("outer", meta),
    index,
    assessDeps({ folderName: () => "outer", rootsInside: () => ["skills"] }),
  );
  assert.strictEqual(outer.state, "unverified");

  // 復旧待ちがあると入れ直せないので、確認なしにしない
  const pending = await assessUninstall(
    writeSkill("pending", meta),
    index,
    assessDeps({
      folderName: () => "pending",
      hasPendingRecovery: async () => true,
    }),
  );
  assert.strictEqual(pending.state, "unverified");
  assert.strictEqual(pending.reinstall, undefined);

  // 確認後に中身が変わったことが分かる
  const changing = writeSkill("changing", meta);
  const assessed = await assessUninstall(
    changing,
    index,
    assessDeps({ folderName: () => "changing" }),
  );
  assert.strictEqual(await assessed.unchanged(), true);
  fs.writeFileSync(path.join(changing.skillDir, "new.md"), "edit");
  assert.strictEqual(await assessed.unchanged(), false);
}

async function run(targets, states, options = {}) {
  dialogs.length = 0;
  toasts.length = 0;
  errors.length = 0;
  const removed = [];
  const reinstalled = [];
  const count = await runUninstall(targets, {
    mode: "auto",
    trashAvailable: true,
    assess: async (target) => {
      const state = states[target.name] || "clean";
      return state === "unavailable"
        ? { state }
        : { state, reinstall: { skill: { name: target.name }, meta: {} } };
    },
    remove: async (target, useTrash) => {
      removed.push([target.name, useTrash]);
    },
    reinstall: async (items) => {
      reinstalled.push(...items.map((item) => item.target.name));
    },
    afterRemove: async () => {},
    ...options,
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { count, removed, reinstalled };
}

async function testConfirmation() {
  const a = writeSkill("a");
  const b = writeSkill("b");
  const first = (actions) => actions[0];

  toastAnswer = first;
  let result = await run([a], {});
  assert.strictEqual(dialogs.length, 0, "clean skills are not confirmed");
  assert.deepStrictEqual(result.removed, [["a", true]]);
  assert.strictEqual(toasts[0].message, 'Uninstalled "a"');
  assert.deepStrictEqual(result.reinstalled, ["a"]);
  toastAnswer = () => undefined;

  dialogAnswer = () => undefined;
  result = await run([a], { a: "edited" });
  assert.strictEqual(result.count, 0, "cancel keeps the skill");
  assert.strictEqual(
    dialogs[0].message,
    '"a" has local edits. Reinstalling will not restore them. Move it to Trash?',
  );

  result = await run([a], {}, { mode: "always" });
  assert.strictEqual(dialogs[0].message, 'Move "a" to Trash?');

  result = await run([a], { a: "unavailable" }, { mode: "never" });
  assert.strictEqual(dialogs.length, 0);
  assert.strictEqual(result.count, 1);
  assert.deepStrictEqual(toasts[0].actions, []);

  dialogAnswer = first;
  result = await run([a], {}, { mode: "never", trashAvailable: false });
  assert.strictEqual(dialogs.length, 1, "no trash always asks");
  assert.deepStrictEqual(dialogs[0].actions, ["Delete Permanently"]);
  assert.deepStrictEqual(result.removed, [["a", false]]);

  dialogAnswer = (actions) => actions[1];
  result = await run([a, b], { b: "unavailable" }, { trashAvailable: false });
  assert.deepStrictEqual(dialogs[0].actions, [
    "Delete Permanently",
    "Delete Only Reinstallable",
  ]);
  result = await run([a], { a: "edited" }, { trashAvailable: false });
  assert.ok(dialogs[0].detail.startsWith('"a" has local edits.'));

  dialogAnswer = (actions) => actions[1];
  result = await run([a, b], { b: "unavailable" });
  assert.strictEqual(dialogs.length, 1, "one dialog for the selection");
  assert.deepStrictEqual(dialogs[0].actions, [
    "Move All",
    "Move Only Reinstallable",
  ]);
  assert.ok(dialogs[0].detail.endsWith(": b"));
  assert.deepStrictEqual(result.removed, [["a", true]]);

  // 親子を両方選んでも親を 1 回だけ消す
  const nested = writeSkill(path.join("a", "child"));
  result = await run([a, nested, a], {});
  assert.deepStrictEqual(result.removed, [["a", true]]);

  result = await run(
    [a],
    {},
    {
      remove: async () => {
        throw new Error("locked");
      },
    },
  );
  assert.strictEqual(result.count, 0);
  assert.ok(errors[0].includes("a: locked"));
  assert.strictEqual(toasts.length, 0);

  result = await run(
    [a],
    {},
    {
      assess: async () => ({ state: "clean", unchanged: async () => false }),
    },
  );
  assert.deepStrictEqual(result.removed, [], "changed skills are kept");
  assert.ok(errors[0].includes("changed during the check"));

  // 複数件はまとめて取得してから確認し、取り消すと何も消さない
  const prepared = [];
  await run([a, b], {}, { prepare: async (items) => prepared.push(items.length) });
  await run([a], {}, { prepare: async (items) => prepared.push(items.length) });
  assert.deepStrictEqual(prepared, [2]);

  const withProgress = vscodeStub.window.withProgress;
  let cancel;
  vscodeStub.window.withProgress = (options, task) => {
    assert.strictEqual(options.cancellable, true);
    return task(
      { report: () => {} },
      { onCancellationRequested: (listener) => (cancel = listener) },
    );
  };
  result = await run([a, b], {}, { prepare: async () => cancel() });
  assert.strictEqual(result.count, 0);
  assert.deepStrictEqual(result.removed, []);
  assert.strictEqual(dialogs.length, 0, "cancel asks nothing");

  // 確認が返らなくても、取り消せば戻る
  result = await run([a, b], {}, {
    assess: () => {
      setImmediate(cancel);
      return new Promise(() => {});
    },
  });
  vscodeStub.window.withProgress = withProgress;
  assert.strictEqual(result.count, 0);
  assert.strictEqual(dialogs.length, 0);

  assert.strictEqual(normalizeUninstallConfirmation("never"), "never");
  assert.strictEqual(normalizeUninstallConfirmation("yes"), "auto");
}

(async () => {
  try {
    await testAssessment();
    await testConfirmation();
    console.log("Uninstall flow tests passed");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
