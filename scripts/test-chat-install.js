#!/usr/bin/env node

// `@skill /install` は完全一致が 1 件のときだけ導入する。

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");

function load(name, mocks) {
  const filename = path.join(__dirname, "..", "src", `${name}.ts`);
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
    },
    { filename },
  );
  return module.exports;
}

async function install(query, skills) {
  let handler;
  const installed = [];
  const vscode = {
    env: { language: "en" },
    ThemeIcon: class {},
    workspace: {
      workspaceFolders: [{ uri: { fsPath: "/w" } }],
      getConfiguration: () => ({ get: (_, fallback) => fallback }),
    },
    chat: {
      createChatParticipant: (_, callback) => {
        handler = callback;
        return {};
      },
    },
  };
  load("chatParticipant", {
    vscode,
    "./i18n": load("i18n", { vscode }),
    "./skillIndex": { loadSkillIndex: async () => ({ skills }) },
    "./skillInstaller": {
      resolveSkillFolderName: (skill) => skill.name,
      getManagedInstalledSkillsWithMeta: async () => [],
      installSkill: async (skill) => {
        installed.push(skill.path);
        return { status: "ok" };
      },
    },
    "./instructionManager": { updateInstructionFileForRoot: async () => {} },
    "./githubAuth": { getGitHubToken: async () => undefined },
    "./localEdits": {
      detectInstallTargetEdits: async (_, folder) =>
        folder === "edited" ? "edited" : "clean",
    },
    "./skillLocations": {
      getManagedSkillRoots: async () => [
        {
          scope: "workspace",
          displayPath: ".github/skills",
          rootUri: { fsPath: "/w/.github/skills" },
        },
      ],
    },
  }).createChatParticipant({ subscriptions: [] });

  const buttons = [];
  await handler(
    { command: "install", prompt: query },
    {},
    {
      markdown() {},
      progress() {},
      button: (button) => buttons.push(button.arguments[0].path),
    },
    {},
  );
  return { installed, buttons };
}

async function main() {
  const skill = (name, skillPath = name) => ({
    name,
    source: "s",
    path: skillPath,
  });
  let result = await install("mcp", [skill("github-mcp"), skill("mcp-kit")]);
  assert.deepStrictEqual(result.installed, [], "a partial name never installs");
  assert.deepStrictEqual(result.buttons, ["github-mcp", "mcp-kit"]);

  result = await install("docs", [skill("docs", "a"), skill("docs", "b")]);
  assert.deepStrictEqual(result.installed, []);
  assert.deepStrictEqual(result.buttons, ["a", "b"]);

  result = await install("MCP-Kit", [skill("github-mcp"), skill("mcp-kit")]);
  assert.deepStrictEqual(result.installed, ["mcp-kit"]);
  result = await install("edited", [skill("edited")]);
  assert.deepStrictEqual(result.installed, [], "local edits are not overwritten");
  console.log("PASS chat install requires one exact name match");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
