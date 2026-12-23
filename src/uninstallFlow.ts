// アンインストールの確認と実行。入れ直せるものは確認せず、そうでないものは理由を示して確認する。
// 確認の文言と動きは Agent Resources Ninja と揃える。

import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { messages } from "./i18n";
import {
  isLocalInstalledSkillMeta,
  normalizeInstalledSkillSource,
} from "./installedSkillIndex";
import type { Skill, SkillIndex } from "./skillIndex";
import type { SkillMeta } from "./skillInstaller";
import type { SkillRoot } from "./skillLocations";
import type { LocalEditState } from "./localEdits";

export type UninstallConfirmation = "auto" | "always" | "never";
export type UninstallState = "clean" | "edited" | "unavailable" | "unverified";

export interface UninstallTarget {
  name: string;
  root: SkillRoot;
  relativePath: string;
  skillDir: string;
}

export interface UninstallAssessment {
  state: UninstallState;
  /** 同じ場所へ入れ直せるときだけ入る */
  reinstall?: { skill: Skill; meta: SkillMeta };
  /** 一緒に消える、別に管理しているスキルのフォルダ */
  nested?: string[];
  /** 確認した後に内容が変わっていないか。確認なしで消すものだけ使う */
  unchanged?: () => Promise<boolean>;
}

export function normalizeUninstallConfirmation(
  value: unknown,
): UninstallConfirmation {
  return value === "always" || value === "never" ? value : "auto";
}

const normalizePath = (value?: string) =>
  (value || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");

/** 記録した revision がいまの配布元パスを指すときだけ、同じ内容を入れ直せる */
export function pinnedRevision(
  meta: Pick<SkillMeta, "sourceRevision">,
  skill: Pick<Skill, "path">,
): SkillMeta["sourceRevision"] {
  const revision = meta.sourceRevision;
  return revision &&
    normalizePath(revision.remotePath) === normalizePath(skill.path)
    ? revision
    : undefined;
}

const SPECIAL = "special-file";

/**
 * 中身の控えと、独立したメタを持つ内側のスキルを調べる。
 * 更新日時ではなく内容で比べるので、同じ内容の書き直しは変化とみなさない
 */
async function scanSkillDir(
  root: string,
  relative = "",
  result = { files: [] as string[], nested: [] as string[] },
): Promise<{ files: string[]; nested: string[] }> {
  let entries: import("fs").Dirent[];
  try {
    entries = await fs.readdir(path.join(root, relative), {
      withFileTypes: true,
    });
  } catch {
    result.files.push(`${relative}:unreadable`);
    return result;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await scanSkillDir(root, child, result);
      continue;
    }
    if (relative && entry.name === ".skill-meta.json") {
      result.nested.push(relative);
    }
    // 名前付きパイプなどは読むと止まるので開かない
    if (!entry.isFile()) {
      const link = await fs
        .readlink(path.join(root, child))
        .catch(() => undefined);
      result.files.push(link === undefined ? `${child}:${SPECIAL}` : `${child}:${link}`);
      continue;
    }
    const content = await fs
      .readFile(path.join(root, child))
      .catch(() => undefined);
    // 直下のメタは自動で書き直されるので、入れ直しで戻す項目だけを比べる
    result.files.push(
      `${child}:${content && (child === ".skill-meta.json" ? restoredFields(content) : createHash("sha1").update(content).digest("hex"))}`,
    );
  }
  return result;
}

function restoredFields(content: Buffer): string {
  try {
    const meta = JSON.parse(content.toString("utf8")) as SkillMeta;
    return JSON.stringify([
      meta.source,
      meta.remotePath,
      meta.customWhenToUse,
      meta.registrationDisabled,
      meta.sourceRevision?.commitSha,
    ]);
  } catch {
    return "invalid";
  }
}

export async function assessUninstall(
  target: UninstallTarget,
  index: Pick<SkillIndex, "sources" | "skills">,
  deps: {
    folderName(skill: Skill): string;
    detectEdits(skillDir: string, meta: SkillMeta): Promise<LocalEditState>;
    hasUnsavedEdits(skillDir: string): boolean;
    /** フォルダの中にある別の管理ルート */
    rootsInside?(skillDir: string): string[];
    /** 失敗した更新の復旧待ち。入れ直しは復旧が済むまで断られる */
    hasPendingRecovery?(skillDir: string): Promise<boolean>;
  },
): Promise<UninstallAssessment> {
  const before = await scanSkillDir(target.skillDir);
  const inside = [
    ...new Set([
      ...before.nested,
      ...(deps.rootsInside?.(target.skillDir) ?? []),
    ]),
  ];
  const nested = inside.length ? inside : undefined;
  const lost: UninstallAssessment = { state: "unavailable", nested };
  let meta: SkillMeta;
  try {
    meta = JSON.parse(
      await fs.readFile(
        path.join(target.skillDir, ".skill-meta.json"),
        "utf8",
      ),
    ) as SkillMeta;
  } catch {
    return lost;
  }
  if (!meta || isLocalInstalledSkillMeta(meta) || meta.reinstallDisabled) {
    return lost;
  }
  const sourceId = normalizeInstalledSkillSource(meta.source, meta.remotePath);
  if (!index.sources.some((source) => source.id === sourceId)) {
    return lost;
  }
  const remotePath = normalizePath(meta.remotePath);
  const skill = index.skills.find(
    (candidate) =>
      candidate.source === sourceId &&
      (remotePath
        ? normalizePath(candidate.path) === remotePath
        : candidate.name === meta.name),
  );
  if (!skill) {
    return lost;
  }
  // 別のフォルダへ入る、または記録と違う版になる入れ直しは「元に戻す」にならない
  const folder = normalizePath(
    path.relative(target.root.rootUri.fsPath, target.skillDir),
  );
  if (
    folder !== deps.folderName(skill) ||
    (meta.sourceRevision && !pinnedRevision(meta, skill)) ||
    (await deps.hasPendingRecovery?.(target.skillDir))
  ) {
    return { state: "unverified", nested };
  }
  const reinstall = { skill, meta };
  // 独自の使いどころは、後で入れ直すと消えるので編集とみなす
  if (deps.hasUnsavedEdits(target.skillDir) || meta.customWhenToUse) {
    return { state: "edited", reinstall, nested };
  }
  if (before.files.some((file) => file.endsWith(`:${SPECIAL}`))) {
    return { state: "unverified", reinstall, nested };
  }
  const edits = await deps.detectEdits(target.skillDir, meta);
  // 内側のスキルは入れ直しても戻らないことがあるので、確認なしにはしない
  const state = edits === "clean" && nested ? "unverified" : edits;
  return {
    state,
    reinstall,
    nested,
    unchanged: async () => {
      const after = (await scanSkillDir(target.skillDir)).files;
      // 走査中の入力も拾えるように、未保存の確認は最後にする
      return (
        after.join("\n") === before.files.join("\n") &&
        !deps.hasUnsavedEdits(target.skillDir)
      );
    },
  };
}

export interface UninstallDeps {
  mode: UninstallConfirmation;
  /** リモート接続先などではごみ箱を使えない */
  trashAvailable: boolean;
  assess(target: UninstallTarget): Promise<UninstallAssessment>;
  /** 複数件の確認で使う配布元の情報を、先にまとめて取得する */
  prepare?(
    targets: UninstallTarget[],
    signal: AbortSignal,
    onProgress: (done: number, total: number) => void,
  ): Promise<void>;
  remove(target: UninstallTarget, useTrash: boolean): Promise<void>;
  reinstall(
    items: Array<{
      target: UninstallTarget;
      reinstall: NonNullable<UninstallAssessment["reinstall"]>;
    }>,
  ): Promise<void>;
  afterRemove(roots: SkillRoot[]): Promise<void>;
}

type Assessed = UninstallAssessment & { target: UninstallTarget };

function singleMessage(item: Assessed): string {
  const { name } = item.target;
  switch (item.state) {
    case "edited":
      return messages.uninstallEdited(name);
    case "unavailable":
      return messages.uninstallUnavailable(name);
    case "unverified":
      return messages.uninstallUnverified(name);
    default:
      return messages.uninstallMoveConfirm(name);
  }
}

/** 入れ直せない理由。完全削除の確認では本文に出ないので詳細へ出す */
function lossReason(item: Assessed): string {
  const { name } = item.target;
  switch (item.state) {
    case "edited":
      return messages.uninstallReasonEdited(name);
    case "unavailable":
      return messages.uninstallReasonUnavailable(name);
    case "unverified":
      return messages.uninstallReasonUnverified(name);
    default:
      return "";
  }
}

const MAX_LISTED_NAMES = 10;

/** 入れ直せないものの名前を示す。多いときは残りを件数にする */
function lostList(items: Assessed[]): string {
  const names = items
    .slice(0, MAX_LISTED_NAMES)
    .map((item) => item.target.name)
    .join(", ");
  const rest = items.length - MAX_LISTED_NAMES;
  return messages.uninstallLostList(
    rest > 0 ? names + messages.uninstallLostMore(rest) : names,
  );
}

/** 確認が必要なら聞き、削除する対象を返す。キャンセルは空配列 */
async function confirmUninstall(
  items: Assessed[],
  deps: Pick<UninstallDeps, "mode" | "trashAvailable">,
): Promise<Assessed[]> {
  const risky = items.filter((item) => item.state !== "clean");
  const needed =
    !deps.trashAvailable ||
    deps.mode === "always" ||
    (deps.mode === "auto" && risky.length > 0);
  if (!needed) {
    return items;
  }

  const single = items.length === 1;
  const nested = items.flatMap((item) =>
    (item.nested ?? []).map((child) => `${item.target.name}/${child}`),
  );
  const lines = [
    ...(!single && risky.length ? [lostList(risky)] : []),
    ...(nested.length ? [messages.uninstallNested(nested.join(", "))] : []),
    ...(deps.trashAvailable
      ? []
      : [
          ...(single && risky.length ? [lossReason(risky[0])] : []),
          messages.uninstallNoTrash(),
        ]),
  ];
  const message = !deps.trashAvailable
    ? single
      ? messages.uninstallDeleteForever(items[0].target.name)
      : messages.uninstallDeleteManyForever(items.length)
    : single
      ? singleMessage(items[0])
      : messages.uninstallManyConfirm(items.length);

  const clean = items.filter((item) => item.state === "clean");
  const moveAll = !deps.trashAvailable
    ? messages.actionDeleteForever()
    : !single && risky.length
      ? messages.actionMoveAll()
      : messages.actionMoveToTrash();
  const onlyClean =
    !single && risky.length && clean.length
      ? deps.trashAvailable
        ? messages.actionMoveOnlyReinstallable()
        : messages.actionDeleteOnlyReinstallable()
      : undefined;
  const choice = await vscode.window.showWarningMessage(
    message,
    { modal: true, ...(lines.length ? { detail: lines.join("\n") } : {}) },
    moveAll,
    ...(onlyClean ? [onlyClean] : []),
  );
  if (choice === moveAll) {
    return items;
  }
  return onlyClean && choice === onlyClean ? clean : [];
}

/** 親フォルダと一緒に消える内側の対象は重ねて消さない */
function withoutNested(targets: UninstallTarget[]): UninstallTarget[] {
  const unique = [
    ...new Map(targets.map((target) => [target.skillDir, target])).values(),
  ];
  return unique.filter(
    (target) =>
      !unique.some(
        (other) =>
          other !== target &&
          target.skillDir.startsWith(other.skillDir + path.sep),
      ),
  );
}

export async function runUninstall(
  targets: UninstallTarget[],
  deps: UninstallDeps,
): Promise<number> {
  const unique = withoutNested(targets);
  if (!unique.length) {
    return 0;
  }
  // 複数件の確認は時間がかかるので、件数を出して取り消せるようにする
  const many = unique.length > 1;
  const assessed = await vscode.window.withProgress(
    {
      location: many
        ? vscode.ProgressLocation.Notification
        : vscode.ProgressLocation.Window,
      title: messages.uninstallChecking(),
      cancellable: many,
    },
    async (progress, cancellation) => {
      const abort = new AbortController();
      // 応答が止まった要求があっても、取り消したら何も聞かず消さずに抜ける
      const cancelled = new Promise<Assessed[]>((resolve) =>
        cancellation?.onCancellationRequested(() => {
          abort.abort();
          resolve([]);
        }),
      );
      const assessAll = async () => {
        if (many) {
          await deps.prepare?.(unique, abort.signal, (done, total) =>
            progress.report({
              message: messages.reinstallCheckingEdits(done, total),
            }),
          );
        }
        const results: Assessed[] = [];
        for (const target of unique) {
          if (abort.signal.aborted) {
            break;
          }
          results.push({ ...(await deps.assess(target)), target });
        }
        return abort.signal.aborted ? [] : results;
      };
      return Promise.race([assessAll(), cancelled]);
    },
  );
  if (!assessed.length) {
    return 0;
  }

  const chosen = await confirmUninstall(assessed, deps);
  if (!chosen.length) {
    return 0;
  }
  const removed: Assessed[] = [];
  const errors: string[] = [];
  for (const item of chosen) {
    try {
      // 確認なしで消すものは、直前にも中身が変わっていないことを確かめる
      if (
        item.state === "clean" &&
        item.unchanged &&
        !(await item.unchanged())
      ) {
        errors.push(`${item.target.name}: ${messages.uninstallChanged()}`);
        continue;
      }
      await deps.remove(item.target, deps.trashAvailable);
      removed.push(item);
    } catch (error) {
      errors.push(
        `${item.target.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (removed.length) {
    await deps.afterRemove(removed.map((item) => item.target.root));
  }
  if (errors.length) {
    vscode.window.showErrorMessage(
      messages.uninstallFailed(errors.slice(0, 3).join(" / ")),
    );
  }
  if (removed.length) {
    const restorable = removed.flatMap((item) =>
      item.reinstall
        ? [{ target: item.target, reinstall: item.reinstall }]
        : [],
    );
    const message =
      removed.length === 1 && chosen.length === 1
        ? messages.uninstallSuccess(removed[0].target.name)
        : messages.bulkUninstallSummary(removed.length, errors.length);
    const action = restorable.length ? messages.actionReinstall() : undefined;
    // 通知の応答は待たない。元に戻すのは押されたときだけ
    void vscode.window
      .showInformationMessage(message, ...(action ? [action] : []))
      .then((choice) =>
        action && choice === action ? deps.reinstall(restorable) : undefined,
      );
  }
  return removed.length;
}
