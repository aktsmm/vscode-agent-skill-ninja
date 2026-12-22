// スキル検索機能
// キーワードやカテゴリでスキルを検索

import * as vscode from "vscode";
import {
  SkillIndex,
  Skill,
  Source,
  getLocalizedDescription,
} from "./skillIndex";
import { isJapanese, messages } from "./i18n";
import type { LocalSkill } from "./localSkillScanner";
import {
  getInvocationIconId,
  getInvocationLabelText,
  normalizeSkillInvocation,
} from "./skillInvocation";

export const MAX_SEARCH_RESULTS = 100;

// QuickPick用のアイテム型
export interface SkillQuickPickItem extends vscode.QuickPickItem {
  skill: Skill;
}

export interface SearchSkillsResult {
  items: SkillQuickPickItem[];
  totalMatches: number;
  truncated: boolean;
}

/**
 * ソースタイプの優先度を取得
 */
function getSourceTypePriority(sourceId: string, sources: Source[]): number {
  const source = sources.find((s) => s.id === sourceId);
  if (!source) return 99;
  const priority: Record<string, number> = {
    official: 0,
    "awesome-list": 1,
    community: 2,
  };
  return priority[source.type] ?? 99;
}

/**
 * スキルの検索スコアを計算
 * 高いスコア = より関連性が高い
 */
function calculateSearchScore(skill: Skill, keywords: string[]): number {
  let score = 0;
  const nameLower = skill.name.toLowerCase();
  const descLower = skill.description.toLowerCase();
  const descJaLower = skill.description_ja?.toLowerCase() || "";
  const categoriesLower = skill.categories.map((c) => c.toLowerCase());
  const sourceLower = skill.source.toLowerCase();

  for (const keyword of keywords) {
    // 名前の完全一致（最高スコア）
    if (nameLower === keyword) {
      score += 100;
    }
    // 名前の先頭一致
    else if (nameLower.startsWith(keyword)) {
      score += 50;
    }
    // 名前の部分一致
    else if (nameLower.includes(keyword)) {
      score += 30;
    }
    // カテゴリの一致
    if (categoriesLower.some((cat) => cat.includes(keyword))) {
      score += 20;
    }
    // 説明文の一致（英語・日本語）
    if (descLower.includes(keyword) || descJaLower.includes(keyword)) {
      score += 10;
    }
    // ソースの一致
    if (sourceLower.includes(keyword)) {
      score += 5;
    }
  }

  return score;
}

/**
 * スキルを検索してQuickPickアイテムに変換
 */
export function searchSkills(
  index: SkillIndex | undefined,
  query: string,
  limit: number = MAX_SEARCH_RESULTS,
): SearchSkillsResult {
  const skills = Array.isArray(index?.skills) ? index.skills : [];
  const sources = Array.isArray(index?.sources) ? index.sources : [];
  const lowerQuery = query.toLowerCase().trim();

  // クエリが空の場合はソースタイプ順でソートして返す
  if (!lowerQuery) {
    const sorted = [...skills].sort((a, b) => {
      const priorityA = getSourceTypePriority(a.source, sources);
      const priorityB = getSourceTypePriority(b.source, sources);
      if (priorityA !== priorityB) return priorityA - priorityB;
      return a.name.localeCompare(b.name);
    });
    return {
      items: sorted
        .slice(0, limit)
        .map((skill) => skillToQuickPickItem(skill)),
      totalMatches: sorted.length,
      truncated: sorted.length > limit,
    };
  }

  // スペース区切りで複数キーワード対応（AND検索）
  const keywords = lowerQuery.split(/\s+/).filter((k) => k.length > 0);

  // スコア付きでフィルタリング
  const scoredSkills = skills
    .map((skill) => ({
      skill,
      score: calculateSearchScore(skill, keywords),
    }))
    .filter(({ score }) => score > 0);

  // ソート: 一致度の高い順 → ソースタイプ → 名前順
  scoredSkills.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;

    const priorityA = getSourceTypePriority(a.skill.source, sources);
    const priorityB = getSourceTypePriority(b.skill.source, sources);
    if (priorityA !== priorityB) return priorityA - priorityB;

    // 最後に名前で比較
    return a.skill.name.localeCompare(b.skill.name);
  });

  // 上限件数に制限
  return {
    items: scoredSkills
      .slice(0, limit)
      // VS Code 側の絞り込みで複数キーワードの一致が消えないようにする
      .map(({ skill }) => ({ ...skillToQuickPickItem(skill), alwaysShow: true })),
    totalMatches: scoredSkills.length,
    truncated: scoredSkills.length > limit,
  };
}

const INSTALLED_SCOPE_LABELS = {
  workspace: () => messages.installedScopeWorkspace(),
  userGlobal: () => messages.installedScopeUserGlobal(),
  extension: () => messages.installedScopeExtension(),
  builtIn: () => messages.installedScopeBuiltIn(),
};

/** 複数の workspace フォルダの走査結果をまとめる。共有 root は 1 件にし、複数あればフォルダ名を添える */
export function mergeInstalledSkills(
  scans: ReadonlyArray<{ folderName?: string; skills: LocalSkill[] }>,
): LocalSkill[] {
  const byPath = new Map<string, LocalSkill>();
  for (const { folderName, skills } of scans) {
    for (const skill of skills) {
      if (byPath.has(skill.fullPath)) {
        continue;
      }
      byPath.set(
        skill.fullPath,
        scans.length > 1 && folderName && skill.scope === "workspace"
          ? { ...skill, displayPath: `${folderName}/${skill.displayPath}` }
          : skill,
      );
    }
  }
  return [...byPath.values()];
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * インストール済みスキルを検索する。採点は索引の検索と同じで、ソース種別では並べ替えない。
 * 同名スキルを見分けられるよう、置き場所を表示する。
 */
export function searchInstalledSkills(
  skills: LocalSkill[],
  query: string,
): SearchSkillsResult {
  // .skill-meta.json の値は型が保証されないので、採点前に文字列へ揃える
  const originals = new Map<Skill, LocalSkill>(
    skills.map((skill) => [
      {
        ...skill,
        source: asText(skill.source),
        description: asText(skill.description),
        description_ja: asText(skill.description_ja) || undefined,
        categories: Array.isArray(skill.categories)
          ? skill.categories.filter((item) => typeof item === "string")
          : [],
      },
      skill,
    ]),
  );
  const result = searchSkills(
    {
      version: "",
      lastUpdated: "",
      sources: [],
      categories: [],
      skills: [...originals.keys()],
    },
    query,
    // 手元の一覧なので件数を打ち切らない
    Number.POSITIVE_INFINITY,
  );
  return {
    ...result,
    items: result.items.map((item) => {
      const skill = originals.get(item.skill)!;
      return {
        ...item,
        skill,
        description: `${item.description} • ${INSTALLED_SCOPE_LABELS[skill.scope]()}`,
        detail: `$(folder) ${skill.displayPath} · ${item.detail}`,
        // 複数キーワードの一致を VS Code 側の絞り込みで消さない
        alwaysShow: true,
      };
    }),
  };
}

/**
 * スキルをQuickPickアイテムに変換
 */
function skillToQuickPickItem(skill: Skill): SkillQuickPickItem {
  const isJa = isJapanese();
  const categoryTags =
    skill.categories.length > 0
      ? skill.categories.map((c) => `#${c}`).join(" ")
      : "";
  const desc = getLocalizedDescription(skill, isJa);
  // 手動専用 / モデル専用は、探している最中に見分けられるようアイコンとラベルで示す
  const invocation = normalizeSkillInvocation(skill.invocation);
  const invocationBadge =
    invocation === "auto"
      ? ""
      : ` • ${getInvocationLabelText(invocation, isJa)}`;

  return {
    label: `$(${getInvocationIconId(invocation, "package")}) ${skill.name}`,
    description: `$(repo) ${skill.source}${invocationBadge}`,
    detail: `${desc || (isJa ? "説明なし" : "No description")}${
      categoryTags ? `  ${categoryTags}` : ""
    }`,
    skill: skill,
  };
}
