// 起動時の「索引に無いスキル」警告。同じスキルはユーザー全体で一度だけ知らせる。

import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { messages } from "./i18n";
import { normalizeInstalledSkillSource } from "./installedSkillIndex";
import type { SkillIndex } from "./skillIndex";
import type { SkillMeta } from "./skillInstaller";
import { normalizeRedirectPath } from "./skillRedirects";
import {
  createUpstreamInspector,
  parseGitHubRepo,
  type UpstreamSkillStatus,
} from "./upstreamSkillStatus";

export const WARNED_MISSING_SKILLS_KEY = "skillNinja.warnedMissingSkills";
const MAX_WARNED_KEYS = 2000;
const MAX_LISTED_NAMES = 3;

export function buildMissingSkillKey(
  meta: Pick<SkillMeta, "name" | "source" | "remotePath">,
): string {
  const remotePath = (meta.remotePath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return JSON.stringify([
    normalizeInstalledSkillSource(meta.source, meta.remotePath),
    remotePath,
    meta.name,
  ]);
}

/** ウィンドウは globalState をすぐには共有しないので、排他作成できた方だけが知らせる */
export async function claimMissingSkillNotice(
  storageDir: string,
  key: string,
): Promise<boolean> {
  const directory = path.join(storageDir, "missing-skill-notices");
  try {
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(
      path.join(directory, createHash("sha256").update(key).digest("hex")),
      "",
      { flag: "wx" },
    );
    return true;
  } catch (error) {
    // 記録できないだけなら、知らせる方を選ぶ
    return (error as NodeJS.ErrnoException).code !== "EEXIST";
  }
}

export type MissingSkillStatus =
  | UpstreamSkillStatus
  | { kind: "source-missing" };

/** 索引の更新で解決しうるか。調べられなかった場合は更新を提案する */
export function canIndexUpdateResolve(status: MissingSkillStatus): boolean {
  return status.kind === "present" || status.kind === "unknown";
}

export async function inspectMissingSkill(
  index: Pick<SkillIndex, "sources" | "redirects">,
  meta: SkillMeta,
  inspector: Pick<ReturnType<typeof createUpstreamInspector>, "status">,
  isQuotaLow: () => boolean = () => false,
): Promise<MissingSkillStatus> {
  const sourceId = normalizeInstalledSkillSource(meta.source, meta.remotePath);
  const source = index.sources.find((candidate) => candidate.id === sourceId);
  if (!source) {
    return { kind: "source-missing" };
  }
  const repo = parseGitHubRepo(source.url);
  const path = normalizeRedirectPath((meta.remotePath || "").replace(/^\/+/, ""));
  if (!repo || !path || isQuotaLow()) {
    return { kind: "unknown" };
  }
  return inspector.status({
    repo,
    ref: meta.sourceRevision?.ref || source.branch || "HEAD",
    sourceId,
    path,
    installedAt: meta.installedAt,
    bundled: index.redirects,
  });
}

export interface MissingSkillSummary {
  message: string;
  resolvable: string[];
  links: Array<{ label: string; url: string }>;
}

export function summarizeMissingSkills(
  results: ReadonlyArray<{ name: string; status: MissingSkillStatus }>,
): MissingSkillSummary {
  const resolvable: string[] = [];
  const moved: string[] = [];
  const removed: string[] = [];
  const unregistered: string[] = [];
  const links: MissingSkillSummary["links"] = [];
  for (const { name, status } of results) {
    if (status.kind === "moved") {
      moved.push(`${name} → ${status.to}`);
      links.push({ label: `${name} → ${status.to}`, url: status.url });
    } else if (status.kind === "removed") {
      removed.push(name);
      links.push({ label: name, url: status.url });
    } else if (status.kind === "source-missing") {
      unregistered.push(name);
    } else {
      resolvable.push(name);
    }
  }
  const message = [
    resolvable.length &&
      messages.missingSkillsNotIndexed(
        resolvable.length,
        listNames(resolvable),
      ),
    moved.length && messages.missingSkillsMoved(listNames(moved)),
    removed.length && messages.missingSkillsRemoved(listNames(removed)),
    unregistered.length &&
      messages.missingSkillsSourceUnregistered(listNames(unregistered)),
  ]
    .filter((part): part is string => Boolean(part))
    .join(" ");
  return { message, resolvable, links };
}

export async function openUpstreamChange(
  links: MissingSkillSummary["links"],
): Promise<void> {
  const link =
    links.length === 1
      ? links[0]
      : await vscode.window.showQuickPick(
          links.map((candidate) => ({
            ...candidate,
            description: candidate.url,
          })),
        );
  if (link) {
    await vscode.env.openExternal(vscode.Uri.parse(link.url));
  }
}

export interface MissingSkillWarningDeps<E extends { meta: SkillMeta }> {
  entries: E[];
  state: vscode.Memento;
  /** 同時に開いた別ウィンドウと取り合う。false なら別のウィンドウが知らせる */
  claim?(key: string): Promise<boolean>;
  inspect(entry: E): Promise<MissingSkillStatus>;
  /** 索引の更新で解決しうるものだけを渡す */
  updateIndex(entries: E[]): Promise<void>;
  stopChecking(entries: E[]): Promise<void>;
}

function listNames(names: string[]): string {
  return `${names.slice(0, MAX_LISTED_NAMES).join(", ")}${names.length > MAX_LISTED_NAMES ? "..." : ""}`;
}

export async function runMissingSkillWarning<E extends { meta: SkillMeta }>(
  deps: MissingSkillWarningDeps<E>,
): Promise<void> {
  const warned = new Set(
    deps.state.get<string[]>(WARNED_MISSING_SKILLS_KEY, []),
  );
  const groups = new Map<string, E[]>();
  for (const entry of deps.entries) {
    const key = buildMissingSkillKey(entry.meta);
    if (!warned.has(key)) {
      groups.set(key, [...(groups.get(key) || []), entry]);
    }
  }
  if (groups.size === 0) {
    return;
  }
  // 表示前に記録し、並行して開いた別ウィンドウでも繰り返さない
  await deps.state.update(
    WARNED_MISSING_SKILLS_KEY,
    [...warned, ...groups.keys()].slice(-MAX_WARNED_KEYS),
  );
  if (deps.claim) {
    for (const key of [...groups.keys()]) {
      if (!(await deps.claim(key))) {
        groups.delete(key);
      }
    }
    if (groups.size === 0) {
      return;
    }
  }

  const results: Array<{
    name: string;
    status: MissingSkillStatus;
    entries: E[];
  }> = [];
  for (const entries of groups.values()) {
    results.push({
      name: entries[0].meta.name,
      status: await deps.inspect(entries[0]),
      entries,
    });
  }
  const summary = summarizeMissingSkills(results);
  const resolvable = results
    .filter(({ status }) => canIndexUpdateResolve(status))
    .flatMap(({ entries }) => entries);

  const updateAction = messages.actionUpdateIndex();
  const changeAction = messages.actionShowUpstreamChange();
  const stopAction = messages.actionStopChecking();
  const action = await vscode.window.showWarningMessage(
    summary.message,
    ...(resolvable.length ? [updateAction] : []),
    ...(summary.links.length ? [changeAction] : []),
    stopAction,
  );

  if (action === updateAction) {
    await deps.updateIndex(resolvable);
  } else if (action === changeAction) {
    await openUpstreamChange(summary.links);
  } else if (action === stopAction) {
    await deps.stopChecking([...groups.values()].flat());
  }
}
