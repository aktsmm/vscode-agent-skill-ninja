#!/usr/bin/env node

const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const path = require("path");
const ts = require("typescript");

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "./githubResponse") {
    return {
      isGitHubResponseError(error) {
        return error?.name === "GitHubResponseError";
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

function requireTypeScriptModule(filePath) {
  const source = fs.readFileSync(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filePath,
  });

  const loadedModule = new Module(filePath, module);
  loadedModule.filename = filePath;
  loadedModule.paths = Module._nodeModulePaths(path.dirname(filePath));
  loadedModule._compile(transpiled.outputText, filePath);
  return loadedModule.exports;
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

async function main() {
  const { runSourceIndexUpdateBatch } = requireTypeScriptModule(
    path.join(__dirname, "..", "src", "sourceIndexUpdateBatch.ts"),
  );

  await test("stops after a rate limit failure and marks remaining entries skipped", async () => {
    const calls = [];
    const result = await runSourceIndexUpdateBatch(
      ["first", "second", "third"],
      [],
      async (value, entry) => {
        calls.push(entry);
        throw Object.assign(new Error("rate limit"), {
          name: "GitHubResponseError",
          kind: "rate-limit",
        });
      },
    );

    assert.deepStrictEqual(calls, ["first"]);
    assert.strictEqual(result.failures.length, 1);
    assert.deepStrictEqual(result.skipped, ["second", "third"]);
  });

  await test("continues after a non-systemic failure", async () => {
    const calls = [];
    const result = await runSourceIndexUpdateBatch(
      ["first", "second"],
      [],
      async (value, entry) => {
        calls.push(entry);
        if (entry === "first") {
          throw new Error("not found");
        }
        return [...value, entry];
      },
    );

    assert.deepStrictEqual(calls, ["first", "second"]);
    assert.deepStrictEqual(result.value, ["second"]);
    assert.strictEqual(result.failures.length, 1);
    assert.strictEqual(result.skipped.length, 0);
  });

  await test("an SSO-caused limit skips only that owner and keeps going", async () => {
    const calls = [];
    const limited = (ssoCause) =>
      Object.assign(new Error("rate limit"), {
        name: "GitHubResponseError",
        kind: "rate-limit",
        ssoCause,
      });
    const result = await runSourceIndexUpdateBatch(
      ["acme/one", "other/x", "acme/two", "third/y", "third/z"],
      [],
      async (value, entry) => {
        calls.push(entry);
        if (entry === "acme/one") {
          throw limited({
            owner: "Acme",
            anonymousLimitReached: true,
            resetAt: "2026-12-29T01:00:00.000Z",
          });
        }
        if (entry === "third/y") {
          throw limited();
        }
        return [...value, entry];
      },
      (entry) => entry.split("/")[0],
    );

    assert.deepStrictEqual(calls, ["acme/one", "other/x", "third/y"]);
    assert.deepStrictEqual(
      result.deferredByOwner.map((item) => [item.entry, item.retryAt]),
      [
        ["acme/one", "2026-12-29T01:00:00.000Z"],
        ["acme/two", "2026-12-29T01:00:00.000Z"],
      ],
    );
    // 認証付き・原因不明の上限は全体を止める
    assert.deepStrictEqual(result.skipped, ["third/z"]);
  });

  console.log("\nSource index update batch tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
