// 配布元が宣言する「旧パス → 新パス」。第三者の入力なので、形とパスを検証してから使う。

export interface SkillRedirect {
  from: string;
  to: string;
  /** この日より前にインストールしたコピーにだけ適用する */
  date: string;
}

export interface SourceSkillRedirect extends SkillRedirect {
  source: string;
}

export const SKILL_REDIRECTS_FILE = "skill-redirects.json";
export const SKILL_REDIRECTS_MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 1000;
const MAX_PATH_LENGTH = 512;
const MAX_CHAIN_LENGTH = 10;

/** SKILL.md を指す表記と末尾の区切りを、index の path と同じ形へ揃える */
export function normalizeRedirectPath(value: string): string {
  return value
    .trim()
    .replace(/^\.\//, "")
    .replace(/\/SKILL\.md$/i, "")
    .replace(/\/+$/, "");
}

export function isSafeRepoPath(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_PATH_LENGTH &&
    !Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    }) &&
    !/[\\%:*?"<>|]/.test(value) &&
    value
      .split("/")
      .every(
        (part) =>
          part !== "" && part !== "." && part !== ".." && !/[. ]$/.test(part),
      )
  );
}

function isDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  );
}

function parseRedirect(raw: unknown): SkillRedirect | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const { from, to, date } = raw as Record<string, unknown>;
  if (typeof from !== "string" || typeof to !== "string" || !isDate(date)) {
    return undefined;
  }
  const source = normalizeRedirectPath(from);
  const target = normalizeRedirectPath(to);
  return isSafeRepoPath(source) && isSafeRepoPath(target) && source !== target
    ? { from: source, to: target, date }
    : undefined;
}

/** インストール済みと上流の SKILL.md が別のスキルかを比べるための frontmatter name */
export function readSkillFrontmatterName(content: string): string | undefined {
  const frontmatter = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  const value = frontmatter?.match(/^name:[ \t]*(.+?)[ \t]*$/m)?.[1];
  const name = value?.replace(/^(["'])(.*)\1$/, "$2").trim();
  return name || undefined;
}

export function parseSkillRedirects(entries: unknown): SkillRedirect[] {
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries
    .slice(0, MAX_REDIRECTS)
    .map(parseRedirect)
    .filter((entry): entry is SkillRedirect => entry !== undefined);
}

export function parseSourceSkillRedirects(
  entries: unknown,
): SourceSkillRedirect[] {
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries.slice(0, MAX_REDIRECTS).flatMap((raw) => {
    const redirect = parseRedirect(raw);
    const source = (raw as { source?: unknown } | null)?.source;
    return redirect && typeof source === "string" && source
      ? [{ ...redirect, source }]
      : [];
  });
}

export function parseSkillRedirectsFile(content: string): SkillRedirect[] {
  if (content.length > SKILL_REDIRECTS_MAX_BYTES) {
    return [];
  }
  try {
    const parsed = JSON.parse(content) as {
      version?: unknown;
      redirects?: unknown;
    };
    return parsed?.version === 1 ? parseSkillRedirects(parsed.redirects) : [];
  } catch {
    return [];
  }
}

/**
 * インストール日より後の宣言だけをたどる。同じ日の宣言は同時の入れ替えとみなし、
 * 続けて適用しない（A→B と B→C が同じ日なら、A の移動先は B）。
 */
export function findDeclaredRedirect(
  redirects: readonly SkillRedirect[],
  fromPath: string,
  installedAt: string | undefined,
): SkillRedirect | undefined {
  const start = normalizeRedirectPath(fromPath);
  const installed = installedAt ? Date.parse(installedAt) : NaN;
  let current = start;
  let lastDate = "";
  for (let hop = 0; hop < MAX_CHAIN_LENGTH; hop += 1) {
    const next = redirects
      .filter(
        (entry) =>
          entry.from === current &&
          entry.date > lastDate &&
          !(installed >= Date.parse(`${entry.date}T00:00:00Z`)),
      )
      .sort((left, right) => left.date.localeCompare(right.date))[0];
    if (!next) {
      break;
    }
    current = next.to;
    lastDate = next.date;
  }
  return current === start
    ? undefined
    : { from: start, to: current, date: lastDate };
}
