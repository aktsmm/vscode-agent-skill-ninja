// 上書き前に、インストール済みスキルがローカルで編集されていないかを調べる。
// 比較の基準はインストール時に記録した revision。基準が無い・読めないときは未確認とする。

import * as fs from "fs";
import * as path from "path";
import type { SkillMeta } from "./skillInstaller";
import { readLocalSkillFiles } from "./skillReinstall";
import { diffLocalAgainstRemote } from "./skillReinstallPlan";
import { readSkillRemoteFiles } from "./skillUpdates";

export type LocalEditState = "clean" | "edited" | "unverified";

export async function detectLocalEdits(
  skillDir: string,
  meta: Pick<SkillMeta, "sourceRevision" | "incomplete" | "repairState">,
  token?: string,
  readRemote: typeof readSkillRemoteFiles = readSkillRemoteFiles,
): Promise<LocalEditState> {
  // 壊れた配置の入れ直しは修復なので、確認の対象にしない
  if (!fs.existsSync(skillDir) || meta.incomplete || meta.repairState) {
    return "clean";
  }
  if (!meta.sourceRevision) {
    return "unverified";
  }
  try {
    const local = await readLocalSkillFiles(skillDir);
    const remote = await readRemote(meta.sourceRevision, token);
    if (remote.truncated) {
      return "unverified";
    }
    // 配布元に無くなった分は編集とみなさない。改行と BOM だけの違いも無視する
    const diff = diffLocalAgainstRemote(local, remote.files);
    const edited =
      diff.added.length > 0 ||
      (diff.details ?? []).some(
        (detail) => detail.kind === "changed" && !detail.difference,
      );
    return edited ? "edited" : "clean";
  } catch {
    return "unverified";
  }
}

/**
 * これから同じ source のスキルを上書きする配置先を調べる。
 * 別 source やメタの無いフォルダは、インストーラー側の占有確認に任せる。
 */
export async function detectInstallTargetEdits(
  rootDir: string,
  folderName: string,
  source: string,
  token?: string,
  readRemote: typeof readSkillRemoteFiles = readSkillRemoteFiles,
): Promise<LocalEditState> {
  const skillDir = path.join(rootDir, folderName);
  let meta: SkillMeta;
  try {
    meta = JSON.parse(
      await fs.promises.readFile(
        path.join(skillDir, ".skill-meta.json"),
        "utf8",
      ),
    ) as SkillMeta;
  } catch {
    return "clean";
  }
  return meta?.source?.toLowerCase() === source.toLowerCase()
    ? detectLocalEdits(skillDir, meta, token, readRemote)
    : "clean";
}
