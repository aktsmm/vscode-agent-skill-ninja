#!/usr/bin/env node

// 上書き前のローカル編集の判定。記録した revision と比べ、改行と BOM の違いは編集にしない。

const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const ts = require("typescript");

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  // 比較には使わない依存は読み込まない
  if (
    [
      "vscode",
      "./skillInstaller",
      "./githubAuth",
      "./githubFetch",
      "./githubResponse",
    ].includes(request)
  ) {
    return {};
  }
  return originalLoad.call(this, request, ...rest);
};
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

const srcDir = path.join(__dirname, "..", "src");
const { detectLocalEdits, detectInstallTargetEdits } = require(
  path.join(srcDir, "localEdits.ts"),
);

const blob = (text) =>
  crypto
    .createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ninja-edits-"));
  try {
    const dir = path.join(root, "demo");
    fs.mkdirSync(dir);
    const upstream = "---\nname: demo\n---\nbody\n";
    const meta = { source: "s", sourceRevision: { kind: "tree" } };
    const remote = async () => ({
      files: new Map([["SKILL.md", blob(upstream)]]),
      truncated: false,
    });
    const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
    write(".skill-meta.json", JSON.stringify(meta));
    write("SKILL.md", upstream.replace(/\n/g, "\r\n"));
    assert.strictEqual(
      await detectLocalEdits(dir, meta, undefined, remote),
      "clean",
      "line endings are not edits",
    );

    write("SKILL.md", `${upstream}my note\n`);
    assert.strictEqual(
      await detectInstallTargetEdits(root, "demo", "S", undefined, remote),
      "edited",
    );
    assert.strictEqual(
      await detectInstallTargetEdits(root, "demo", "other", undefined, remote),
      "clean",
      "a different source is handled by the ownership prompt",
    );
    assert.strictEqual(
      await detectLocalEdits(dir, { source: "s" }, undefined, remote),
      "unverified",
    );
    assert.strictEqual(
      await detectLocalEdits(dir, meta, undefined, async () => {
        throw new Error("offline");
      }),
      "unverified",
    );
    write("SKILL.md", `${upstream}partial repair edit\n`);
    assert.strictEqual(
      await detectLocalEdits(
        dir,
        { ...meta, incomplete: true },
        undefined,
        remote,
      ),
      "edited",
      "an edited broken install is not overwritten silently",
    );
    console.log("PASS local edits are detected before an overwrite");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
