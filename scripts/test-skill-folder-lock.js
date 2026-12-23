#!/usr/bin/env node
// Agent Resources Ninja と共有するスキルフォルダのロックと復旧目印（contract v1）
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("module");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "skill-ninja-lock-"));
process.env.APPDATA = path.join(home, "appdata");
process.env.HOME = home;
process.env.USERPROFILE = home;
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));

const originalLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === "vscode") {
    return { env: { language: "en" }, workspace: { getConfiguration: () => ({ get: () => "en" }) } };
  }
  return originalLoad.call(this, request, ...args);
};
const { loadSrcModule } = require("./load-src-module");
const lock = loadSrcModule("skillFolderLock");
const { getAgentNinjaSharedDirectoryPath } = loadSrcModule("shared-manifest");

const shared = getAgentNinjaSharedDirectoryPath();
assert.ok(shared.startsWith(home), "the test must not touch the real store");
const root = path.join(home, "skills");
fs.mkdirSync(path.join(root, "a", "sub"), { recursive: true });
fs.mkdirSync(path.join(root, "ab"), { recursive: true });

const key = (target) => {
  const resolved = fs.realpathSync.native(target);
  return crypto
    .createHash("sha256")
    .update(process.platform === "win32" ? resolved.toLowerCase() : resolved)
    .digest("hex");
};

function writeSiblingLock(target, { pid = process.pid, ageMs = 0 } = {}) {
  const file = path.join(shared, "skill-locks", `${key(target)}.lock`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      pid,
      acquiredAt: new Date(Date.now() - ageMs).toISOString(),
      extensionId: "yamapan.agent-resources-ninja",
      generation: crypto.randomUUID(),
      targetPath: fs.realpathSync.native(target).toLowerCase(),
    }),
  );
  return file;
}

function writeMarker(target, backupPath, pid) {
  const file = path.join(shared, "skill-recovery", `${key(target)}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      id: crypto.randomUUID(),
      extensionId: "yamapan.agent-resources-ninja",
      pid,
      startedAt: new Date().toISOString(),
      targetPath: fs.realpathSync.native(target),
      backupPath,
    }),
  );
  return file;
}

// 終了済みで再利用されにくい pid
const DEAD_PID = 2 ** 30;

async function main() {
  const a = path.join(root, "a");

  // 保持中は同じ・内側・外側が取れず、名前が似た別フォルダは取れる
  await lock.withSkillFolderLock(a, async () => {
    for (const other of [a, path.join(a, "sub"), root]) {
      await assert.rejects(
        lock.withSkillFolderLock(other, async () => {}),
        lock.SkillFolderBusyError,
      );
    }
    await lock.withSkillFolderLock(path.join(root, "ab"), async () => {});
  });
  assert.deepStrictEqual(
    fs.readdirSync(path.join(shared, "skill-locks")),
    [],
    "locks are released",
  );
  console.log("PASS overlapping folders are exclusive and released");

  // 相手の拡張が書き込み中
  const sibling = writeSiblingLock(path.join(a, "sub"));
  let ran = false;
  await assert.rejects(
    lock.withSkillFolderLock(a, async () => (ran = true)),
    lock.SkillFolderBusyError,
  );
  assert.equal(ran, false);
  assert.ok(fs.existsSync(sibling), "a live sibling lock is kept");
  fs.rmSync(sibling);

  // 落ちた相手の古いロックは回収する
  writeSiblingLock(a, { pid: DEAD_PID, ageMs: 2 * 60 * 1000 });
  assert.equal(
    await lock.withSkillFolderLock(a, async () => "done"),
    "done",
  );
  console.log("PASS a sibling writer blocks and a dead one is reclaimed");

  // 相手の復旧待ちは書かずに知らせる
  const backup = path.join(root, ".backup");
  fs.mkdirSync(backup);
  const marker = writeMarker(a, backup, DEAD_PID);
  await assert.rejects(
    lock.withSkillFolderLock(path.join(a, "sub"), async () => {}),
    (error) =>
      error instanceof lock.SkillRecoveryPendingError &&
      error.backupPath === backup,
  );
  // 戻すものが無くなり、相手も終了していれば目印を消して進む
  fs.rmdirSync(backup);
  await lock.withSkillFolderLock(a, async () => {});
  assert.equal(fs.existsSync(marker), false);
  console.log("PASS recovery markers block until nothing is left to recover");

  // 自分の目印は自分だけが消し、読めないものは対象だけを止める
  const own = await lock.writeSharedRecoveryMarker(a, root);
  await assert.rejects(lock.withSkillFolderLock(a, async () => {}));
  await lock.withSkillFolderLock(a, async () => {}, {
    resolvingOwnRecovery: true,
  });
  await lock.removeSharedRecoveryMarker(a);
  assert.equal(fs.existsSync(own), false);
  fs.writeFileSync(
    path.join(shared, "skill-recovery", `${key(a)}.json`),
    "{",
  );
  await assert.rejects(
    lock.withSkillFolderLock(a, async () => {}),
    lock.SkillRecoveryPendingError,
  );
  await lock.withSkillFolderLock(path.join(root, "ab"), async () => {});
  console.log("PASS own and unreadable markers");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
