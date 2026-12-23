#!/usr/bin/env node

// ローカルの編集を上書きしうるダイアログは、先頭（Enter の既定）を残す側にする。
// 再インストール 1 件と更新の順番は、それぞれの command test で固定する。

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");
const read = (name) =>
  fs.readFileSync(path.join(root, "src", name), "utf8");
const extensionSource = read("extension.ts");
const parsed = ts.createSourceFile(
  "extension.ts",
  extensionSource,
  ts.ScriptTarget.Latest,
  true,
);

function declaration(name) {
  const found = parsed.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name,
  );
  assert.ok(found, name);
  return ts.transpileModule(found.getText(parsed), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

function harness({ states, pick }) {
  const dialogs = [];
  const notices = [];
  const messages = new Proxy(
    {},
    { get: (_, key) => (...args) => [key, ...args].join(":") },
  );
  const sandbox = {
    messages,
    getGitHubToken: async () => undefined,
    resolveSkillFolderName: (skill) => skill.name,
    resolveManagedSkillDirUri: (_root, name) => ({ fsPath: name }),
    snapshotSkillForReinstall: async () => "snapshot",
    detectInstallTargetEdits: async (_root, name) => states[name] ?? "clean",
    detectLocalEditsForAll: async (targets) =>
      targets.map(({ skillDir }) => states[skillDir] ?? "clean"),
    vscode: {
      window: {
        showWarningMessage: async (_message, _options, ...buttons) => {
          dialogs.push(buttons);
          return pick(buttons);
        },
        showInformationMessage: async (message) => {
          notices.push(message);
        },
      },
    },
  };
  vm.runInNewContext(
    `${declaration("confirmEditedReinstall")}\n${declaration("keepEditedBundleItems")}`,
    sandbox,
  );
  return { sandbox, dialogs, notices };
}

const items = (...names) =>
  names.map((name) => ({
    skill: { name, source: "src" },
    root: { rootUri: { fsPath: "/skills" } },
    label: name,
    uninstallRelativePath: name,
    installedMeta: { name },
  }));
const labels = (list) => list.map((item) => item.label);
const enter = (buttons) => buttons[0];
const states = { edited: "edited", unknown: "unverified" };

async function main() {
  {
    const { sandbox, dialogs } = harness({ states, pick: enter });
    const list = items("clean", "edited", "unknown");
    assert.equal(await sandbox.confirmEditedReinstall(list), true);
    assert.deepEqual(Array.from(dialogs[0]), [
      "reinstallSkipEdited",
      "reinstallOverwriteEdited",
    ]);
    assert.deepEqual(labels(list), ["clean"], "Enter keeps the edited copies");
  }
  {
    const { sandbox, dialogs } = harness({ states, pick: enter });
    const list = items("clean", "edited", "unknown");
    assert.equal(await sandbox.keepEditedBundleItems(list, () => false), 2);
    assert.deepEqual(Array.from(dialogs[0]), [
      "updateKeepEdited",
      "updateOverwriteEdited",
    ]);
    assert.deepEqual(labels(list), ["clean"]);
  }
  {
    const { sandbox } = harness({ states, pick: (buttons) => buttons[1] });
    const list = items("edited");
    assert.equal(await sandbox.keepEditedBundleItems(list, () => false), 0);
    assert.deepEqual(labels(list), ["edited"], "explicit overwrite still works");
    const cancelled = harness({ states, pick: () => undefined }).sandbox;
    assert.equal(
      await cancelled.keepEditedBundleItems(items("edited"), () => false),
      undefined,
    );
    const clean = harness({ states, pick: enter });
    assert.equal(
      await clean.sandbox.keepEditedBundleItems(items("clean"), () => false),
      0,
    );
    assert.equal(clean.dialogs.length, 0);

    // 確認中に中止したら、ダイアログを出さない
    const stopped = harness({ states, pick: enter });
    let asked = 0;
    assert.equal(
      await stopped.sandbox.keepEditedBundleItems(
        items("edited"),
        () => asked++ > 0,
      ),
      undefined,
    );
    assert.equal(stopped.dialogs.length, 0);
  }
  {
    const { sandbox, notices } = harness({ states, pick: enter });
    assert.equal(await sandbox.confirmEditedReinstall(items("edited")), false);
    assert.deepEqual(notices, ["reinstallAllKept:1"], "keeping all is not silent");
  }

  // 一覧からの再インストールと、別の配布元が使うフォルダの確認は source で順番を固定する
  assert.match(
    extensionSource,
    /messages\.actionKeepCurrent\(\),\s*messages\.actionReinstall\(\),\s*\);\s*if \(overwriteChoice !== messages\.actionReinstall\(\)\)/,
  );
  assert.match(
    read("skillInstaller.ts"),
    /\{ modal: true \},\s*messages\.actionKeepCurrent\(\),\s*overwrite,\s*\);/,
  );

  console.log("PASS dialogs that can overwrite local edits default to keeping them");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
