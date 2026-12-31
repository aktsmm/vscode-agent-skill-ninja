#!/usr/bin/env node

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");
const { requireSrcOrNodeModule } = require("./load-src-module");

const sourcePath = path.join(__dirname, "..", "src", "skillInstaller.ts");
const source = fs.readFileSync(sourcePath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

const FileType = { File: 1, Directory: 2, SymbolicLink: 64 };

function makeUri(fsPath) {
  const normalized = path.normalize(fsPath);
  return {
    fsPath: normalized,
    path: normalized.replace(/\\/g, "/"),
    scheme: "file",
  };
}

function joinPath(base, ...parts) {
  return makeUri(path.join(base.fsPath, ...parts));
}

class FsBackedFs {
  async createDirectory(uri) {
    fs.mkdirSync(uri.fsPath, { recursive: true });
  }

  async stat(uri) {
    const stat = fs.statSync(uri.fsPath);
    return {
      type: stat.isDirectory()
        ? FileType.Directory
        : stat.isFile()
          ? FileType.File
          : FileType.SymbolicLink,
      ctime: stat.ctimeMs,
      mtime: stat.mtimeMs,
      size: stat.size,
    };
  }

  async readFile(uri) {
    return fs.readFileSync(uri.fsPath);
  }

  async readDirectory(uri) {
    try {
      return fs
        .readdirSync(uri.fsPath, { withFileTypes: true })
        .map((entry) => [
          entry.name,
          entry.isDirectory() ? FileType.Directory : FileType.File,
        ]);
    } catch (error) {
      // 実 VS Code の readDirectory は不在時に FileNotFound を投げる
      const notFound = new Error(`FileNotFound: ${uri.fsPath}`);
      notFound.code = error.code === "ENOENT" ? "FileNotFound" : error.code;
      throw notFound;
    }
  }

  async writeFile(uri, content) {
    fs.mkdirSync(path.dirname(uri.fsPath), { recursive: true });
    fs.writeFileSync(uri.fsPath, content);
  }

  async delete(uri, options = {}) {
    fs.rmSync(uri.fsPath, {
      recursive: Boolean(options.recursive),
      force: true,
    });
  }
}

function createResponse({
  ok = true,
  status = 200,
  statusText = "OK",
  json,
  text,
  headers = {},
}) {
  return {
    ok,
    status,
    statusText,
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? null,
    },
    async json() {
      return json;
    },
    async text() {
      return Buffer.isBuffer(text) ? text.toString("utf-8") : text || "";
    },
    async arrayBuffer() {
      const data = Buffer.isBuffer(text)
        ? text
        : Buffer.from(text || "", "utf-8");
      return data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      );
    },
  };
}

function loadModule(options = {}) {
  const moduleExports = {};
  const errorMessages = options.errorMessages || [];
  const warningMessages = options.warningMessages || [];
  const executedCommands = options.executedCommands || [];
  const openedUrls = options.openedUrls || [];
  const skillIndex = options.skillIndex || { skills: [], sources: [] };
  const vscodeStub = {
    FileType,
    version: "test",
    extensions: {
      getExtension() {
        return { packageJSON: { version: "test" } };
      },
    },
    Uri: {
      file: makeUri,
      joinPath,
      parse(value) {
        return { toString: () => value };
      },
    },
    workspace: {
      fs: new FsBackedFs(),
      getWorkspaceFolder() {
        return options.workspacePath
          ? { uri: makeUri(options.workspacePath) }
          : undefined;
      },
      getConfiguration() {
        return {
          get(_key, defaultValue) {
            if (_key === "autoManageGitignore") {
              return options.gitignoreEnabled ?? defaultValue;
            }
            return defaultValue;
          },
        };
      },
    },
    window: {
      async showErrorMessage(...args) {
        errorMessages.push(args);
        return options.errorMessageChoice;
      },
      async showWarningMessage(message) {
        warningMessages.push(message);
        return undefined;
      },
      async showInformationMessage() {
        return undefined;
      },
    },
    commands: {
      async executeCommand(...args) {
        executedCommands.push(args);
        return undefined;
      },
    },
    env: {
      language: "en",
      async openExternal(uri) {
        openedUrls.push(uri.toString());
        return true;
      },
    },
  };

  const sandbox = {
    exports: moduleExports,
    module: { exports: moduleExports },
    Buffer,
    console,
    process,
    URL,
    URLSearchParams,
    fetch: async (url) => {
      if (
        url ===
        "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/SKILL.md"
      ) {
        return createResponse({
          text: [
            "---",
            "name: local-media-transcription",
            'description: "Transcribe local media"',
            "---",
            "",
            "# Local Media Transcription",
            "",
            "## When to Use",
            "- transcription",
          ].join("\n"),
        });
      }

      if (
        url ===
        "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/references/transcription-workflow.md"
      ) {
        return createResponse({
          text: "# Workflow\n\nReference details.",
        });
      }

      if (
        url ===
        "https://raw.githubusercontent.com/MicrosoftDocs/Agent-Skills/main/skills/microsoft-foundry/SKILL.md"
      ) {
        return createResponse({
          text: [
            "---",
            "name: microsoft-foundry",
            "description: Expert knowledge for Microsoft Foundry",
            "---",
            "",
            "# Microsoft Foundry",
            "",
            "Full upstream skill content.",
          ].join("\n"),
        });
      }

      if (
        url ===
        "https://raw.githubusercontent.com/MicrosoftDocs/Agent-Skills/main/skills/rate-limited-skill/SKILL.md"
      ) {
        return createResponse({
          text: [
            "---",
            "name: rate-limited-skill",
            "description: Skill whose directory listing hits the rate limit",
            "---",
            "",
            "# Rate Limited Skill",
          ].join("\n"),
        });
      }

      return createResponse({
        ok: false,
        status: 404,
        statusText: "Not Found",
      });
    },
    require(request) {
      if (request === "vscode") {
        return vscodeStub;
      }
      if (request === "./skillIndex") {
        return {
          loadSkillIndex: async () => skillIndex,
          getSourceBranch: async (source) => source.branch || "main",
        };
      }
      if (request === "./skillFolderLock") {
        return {
          withSkillFolderLock: async (_target, task) =>
            task({ assertStillOwned: async () => {} }),
          removeSharedRecoveryMarker: async () => {},
          writeSharedRecoveryMarker: async () => "",
        };
      }
      if (request === "./i18n") {
        return {
          isJapanese: () => options.japanese === true,
          messages: {
            skillDownloadNotFoundNoAuth: (name) =>
              `Skill "${name}" was not found. Private repositories require GitHub authentication.`,
            skillDownloadNotFoundWithAuth: (name) =>
              `Skill "${name}" was not found. GitHub authentication may not have Contents: read access.`,
            openSettings: () => "Open Settings",
            actionUpdateIndex: () => "Update Index",
            actionReportBug: () => "Report Bug",
            actionRetryInstall: () => "Retry Install",
            actionRemoveSkill: () => "Remove",
            installIncomplete: (name) =>
              `Skill "${name}" was not installed completely.`,
            installPartial: (name) =>
              `Some files for skill "${name}" could not be downloaded.`,
            installPartialRateLimitAdvice: () => "Reinstall after reset.",
            githubRateLimitReason: () => "GitHub API rate limit exceeded",
            githubRateLimitResetAt: (resetAt) => `retry after ${resetAt}`,
            ghCliTimeoutRateLimitHint: () => "gh CLI was slow.",
            installTargetUnknownOwner: () => "unknown",
            installTargetConflictOverwrite: () => "Overwrite",
            installTargetConflictPrompt: (folder, existing, incoming) =>
              `The install folder "${folder}" is used by ${existing}. Overwrite with ${incoming}?`,
            installTargetConflictBlocked: (folder, existing, incoming) =>
              `The install folder "${folder}" is owned by ${existing}, so the install from ${incoming} was cancelled.`,
            actionClearStoredGitHubToken: () => "Clear Stored GitHub Token",
          },
        };
      }
      if (request === "./githubAuth") {
        return {
          getGitHubToken: async () => options.token,
          hasStoredGitHubToken: async () => options.hasStoredToken === true,
          getLastGhCliFailure: () => options.ghCliFailure,
        };
      }
      if (request === "./installedSkillIndex") {
        return { normalizeInstalledSkillSource: (source) => source };
      }
      if (request === "./skillLocations") {
        return {
          getManagedSkillRoots: async () => [],
          resolveWorkspaceSkillsRootUri: (workspaceUri) => workspaceUri,
        };
      }
      if (request === "./skillUpdates") {
        return {
          createSkillRevisionResolver: () => async () => {
            throw new Error("Revision unavailable in remote fallback fixture");
          },
        };
      }
      if (request === "./githubFetch") {
        return {
          createGitHubHeaders: () => ({}),
          fetchGitHubWithOptionalAuthRetry: async (url) => {
            if (url.startsWith("https://raw.githubusercontent.com/")) {
              return sandbox.fetch(url);
            }

            if (
              url ===
              "https://api.github.com/repos/aktsmm/Agent-Skills/contents/local-media-transcription?ref=master"
            ) {
              return createResponse({
                json: [
                  {
                    name: "SKILL.md",
                    type: "file",
                    download_url:
                      "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/SKILL.md",
                  },
                  {
                    name: "references",
                    type: "dir",
                    download_url: null,
                  },
                ],
              });
            }

            if (
              url ===
              "https://api.github.com/repos/MicrosoftDocs/Agent-Skills/contents/skills/microsoft-foundry?ref=main"
            ) {
              return createResponse({
                ok: false,
                status: 403,
                statusText: "Forbidden",
              });
            }

            if (
              url ===
              "https://api.github.com/repos/MicrosoftDocs/Agent-Skills/contents/skills/rate-limited-skill?ref=main"
            ) {
              return createResponse({
                ok: false,
                status: 429,
                statusText: "Too Many Requests",
                headers: { "x-ratelimit-reset": "1797233110" },
              });
            }

            if (
              url ===
              "https://api.github.com/repos/aktsmm/Agent-Skills/contents/local-media-transcription/references?ref=master"
            ) {
              return createResponse({
                json: [
                  {
                    name: "transcription-workflow.md",
                    type: "file",
                    download_url:
                      "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/references/transcription-workflow.md",
                  },
                ],
              });
            }

            return createResponse({
              ok: false,
              status: 404,
              statusText: "Not Found",
            });
          },
        };
      }
      if (request === "./githubDirectoryTraversal") {
        return {
          partitionGitHubDirectoryEntries(entries) {
            return {
              files: entries.filter(
                (entry) => entry.type === "file" && entry.download_url,
              ),
              directoriesToTraverse: entries.filter(
                (entry) => entry.type === "dir",
              ),
            };
          },
          resolveSymlinkTargetPath(targetPath) {
            return targetPath;
          },
        };
      }
      return requireSrcOrNodeModule(request);
    },
  };

  vm.runInNewContext(transpiled.outputText, sandbox, {
    filename: sourcePath,
  });

  return sandbox.module.exports;
}

async function main() {
  const { installSkill, isFallbackSkillMd } = loadModule();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-remote-fallback-"));

  try {
    await installSkill(
      {
        name: "local-media-transcription",
        source: "aktsmm/Agent-Skills",
        path: "local-media-transcription",
        categories: [],
        description: "Transcribe local media",
        url: "https://github.com/aktsmm/Agent-Skills/tree/master/local-media-transcription",
        rawUrl:
          "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/SKILL.md",
      },
      makeUri(tmp),
      { globalStorageUri: makeUri(path.join(tmp, "storage")) },
    );

    const skillMdPath = path.join(tmp, "local-media-transcription", "SKILL.md");
    const managedRootPath = path.join(tmp, "managed-skills");
    const managedRoot = {
      isManaged: true,
      isReadOnly: false,
      rootUri: makeUri(managedRootPath),
      rootPath: managedRootPath,
    };
    const managedOptions = { workspacePath: tmp };
    const managedInstaller = loadModule(managedOptions);
    const managedSkill = {
      name: "local-media-transcription",
      source: "aktsmm/Agent-Skills",
      path: "local-media-transcription",
      categories: [],
      description: "Transcribe local media",
      url: "https://github.com/aktsmm/Agent-Skills/tree/master/local-media-transcription",
      rawUrl:
        "https://raw.githubusercontent.com/aktsmm/Agent-Skills/master/local-media-transcription/SKILL.md",
    };
    await managedInstaller.installSkill(
      managedSkill,
      makeUri(tmp),
      { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      managedRoot,
    );
    const managedIgnorePath = path.join(managedRootPath, ".gitignore");
    assert(
      fs
        .readFileSync(managedIgnorePath, "utf8")
        .includes("/local-media-transcription/"),
    );
    await managedInstaller.uninstallSkillByPath(
      "local-media-transcription",
      makeUri(tmp),
      managedRoot.rootUri,
    );
    assert(
      !fs
        .readFileSync(managedIgnorePath, "utf8")
        .includes("/local-media-transcription/"),
    );
    managedOptions.gitignoreEnabled = false;
    await managedInstaller.installSkill(
      managedSkill,
      makeUri(tmp),
      { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      managedRoot,
    );
    assert(
      !fs
        .readFileSync(managedIgnorePath, "utf8")
        .includes("# Agent Skills Ninja START"),
    );
    console.log(
      "PASS actual install and uninstall synchronize gitignore and respect folder opt-out",
    );
    const referencePath = path.join(
      tmp,
      "local-media-transcription",
      "references",
      "transcription-workflow.md",
    );
    assert.ok(fs.existsSync(skillMdPath), "SKILL.md should be downloaded");
    assert.ok(
      fs.existsSync(referencePath),
      "nested reference file should be downloaded",
    );

    const skillMd = fs.readFileSync(skillMdPath, "utf8");
    assert.ok(
      skillMd.includes("# Local Media Transcription"),
      "downloaded SKILL.md content should be preserved",
    );

    console.log("PASS installSkill resolves rawUrl/url when source is missing");

    // 表示言語に関係なく、インストール済みの SKILL.md の説明を記録する（#33）
    for (const japanese of [true, false]) {
      const target = path.join(tmp, `locale-${japanese}`);
      await loadModule({ japanese }).installSkill(
        {
          ...managedSkill,
          description: "古い一覧の説明",
          description_ja: "日本語訳",
        },
        makeUri(target),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      );
      const meta = JSON.parse(
        fs.readFileSync(
          path.join(target, "local-media-transcription", ".skill-meta.json"),
          "utf8",
        ),
      );
      assert.strictEqual(meta.description, "Transcribe local media");
      assert.strictEqual(meta.description_ja, "日本語訳");
    }
    console.log("PASS install records the description from SKILL.md in both languages");

    // YAML の折り返し・空文字は記法のまま記録しない
    for (const [yaml, expected] of [
      ["description: >-\n  Folded first line\n  second line", "Folded first line second line"],
      ["description: |\n  Literal line", "Literal line"],
      [
        "description: |-\n    Outer\n      indented\n  # YAML comment",
        "Outer\n  indented",
      ],
      ['description: ""', "kept"],
      ["description: ''", "kept"],
      ["description:\n  Next line value\n  continued", "Next line value continued"],
      ['description: # note\n  "Quoted next line"', "Quoted next line"],
    ]) {
      const folder = path.join(tmp, "yaml", "skill");
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "SKILL.md"), `---\nname: skill\n${yaml}\n---\n`);
      fs.writeFileSync(
        path.join(folder, ".skill-meta.json"),
        JSON.stringify({ name: "skill", source: "x", description: "kept", categories: [] }),
      );
      await loadModule({}).refreshSingleSkillMetadata(
        makeUri(path.join(folder, "SKILL.md")),
      );
      assert.strictEqual(
        JSON.parse(fs.readFileSync(path.join(folder, ".skill-meta.json"), "utf8"))
          .description,
        expected,
        yaml,
      );
    }
    console.log("PASS description records the YAML value, not its syntax");

    const foundryResult = await installSkill(
      {
        name: "microsoft-foundry",
        source: "MicrosoftDocs/Agent-Skills",
        path: "skills/microsoft-foundry",
        categories: [],
        description: "Expert knowledge for Microsoft Foundry",
        url: "https://github.com/MicrosoftDocs/Agent-Skills/tree/main/skills/microsoft-foundry",
        rawUrl:
          "https://raw.githubusercontent.com/MicrosoftDocs/Agent-Skills/main/skills/microsoft-foundry/SKILL.md",
      },
      makeUri(tmp),
      { globalStorageUri: makeUri(path.join(tmp, "storage")) },
    );

    assert.strictEqual(
      foundryResult.status,
      "partial",
      "recovering only SKILL.md must be reported as a partial install",
    );

    const foundrySkillMdPath = path.join(tmp, "microsoft-foundry", "SKILL.md");
    assert.ok(
      fs.existsSync(foundrySkillMdPath),
      "SKILL.md should be recovered from the raw URL when contents API fails",
    );

    const foundrySkillMd = fs.readFileSync(foundrySkillMdPath, "utf8");
    assert.ok(
      foundrySkillMd.includes("# Microsoft Foundry"),
      "raw SKILL.md content should be preserved after contents API failure",
    );
    assert.strictEqual(
      foundrySkillMd.includes("Source: MicrosoftDocs/Agent-Skills"),
      false,
      "fallback template content should not overwrite recovered raw content",
    );

    const foundryMetaPath = path.join(
      tmp,
      "microsoft-foundry",
      ".skill-meta.json",
    );
    assert.ok(
      fs.existsSync(foundryMetaPath),
      "metadata should be written after primary SKILL.md recovery",
    );
    const foundryMeta = JSON.parse(fs.readFileSync(foundryMetaPath, "utf8"));
    assert.strictEqual(foundryMeta.name, "microsoft-foundry");
    assert.strictEqual(foundryMeta.source, "MicrosoftDocs/Agent-Skills");
    assert.strictEqual(foundryMeta.remotePath, "skills/microsoft-foundry");

    console.log(
      "PASS installSkill recovers primary SKILL.md when directory listing fails",
    );

    const rateLimitWarnings = [];
    const { installSkill: rateLimitedInstall } = loadModule({
      warningMessages: rateLimitWarnings,
      ghCliFailure: "timeout",
    });
    const rateLimitedResult = await rateLimitedInstall(
      {
        name: "rate-limited-skill",
        source: "MicrosoftDocs/Agent-Skills",
        path: "skills/rate-limited-skill",
        categories: [],
        description: "Skill whose directory listing hits the rate limit",
        url: "https://github.com/MicrosoftDocs/Agent-Skills/tree/main/skills/rate-limited-skill",
        rawUrl:
          "https://raw.githubusercontent.com/MicrosoftDocs/Agent-Skills/main/skills/rate-limited-skill/SKILL.md",
      },
      makeUri(tmp),
      { globalStorageUri: makeUri(path.join(tmp, "storage")) },
    );
    assert.strictEqual(rateLimitedResult.status, "partial");
    assert.strictEqual(rateLimitWarnings.length, 1);
    assert.match(rateLimitWarnings[0], /could not be downloaded/);
    assert.match(rateLimitWarnings[0], /rate limit exceeded \(retry after /);
    assert.match(rateLimitWarnings[0], /gh CLI was slow/);
    assert.match(rateLimitWarnings[0], /Reinstall after reset/);

    console.log("PASS partial install warning names the rate limit cause");

    await assert.rejects(
      installSkill(
        {
          name: "unresolvable-skill",
          source: "unknown-source",
          path: "",
          categories: [],
          description: "A skill whose download target cannot be resolved",
        },
        makeUri(tmp),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      ),
      (error) => error.name === "SkillInstallIncompleteError",
      "a placeholder-only install must not be reported as success",
    );

    const unresolvableMeta = JSON.parse(
      fs.readFileSync(
        path.join(tmp, "unresolvable-skill", ".skill-meta.json"),
        "utf8",
      ),
    );
    assert.strictEqual(
      unresolvableMeta.incomplete,
      true,
      "metadata must record that only placeholder content was written",
    );

    console.log(
      "PASS installSkill throws when only placeholder content exists",
    );

    const silentErrors = [];
    const { installSkill: silentInstall } = loadModule({
      errorMessages: silentErrors,
    });

    await assert.rejects(
      silentInstall(
        {
          name: "bulk-unresolvable-skill",
          source: "unknown-source",
          path: "",
          categories: [],
          description: "A skill installed as part of a bulk operation",
        },
        makeUri(tmp),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
        undefined,
        { interactive: false },
      ),
      (error) => error.name === "SkillInstallIncompleteError",
    );

    assert.strictEqual(
      silentErrors.length,
      0,
      "bulk installs must not raise a per-skill dialog",
    );

    console.log("PASS installSkill stays silent during bulk installs");

    assert.strictEqual(
      isFallbackSkillMd(
        "# demo\n\nA short description.\n\nSource: demo-source\n",
        "demo-source",
      ),
      true,
    );

    const longPlaceholder = `# demo\n\n${"A very long placeholder description. ".repeat(
      10,
    )}\n\nSource: demo-source\n`;
    assert.ok(longPlaceholder.length > 100);
    assert.strictEqual(
      isFallbackSkillMd(longPlaceholder, "demo-source"),
      true,
      "placeholders larger than 100 bytes must still be detected",
    );

    assert.strictEqual(
      isFallbackSkillMd(
        `---\nname: demo\n---\n\n# demo\n\nReal content that is long enough to pass the length guard.\n`,
        "demo-source",
      ),
      false,
    );

    assert.strictEqual(
      isFallbackSkillMd(
        `---\nname: demo\ndescription: d\n---\n`,
        "demo-source",
      ),
      false,
      "a real SKILL.md with frontmatter must never be treated as a placeholder",
    );

    console.log("PASS isFallbackSkillMd detects legacy placeholder installs");

    const privateSourceIndex = {
      skills: [],
      sources: [
        {
          id: "private-source",
          url: "https://github.com/owner/private-repo",
          branch: "main",
        },
      ],
    };
    const noAuthErrorMessages = [];
    const noAuthCommands = [];
    const { installSkill: installPrivateSkillWithoutAuth } = loadModule({
      skillIndex: privateSourceIndex,
      errorMessageChoice: "Open Settings",
      errorMessages: noAuthErrorMessages,
      executedCommands: noAuthCommands,
    });

    await assert.rejects(
      installPrivateSkillWithoutAuth(
        {
          name: "private-demo",
          source: "private-source",
          path: "skills/private-demo",
          categories: [],
          description: "Private demo skill",
        },
        makeUri(tmp),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      ),
      /Skill not found: private-demo/,
    );
    assert.strictEqual(noAuthErrorMessages.length, 1);
    assert.match(
      noAuthErrorMessages[0][0],
      /Private repositories require GitHub authentication/,
    );
    assert.deepStrictEqual(noAuthCommands[0], [
      "workbench.action.openSettings",
      "skillNinja.githubToken",
    ]);
    assert.strictEqual(
      fs.existsSync(path.join(tmp, "private-demo")),
      false,
      "failed private skill directory should be removed",
    );
    console.log(
      "PASS unauthenticated private 404 opens GitHub authentication settings",
    );

    const storedTokenErrorMessages = [];
    const storedTokenCommands = [];
    const { installSkill: installPrivateSkillWithStoredToken } = loadModule({
      skillIndex: privateSourceIndex,
      token: "stale-token-must-not-leak",
      hasStoredToken: true,
      errorMessageChoice: "Clear Stored GitHub Token",
      errorMessages: storedTokenErrorMessages,
      executedCommands: storedTokenCommands,
    });

    await assert.rejects(
      installPrivateSkillWithStoredToken(
        {
          name: "private-demo",
          source: "private-source",
          path: "skills/private-demo",
          categories: [],
          description: "Private demo skill",
        },
        makeUri(tmp),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      ),
      /Skill not found: private-demo/,
    );
    assert.ok(
      storedTokenErrorMessages[0].includes("Clear Stored GitHub Token"),
    );
    assert.deepStrictEqual(storedTokenCommands[0], [
      "skillNinja.clearGitHubToken",
    ]);
    assert.strictEqual(
      storedTokenErrorMessages[0]
        .join(" ")
        .includes("stale-token-must-not-leak"),
      false,
    );
    console.log("PASS stored private token 404 offers SecretStorage recovery");

    const authErrorMessages = [];
    const openedUrls = [];
    const { installSkill: installPrivateSkillWithAuth } = loadModule({
      skillIndex: privateSourceIndex,
      token: "test-token-must-not-leak",
      errorMessageChoice: "Report Bug",
      errorMessages: authErrorMessages,
      openedUrls,
    });

    await assert.rejects(
      installPrivateSkillWithAuth(
        {
          name: "private-demo",
          source: "private-source",
          path: "skills/private-demo",
          categories: [],
          description: "Private demo skill",
        },
        makeUri(tmp),
        { globalStorageUri: makeUri(path.join(tmp, "storage")) },
      ),
      /Skill not found: private-demo/,
    );
    assert.match(authErrorMessages[0][0], /Contents: read access/);
    assert.strictEqual(openedUrls.length, 1);
    const reportUrl = new URL(openedUrls[0]);
    const reportBody = reportUrl.searchParams.get("body") || "";
    assert.match(reportBody, /GitHub Authentication: configured/);
    assert.match(reportBody, /Contents: read access/);
    assert.strictEqual(reportBody.includes("test-token-must-not-leak"), false);
    console.log(
      "PASS authenticated private 404 reports access diagnostics without token leakage",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
