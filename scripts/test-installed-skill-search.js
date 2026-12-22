#!/usr/bin/env node

// インストール済みスキルの検索は、索引の採点を使い、置き場所を示す。

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");

function load(name, mocks) {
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
    },
    { filename },
  );
  return module.exports;
}

const vscode = {
  env: { language: "en" },
  workspace: { getConfiguration: () => ({ get: () => "auto" }) },
};
const { mergeInstalledSkills, searchInstalledSkills, searchSkills } = load("skillSearch", {
  vscode,
  "./i18n": load("i18n", { vscode }),
  "./skillIndex": {
    getLocalizedDescription: (skill) => skill.description,
  },
  "./skillInvocation": load("skillInvocation", {}),
});

const skill = (name, scope, description, source = "local") => ({
  name,
  scope,
  source,
  description,
  categories: [],
  displayPath: `${scope}/${name}/SKILL.md`,
});
const skills = [
  skill("notes", "workspace", "deploy helper"),
  skill("deploy", "userGlobal", "ship it", "anthropics-skills"),
  skill("review", "extension", "code review"),
];

const found = searchInstalledSkills(skills, "deploy");
assert.deepStrictEqual(
  Array.from(found.items, (item) => item.skill.name),
  ["deploy", "notes"],
  "a name match ranks above a description match",
);
assert.strictEqual(found.items[0].skill, skills[1]);
assert.match(found.items[0].description, /anthropics-skills • User \/ Global/);
assert.match(found.items[1].detail, /workspace\/notes\/SKILL\.md .*deploy helper/);
assert.ok(
  found.items.every((item) => item.alwaysShow),
  "VS Code must not filter the scored results again",
);
assert.deepStrictEqual(
  Array.from(searchInstalledSkills(skills, "anthropics").items, (item) => item.skill.name),
  ["deploy"],
);
assert.deepStrictEqual(
  Array.from(searchInstalledSkills(skills, "").items, (item) => item.skill.name),
  ["deploy", "notes", "review"],
);

const broken = { ...skill("broken", "workspace", "x"), description: 42 };
assert.deepStrictEqual(
  Array.from(searchInstalledSkills([...skills, broken], "review").items, (item) => item.skill.name),
  ["review"],
  "a malformed sidecar must not break the search",
);

const at = (value, fullPath) => ({ ...value, fullPath });
const merged = mergeInstalledSkills([
  { folderName: "web", skills: [at(skills[1], "/home/deploy"), at(skills[0], "/web/notes")] },
  { folderName: "api", skills: [at(skills[1], "/home/deploy"), at(skills[0], "/api/notes")] },
]);
assert.deepStrictEqual(
  Array.from(merged, (item) => item.displayPath),
  [
    "userGlobal/deploy/SKILL.md",
    "web/workspace/notes/SKILL.md",
    "api/workspace/notes/SKILL.md",
  ],
  "every folder is searched and shared roots appear once",
);

const many = Array.from({ length: 150 }, (_, i) => skill(`s${i}`, "workspace", "x"));
assert.strictEqual(
  searchInstalledSkills(many, "").items.length,
  150,
  "installed results are not capped",
);

const titleMenus = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
).contributes.menus["view/title"];
assert.deepStrictEqual(
  titleMenus
    .filter((menu) => menu.command === "skillNinja.searchInstalledSkills")
    .map((menu) => menu.when),
  ["view == skillNinja.installedView", "view == skillNinja.userGlobalView"],
);

const remote = searchSkills(
  {
    sources: [
      { id: "official", type: "official" },
      { id: "community", type: "community" },
    ],
    skills: [
      skill("notes", "workspace", "deploy helper", "official"),
      skill("deploy", "workspace", "ship it", "community"),
    ],
  },
  "deploy",
);
assert.deepStrictEqual(
  Array.from(remote.items, (item) => item.skill.name),
  ["deploy", "notes"],
  "relevance ranks before the source type",
);

console.log("PASS installed skill search shows location on both views");
