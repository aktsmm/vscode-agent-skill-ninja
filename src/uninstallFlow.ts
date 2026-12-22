// アンインストールの確認と実行。入れ直せるものは確認せず、そうでないものは理由を示して確認する。
// 確認の文言と動きは Agent Resources Ninja と揃える。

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
}

export function normalizeUninstallConfirmation(
  value: unknown,
): UninstallConfirmation {
  return value === "always" || value === "never" ? value : "auto";
}

const normalizePath = (value?: string) =>
  (value || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");

export async function assessUninstall(
  target: UninstallTarget,
  index: Pick<SkillIndex, "sources" | "skills">,
  deps: {
    folderName(skill: Skill): string;
    detectEdits(skillDir: string, meta: SkillMeta): Promise<LocalEditState>;
    hasUnsavedEdits(skillDir: string): boolean;
  },
): Promise<UninstallAssessment> {
  let meta: SkillMeta;
  try {
    meta = JSON.parse(
      await fs.readFile(
        path.join(target.skillDir, ".skill-meta.json"),
        "utf8",
      ),
    ) as SkillMeta;
  } catch {
    return { state: "unavailable" };
  }
  if (!meta || isLocalInstalledSkillMeta(meta) || meta.reinstallDisabled) {
    return { state: "unavailable" };
  }
  const sourceId = normalizeInstalledSkillSource(meta.source, meta.remotePath);
  if (!index.sources.some((source) => source.id === sourceId)) {
    return { state: "unavailable" };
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
    return { state: "unavailable" };
  }
  // 別のフォルダへ入る入れ直しは「元に戻す」にならない
  const folder = normalizePath(target.relativePath).replace(/\/SKILL\.md$/i, "");
  if (folder.toLowerCase() !== deps.folderName(skill).toLowerCase()) {
    return { state: "unverified" };
  }
  const reinstall = { skill, meta };
  if (deps.hasUnsavedEdits(target.skillDir)) {
    return { state: "edited", reinstall };
  }
  const edits = await deps.detectEdits(target.skillDir, meta);
  return { state: edits, reinstall };
}

export interface UninstallDeps {
  mode: UninstallConfirmation;
  /** リモート接続先などではごみ箱を使えない */
  trashAvailable: boolean;
  assess(target: UninstallTarget): Promise<UninstallAssessment>;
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
  const lines = [
    ...(!single && risky.length ? [lostList(risky)] : []),
    ...(deps.trashAvailable ? [] : [messages.uninstallNoTrash()]),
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
      ? messages.actionMoveOnlyReinstallable()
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
  const assessed = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Window,
      title: messages.uninstallChecking(),
    },
    async () => {
      const results: Assessed[] = [];
      for (const target of unique) {
        results.push({ ...(await deps.assess(target)), target });
      }
      return results;
    },
  );

  const chosen = await confirmUninstall(assessed, deps);
  if (!chosen.length) {
    return 0;
  }
  const removed: Assessed[] = [];
  const errors: string[] = [];
  for (const item of chosen) {
    try {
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
