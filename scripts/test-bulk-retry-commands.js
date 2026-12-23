const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { loadSrcModule } = require("./load-src-module");

const sourcePath = path.join(__dirname, "../src/extension.ts");
const sourceText = fs.readFileSync(sourcePath, "utf8");
const source = ts.createSourceFile(
  sourcePath,
  sourceText,
  ts.ScriptTarget.Latest,
  true,
);
const names = [
  "installBulkItem",
  "runBulkInstall",
  "summarizeBulkInstall",
  "showBulkInstallSummary",
  "retryFailedBulkInstalls",
  "formatPartialInstallSuffix",
  "formatRateLimitStoppedSuffix",
  "formatCancelledSuffix",
  "showBulkBusy",
  "installSkillsBulk",
  "runSkillsBulkInstall",
  "formatUnsafeSkipSuffix",
];
const definitions = names.map((name) => {
  const matches = source.statements.filter(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name,
  );
  assert.equal(matches.length, 1, `Expected actual extension function ${name}`);
  return matches[0].getText(source);
});
const registrations = [];
function visit(node) {
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.getText(source) === "vscode.commands.registerCommand" &&
    ts.isStringLiteral(node.arguments[0]) &&
    node.arguments[0].text === "skillNinja.reportBug"
  ) {
    registrations.push(node.getText(source));
  }
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(registrations.length, 1, "Expected actual reportBug registration");
const executable = ts.transpileModule(
  [
    ...definitions,
    registrations[0] + ";",
    `globalThis.api = { ${names.join(", ")} };`,
  ].join("\n"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function settle() {
  for (let turn = 0; turn < 8; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function makeToken(cancelled = false) {
  const listeners = new Set();
  return {
    isCancellationRequested: cancelled,
    disposed: 0,
    onCancellationRequested(listener) {
      listeners.add(listener);
      return {
        dispose: () => {
          listeners.delete(listener);
          this.disposed++;
        },
      };
    },
    cancel() {
      this.isCancellationRequested = true;
      for (const listener of listeners) listener();
    },
  };
}

function makeItem(name = "private-skill") {
  return {
    label: name,
    skill: {
      name,
      repoUrl: "https://github.com/private-owner/private-repo",
      localPath: "C:/private-home/private-skill",
      metadata: { secret: "private-secret" },
    },
    root: {
      rootUri: "C:/private-home/skills",
      instructionPath: "C:/private-home/AGENTS.md",
    },
    uninstallRelativePath: "private-skill",
    metadata: { localPath: "C:/private-home/metadata", token: "private-token" },
  };
}

function harness() {
  const state = {
    installs: [],
    deletes: [],
    warnings: [],
    information: [],
    reports: [],
    documents: [],
    shown: [],
    external: [],
    events: [],
    sideEffects: [],
    errors: [],
    progress: [],
    recoveryChecks: [],
    token: makeToken(),
    handlers: new Map(),
  };
  class SkillInstallIncompleteError extends Error {
    constructor(kinds) {
      super("private-secret C:/private-home/raw-error");
      this.failures = kinds.map((kind) => ({ kind, message: this.message }));
    }
  }
  class SkillUpdateRecoveryRequiredError extends Error {}
  class SkillUpdateRecoveryStoreError extends Error {}
  class SkillFolderBusyError extends Error {}
  class SkillRecoveryPendingError extends Error {}
  class SkillUpdateConflictError extends Error {}
  state.errorClasses = {
    SkillFolderBusyError,
    SkillRecoveryPendingError,
    SkillUpdateConflictError,
  };
  state.fail = (kinds = ["transport"]) => {
    throw new SkillInstallIncompleteError(kinds);
  };
  state.install = () => state.fail();
  const forbidden = () =>
    assert.fail("Unexpected filesystem mutation or network request");
  const vscode = {
    version: "test-version",
    ProgressLocation: { Notification: 15 },
    Uri: { parse: (value) => new URL(value) },
    extensions: {
      getExtension: () => ({ packageJSON: { version: "test-extension" } }),
    },
    commands: {
      registerCommand: (name, handler) => {
        state.handlers.set(name, handler);
        return {};
      },
      executeCommand: async (name, ...args) => {
        state.reports.push({ name, args });
        if (name === "skillNinja.reviewInterruptedUpdates") return;
        assert.equal(name, "skillNinja.reportBug");
        return state.handlers.get(name)(...args);
      },
    },
    workspace: {
      fs: new Proxy({}, { get: () => forbidden }),
      getConfiguration: () => ({ get: (_key, fallback) => fallback }),
      openTextDocument: async (options) => {
        state.events.push("preview-created");
        state.documents.push(options);
        return options;
      },
    },
    window: {
      showInformationMessage: (message) => {
        state.information.push(message);
        return Promise.resolve();
      },
      showWarningMessage: (message, ...actions) => {
        const choice = deferred();
        state.warnings.push({ message, actions, choice });
        state.events.push(
          typeof actions[0] === "object" ? "confirmation" : "summary",
        );
        return choice.promise;
      },
      withProgress: async (_options, task) =>
        task({ report: (value) => state.progress.push(value) }, state.token),
      showTextDocument: async (document, options) => {
        state.events.push("preview-shown");
        state.shown.push({ document, options });
      },
    },
    env: {
      language: "en",
      openExternal: async (uri) => {
        state.events.push("external");
        state.external.push(uri);
        return true;
      },
    },
  };
  const sandbox = {
    vscode,
    getGitHubToken: async () => undefined,
    createSkillRevisionResolver: () => async () => {
      if (state.resolve) return state.resolve();
      throw new Error("mock revision unavailable");
    },
    loadSkillIndex: async () => ({ sources: [] }),
    resolveSkillDownloadTarget: async () => ({ owner: "o" }),
    isSourceUnreachableError: (error) => error.message === "fetch failed",
    isGitHubResponseError: () => false,
    SkillSourcePathMissingError: class extends Error {},
    AbortController,
    process: { platform: "test-platform" },
    console: { error: (...args) => state.errors.push(args), warn: () => {} },
    fetch: forbidden,
    installSkill: async (...args) => {
      state.installs.push(args);
      return state.install(...args);
    },
    reinstallSkillStaged: async (...args) => {
      // 実物は常に非対話で取得する
      state.installs.push([...args.slice(0, 4), { ...args[5], interactive: false }]);
      return state.install(...args);
    },
    SkillReinstallPlaceError: class extends Error {},
    SkillFolderBusyError,
    SkillRecoveryPendingError,
    SkillUpdateConflictError,
    uninstallSkillByPath: async (...args) => {
      state.deletes.push(args);
      forbidden();
    },
    resolveManagedSkillDirUri: (root, relative) => ({ fsPath: `${root}/${relative}` }),
    snapshotSkillForReinstall: async (directory) => `snapshot:${directory}`,
    assertNoSkillUpdateRecovery: async (_, target) => {
      state.recoveryChecks.push(target);
      if (state.recoveryBlocked) throw new SkillUpdateRecoveryRequiredError();
      if (state.recoveryStoreBlocked) throw new SkillUpdateRecoveryStoreError();
    },
    SkillInstallIncompleteError,
    SkillUpdateRecoveryRequiredError,
    SkillUpdateRecoveryStoreError,
    classifySkillInstallFailure: (error) =>
      error.message === "fetch failed" ? "transport" : "unknown",
    isRetryableInstallFailure: (failures) =>
      failures.length > 0 &&
      failures.every(
        ({ kind }) => kind === "transport" || kind === "server-error",
      ),
    ...loadSrcModule("./bulkInstall"),
    ...loadSrcModule("./bulkRunLock"),
    ...loadSrcModule("./skillBulkSelection"),
    resolveSkillFolderName: (skill) => skill.name,
    ...loadSrcModule("./githubUsage"),
    formatSourceIndexResetAt: (resetAt) => `RESET<${resetAt}>`,
    ...loadSrcModule("./bulkRetry"),
    ...loadSrcModule("./issueReport"),
    isJapanese: () => false,
    getLastGhCliFailure: () => state.ghCliFailure,
    messages: {
      ghCliTimeoutRateLimitHint: () => "Cause: slow gh CLI.",
      retryingFailedInstalls: (label) => `Retrying ${label}`,
      retryFailedInstallsAction: (count) => `Retry ${count}`,
      actionReportBug: () => "Report bug",
      recoveryReviewAction: () => "Review Recovery",
      updateRecoveryRequired: () => "Recovery required",
      recoveryStoreUnavailable: () => "Recovery store unavailable",
      retryingFailedInstallsTitle: () => "Retry failed installs",
      retryFailedInstallsSummary: (done, total) => `${done}/${total} installed`,
      bulkInstallBusy: () => "Busy",
      bulkNetworkStopped: (count) => ` Network stopped ${count}`,
      bulkBusySkipped: () => " Busy skipped",
      bulkSiblingRecovery: () => " Sibling recovery",
      bulkUnsavedSkipped: () => " Unsaved skipped",
      noWorkspace: () => "No workspace",
      bulkInstallNothing: () => "Nothing",
      bulkInstallingTitle: (label) => `Installing ${label}`,
      bulkInstallSkippedInstalled: (count) => ` skipped ${count}`,
      bulkInstallNameConflict: (count) => ` conflicts ${count}`,
      bulkInstallSomeFailed: (label, ok, total) => `${label} ${ok}/${total}`,
      bulkInstallAllOk: (label, total) => `${label} ${total} ok`,
    },
    applyBulkInstallSideEffects: async (roots) => state.sideEffects.push(roots),
  };
  vm.runInNewContext(executable, sandbox, {
    filename: sourcePath,
    timeout: 1000,
  });
  state.api = sandbox.api;
  state.vscode = vscode;
  state.run = (items, options = {}) =>
    state.api.runBulkInstall(
      items,
      {},
      "workspace",
      { report: (value) => state.progress.push(value) },
      { autoRetry: true, allowUninstall: false, ...options },
    );
  state.summary = (outcomes) =>
    state.api.showBulkInstallSummary(
      "0/1 installed",
      outcomes,
      {},
      "workspace",
    );
  return state;
}

function assertPrivateDataAbsent(text) {
  for (const secret of [
    "private-skill",
    "private-owner",
    "private-repo",
    "private-home",
    "private-secret",
    "private-token",
  ]) {
    assert.ok(!text.includes(secret), `Leaked ${secret}`);
  }
}

async function main() {
  let failures = 0;
  async function test(name, action) {
    try {
      await action();
      console.log(`PASS ${name}`);
    } catch (error) {
      failures++;
      console.error(`FAIL ${name}: ${error.stack}`);
    }
  }

  await test("bulk reinstall checks recovery before moving any installed skill to trash", async () => {
    const state = harness();
    state.recoveryBlocked = true;
    const item = makeItem();
    const result = await state.api.installBulkItem(item, {}, "workspace");
    assert.equal(result.status, "failed");
    assert.equal(result.retryable, false);
    assert.deepEqual(Array.from(result.failureKinds), ["recovery-required"]);
    assert.deepEqual(state.recoveryChecks, ["C:/private-home/skills/private-skill"]);
    assert.deepEqual(state.deletes, []);
    assert.deepEqual(state.installs, []);
    const outcomes = await state.run([item], { allowUninstall: true });
    await state.summary(outcomes);
    assert.ok(state.warnings[0].message.includes("Recovery required"));
    assert.ok(state.warnings[0].actions.includes("Review Recovery"));
    state.warnings[0].choice.resolve("Review Recovery");
    await settle();
    assert.ok(state.reports.some(({ name }) => name === "skillNinja.reviewInterruptedUpdates"));
  });

  await test("bulk reinstall reports an unavailable recovery store", async () => {
    const state = harness();
    state.recoveryStoreBlocked = true;
    const outcomes = await state.run([makeItem()], { allowUninstall: true });
    assert.deepEqual(Array.from(outcomes[0].failureKinds), ["recovery-store"]);
    assert.deepEqual(state.deletes, []);
    await state.summary(outcomes);
    assert.ok(state.warnings[0].message.includes("Recovery store unavailable"));
    assert.ok(state.warnings[0].actions.includes("Review Recovery"));
  });

  await test("actual extension: transient auto retry then manual once, no delete, no 0/1 loop", async () => {
    const state = harness();
    const outcomes = await state.run([makeItem()]);
    assert.equal(state.installs.length, 2);
    assert.equal(outcomes[0].attempts, 2);
    assert.equal(outcomes[0].retryable, false);
    assert.equal(outcomes[0].failureKinds[0], "transport");
    await state.summary(outcomes);
    assert.deepEqual(state.warnings[0].actions, ["Retry 1", "Report bug"]);
    state.warnings[0].choice.resolve("Retry 1");
    await settle();
    assert.equal(
      state.installs.length,
      3,
      "Manual retry must not nest another auto retry",
    );
    assert.equal(state.warnings.length, 2);
    assert.ok(state.warnings[1].message.includes("0/1 installed"));
    assert.deepEqual(
      state.warnings[1].actions,
      ["Report bug"],
      "0/1 must not offer an endless Retry 1 loop",
    );
    assert.equal(state.sideEffects.length, 1);
    assert.equal(state.deletes.length, 0);
    assert.ok(state.installs.every((args) => args[4].interactive === false));
    state.warnings[1].choice.resolve("Report bug");
    await settle();
    assert.equal(state.reports.length, 1);
    const diagnostics = state.reports[0].args[0];
    assert.ok(diagnostics.includes("Manual retries: 1"));
    assert.ok(diagnostics.includes("transport"));
    assertPrivateDataAbsent(diagnostics);
    assert.equal(state.documents[0].content, diagnostics);
    assert.equal(state.external.length, 0);
  });

  await test("actual extension: all permanent failure kinds have no auto/manual retry", async () => {
    for (const kind of [
      "auth",
      "rate-limit",
      "not-found",
      "policy-limit",
      "filesystem",
      "cancelled",
      "unknown",
    ]) {
      const state = harness();
      state.install = () => state.fail([kind]);
      const outcomes = await state.run([makeItem()]);
      assert.equal(state.installs.length, 1, kind);
      await state.summary(outcomes);
      assert.deepEqual(state.warnings[0].actions, ["Report bug"], kind);
      assert.equal(state.deletes.length, 0);
    }
  });

  await test("actual extension: rate limit stops later bulk installs and reports deferred count", async () => {
    const state = harness();
    state.install = () => state.fail(["rate-limit"]);
    const outcomes = await state.run([
      makeItem("first"),
      makeItem("second"),
      makeItem("third"),
    ]);

    assert.equal(state.installs.length, 1);
    assert.deepEqual(
      Array.from(outcomes, (outcome) => outcome.attempts),
      [1, 0, 0],
    );
    const summary = state.api.summarizeBulkInstall(outcomes);
    assert.equal(summary.failedCount, 3);
    assert.equal(summary.rateLimitedNotAttemptedCount, 2);
    assert.equal(summary.rateLimitReached, true);
    assert.equal(summary.failedItems.length, 3);
    assert.match(
      state.api.formatRateLimitStoppedSuffix(2, true),
      /not attempted/i,
    );
    assert.doesNotMatch(
      state.api.formatRateLimitStoppedSuffix(2, true),
      /slow gh CLI/,
    );
    state.ghCliFailure = "timeout";
    assert.match(
      state.api.formatRateLimitStoppedSuffix(2, true),
      /not attempted.*Cause: slow gh CLI\.$/i,
    );
    assert.match(
      state.api.formatRateLimitStoppedSuffix(0, true),
      /resets\).*Cause: slow gh CLI\.$/i,
    );
    assert.equal(state.api.formatRateLimitStoppedSuffix(2, false), "");

    const usage = loadSrcModule("./githubUsage");
    const resetSeconds = Math.floor(Date.now() / 1000) + 1800;
    usage.recordGitHubResponse("https://api.github.com/repos/o/r/commits/main", {
      status: 200,
      headers: {
        get: (name) =>
          ({
            "x-ratelimit-remaining": "5",
            "x-ratelimit-limit": "5000",
            "x-ratelimit-reset": String(resetSeconds),
          })[name.toLowerCase()] ?? null,
      },
    });
    try {
      assert.match(
        state.api.formatRateLimitStoppedSuffix(2, true),
        new RegExp(
          `not attempted.*resets at RESET<${new Date(resetSeconds * 1000).toISOString()}>\\.`,
          "i",
        ),
        "the stop message tells when the limit resets",
      );
    } finally {
      usage.resetGitHubUsage();
    }
  });

  await test("actual extension: rate limit during auto retry stops further retry actions", async () => {
    const state = harness();
    const attempts = new Map();
    state.install = (skill) => {
      const count = (attempts.get(skill.name) || 0) + 1;
      attempts.set(skill.name, count);
      return state.fail([
        skill.name === "first" && count === 2 ? "rate-limit" : "transport",
      ]);
    };
    const outcomes = await state.run([
      makeItem("first"),
      makeItem("second"),
      makeItem("third"),
    ]);

    assert.deepEqual(
      state.installs.map((args) => args[0].name),
      ["first", "second", "third", "first"],
    );
    const summary = state.api.summarizeBulkInstall(outcomes);
    assert.equal(summary.rateLimitedNotAttemptedCount, 0);
    assert.equal(summary.rateLimitReached, true);
    assert.match(
      state.api.formatRateLimitStoppedSuffix(0, true),
      /rate limit.*reset/i,
    );
    await state.summary(outcomes);
    assert.deepEqual(state.warnings[0].actions, ["Report bug"]);
  });

  await test("actual extension: successful retry retains permanent failures and issue action", async () => {
    const state = harness();
    const transient = makeItem("transient");
    const permanent = makeItem("permanent");
    state.install = (skill) =>
      state.fail([skill === transient.skill ? "transport" : "auth-required"]);
    const outcomes = await state.run([transient, permanent]);
    await state.summary(outcomes);
    state.install = () => ({ status: "ok", failures: [] });
    state.warnings[0].choice.resolve("Retry 1");
    await settle();
    assert.equal(state.warnings.length, 2);
    assert.ok(
      state.warnings[1].message.includes(
        "1 failure(s) outside this retry remain",
      ),
    );
    assert.deepEqual(state.warnings[1].actions, ["Report bug"]);
    assert.equal(state.information.length, 0);
    state.warnings[1].choice.resolve("Report bug");
    await settle();
    assert.ok(state.reports[0].args[0].includes("auth-required"));
    assert.ok(state.reports[0].args[0].includes("attempts in last batch=0"));
  });

  await test("actual extension: summaries return while notification remains unanswered", async () => {
    const state = harness();
    const outcomes = await state.run([makeItem()]);
    let returned = false;
    const completion = state.summary(outcomes).then(() => {
      returned = true;
    });
    await settle();
    assert.equal(
      returned,
      true,
      "Summary incorrectly awaits notification choice",
    );
    await completion;
    assert.equal(state.installs.length, 2);
  });

  await test("actual extension: an unanswered failure notification does not block the next bulk install of 83 skills", async () => {
    const state = harness();
    state.install = async () => {
      if (state.installs.length % 83 === 0) state.fail(["not-found"]);
      return { status: "ok", failures: [] };
    };
    state.vscode.workspace.workspaceFolders = [{ uri: "workspace" }];
    const deps = {
      context: {},
      browseProvider: {
        ensureInstalledSkillKeys: async () => undefined,
        isSkillInstalled: () => false,
        isInstallFolderTaken: () => false,
      },
      resolveInstallTargetRoot: async () => makeItem().root,
      markRecentlyInstalled: () => undefined,
      updateInstructionFilesForRoots: async () => undefined,
      refreshAllViews: () => undefined,
    };
    const skills = Array.from({ length: 83 }, (_, index) => ({
      name: `skill-${index}`,
      source: "s",
    }));
    const install = () =>
      state.api.installSkillsBulk(deps, { skills, label: "Selected" });

    await install();
    assert.equal(state.installs.length, 83);
    assert.equal(state.warnings.length, 1, "the failure toast stays unanswered");

    const second = install();
    const overlapping = install();
    await Promise.all([second, overlapping]);
    assert.equal(state.installs.length, 166, "only one of the two ran");
    assert.equal(state.information.filter((m) => m === "Busy").length, 1);
  });

  await test("actual extension: an unreachable source removes nothing and stops the batch", async () => {
    const state = harness();
    state.resolve = async () => {
      throw new Error("fetch failed");
    };
    const items = [makeItem("a"), makeItem("b"), makeItem("c")];
    const outcomes = await state.run(items, { allowUninstall: true });
    assert.deepEqual(state.deletes, []);
    assert.deepEqual(state.installs, [], "not even an install over the old copy");
    assert.deepEqual(
      Array.from(outcomes, (o) => [o.status, o.attempts, o.failureKinds?.[0]]),
      [
        ["failed", 1, "transport"],
        ["failed", 0, "transport"],
        ["failed", 0, "transport"],
      ],
    );
    await state.summary(outcomes);
    assert.ok(state.warnings[0].message.includes("Network stopped 2"));
  });

  await test("actual extension: blocked folders are named in the summary and not retried", async () => {
    const state = harness();
    const { errorClasses } = state;
    const errors = [
      new errorClasses.SkillFolderBusyError(),
      new errorClasses.SkillRecoveryPendingError(),
      new errorClasses.SkillUpdateConflictError(),
    ];
    let next = 0;
    state.install = () => {
      throw errors[next++];
    };
    const items = [makeItem("a"), makeItem("b"), makeItem("c")];
    const outcomes = await state.run(items, { allowUninstall: true });
    assert.equal(state.installs.length, 3, "no automatic retry");
    assert.deepEqual(
      Array.from(outcomes, (o) => o.failureKinds?.[0]),
      ["busy", "sibling-recovery", "unsaved"],
    );
    await state.summary(outcomes);
    for (const note of ["Busy skipped", "Sibling recovery", "Unsaved skipped"]) {
      assert.ok(state.warnings[0].message.includes(note), note);
    }
    assert.ok(!state.warnings[0].message.includes("retry stopped"));
  });

  await test("actual extension: partial/success counts, unsafe skips and recovered retry", async () => {
    const state = harness();
    state.install = () => ({
      status: "partial",
      failures: [{ kind: "server-error" }],
      skippedUnsafeEntries: ["unsafe"],
    });
    const outcomes = await state.run([makeItem()]);
    const summary = state.api.summarizeBulkInstall(outcomes);
    assert.equal(summary.failedCount, 0);
    assert.equal(summary.partialCount, 1);
    assert.equal(summary.unsafeSkips, 1);
    assert.equal(summary.failedItems[0], outcomes[0].item);
    state.install = () => ({ status: "ok", failures: [] });
    await state.summary(outcomes);
    state.warnings[0].choice.resolve("Retry 1");
    await settle();
    assert.equal(state.installs.length, 3);
    assert.equal(state.warnings.length, 1);
    assert.ok(state.information[0].includes("1/1 installed"));
    assert.equal(state.deletes.length, 0);
  });

  await test("actual extension: a reinstall stopped by Cancel is neither processed nor failed", async () => {
    const state = harness();
    state.install = () => {
      state.token.cancel();
      return state.fail(["cancelled"]);
    };
    const outcomes = await state.run([makeItem("first"), makeItem("second")], {
      allowUninstall: true,
      token: state.token,
    });
    assert.equal(state.installs.length, 1);
    assert.equal(outcomes.length, 0);
  });

  await test("actual extension: canceled skipped items are not reported as attempted failures", async () => {
    const state = harness();
    const items = [makeItem("first"), makeItem("second")];
    const previous = items.map((item) => ({
      item,
      status: "failed",
      retryable: false,
      unsafeSkips: 0,
      attempts: 2,
      failureKinds: ["server-error"],
    }));
    state.install = () => {
      state.token.cancel();
      return state.fail();
    };
    await state.api.retryFailedBulkInstalls(items, {}, "workspace", previous);
    assert.equal(state.installs.length, 1);
    assert.equal(state.installs[0][4].signal.aborted, true);
    assert.equal(state.token.disposed, 1);
    assert.deepEqual(state.warnings[0].actions, ["Report bug"]);
    assert.ok(state.warnings[0].message.includes("processed 1/2"));
    state.warnings[0].choice.resolve("Report bug");
    await settle();
    const diagnostics = state.reports[0].args[0];
    assert.ok(diagnostics.includes("transport"));
    assert.ok(diagnostics.includes("cancelled"));
    const skippedLine = diagnostics
      .split("\n")
      .find((line) => line.includes("cancelled"));
    assert.ok(skippedLine.includes("previous kinds=server-error"));
    assert.ok(
      skippedLine.includes("attempts in last batch=0") ||
        skippedLine.includes("not attempted"),
      `Unstarted item must be distinguishable from an attempted cancellation: ${skippedLine}`,
    );
  });

  await test("registered reportBug: preview then modal, no external access until approval, safe draft only", async () => {
    for (const approve of [false, true]) {
      const state = harness();
      state.install = () => state.fail(["C:/private-home/private-token"]);
      const outcomes = await state.run([makeItem()]);
      await state.summary(outcomes);
      state.warnings[0].choice.resolve("Report bug");
      await settle();
      const diagnostics = state.reports[0].args[0];
      assertPrivateDataAbsent(diagnostics);
      assert.ok(diagnostics.includes("unknown"));
      assert.equal(state.documents[0].content, diagnostics);
      assert.equal(state.documents[0].language, "markdown");
      assert.equal(state.shown[0].options.preview, true);
      assert.equal(state.warnings[1].actions[0].modal, true);
      assert.deepEqual(state.events, [
        "summary",
        "preview-created",
        "preview-shown",
        "confirmation",
      ]);
      assert.equal(state.external.length, 0);
      state.warnings[1].choice.resolve(
        approve ? state.warnings[1].actions[1] : undefined,
      );
      await settle();
      assert.equal(state.external.length, approve ? 1 : 0);
      if (approve) {
        const url = state.external[0];
        assert.equal(url.origin, "https://github.com");
        assert.equal(
          url.pathname,
          "/aktsmm/vscode-agent-skill-ninja/issues/new",
        );
        assert.equal(url.username, "");
        assert.equal(url.password, "");
        assert.ok(url.searchParams.get("body").includes(diagnostics));
        assertPrivateDataAbsent(url.href);
      }
      assert.equal(
        state.errors.filter(
          (args) => args[0] === "[Skill Ninja] Bulk failure action failed",
        ).length,
        0,
      );
    }
  });
  process.exitCode = failures ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
