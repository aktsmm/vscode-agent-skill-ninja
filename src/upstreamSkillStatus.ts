// 索引に無い・移動したスキルが上流でどうなったかを調べる。
// 優先順は「配布元の宣言」「Git 履歴の改名」「削除コミット」。置き換えはせず、提案の材料だけ返す。

import { fetchGitHubWithOptionalAuthRetry } from "./githubFetch";
import {
  findDeclaredRedirect,
  isSafeRepoPath,
  parseSkillRedirectsFile,
  SKILL_REDIRECTS_FILE,
  SKILL_REDIRECTS_MAX_BYTES,
  type SkillRedirect,
  type SourceSkillRedirect,
} from "./skillRedirects";
import {
  createSkillRevisionResolver,
  readSkillRemoteFiles,
  SkillSourcePathMissingError,
} from "./skillUpdates";

export interface UpstreamRepo {
  owner: string;
  repo: string;
}

export type UpstreamSkillStatus =
  | { kind: "present" }
  | { kind: "moved"; to: string; via: "declared" | "history"; url: string }
  | { kind: "removed"; url: string }
  | { kind: "unknown" };

export interface SkillPathHistory {
  commitSha: string;
  to?: string;
}

const MAX_COMMIT_FILE_PAGES = 3;

export function parseGitHubRepo(url: string): UpstreamRepo | undefined {
  const match = url.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i,
  );
  return match && match[1] !== ".." && match[2] !== ".."
    ? { owner: match[1], repo: match[2] }
    : undefined;
}

export function buildCommitUrl(repo: UpstreamRepo, commitSha: string): string {
  return `https://github.com/${repo.owner}/${repo.repo}/commit/${commitSha}`;
}

const encodePath = (value: string) =>
  value.split("/").map(encodeURIComponent).join("/");

export function createUpstreamInspector(
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
  resolveRevision = createSkillRevisionResolver(token, signal, request),
) {
  const redirectFiles = new Map<string, Promise<SkillRedirect[]>>();

  async function json(url: string): Promise<unknown> {
    const response = await request(url, {
      accept: "application/vnd.github.v3+json",
      token,
      retry: { signal },
    });
    return response.ok ? await response.json() : undefined;
  }

  function fetchRepositoryRedirects(
    repo: UpstreamRepo,
    ref: string,
  ): Promise<SkillRedirect[]> {
    const url = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${encodePath(ref)}/${SKILL_REDIRECTS_FILE}`;
    let pending = redirectFiles.get(url);
    if (!pending) {
      pending = (async () => {
        try {
          const response = await request(url, {
            accept: "application/octet-stream",
            token,
            retry: { signal },
          });
          const length = Number(response.headers?.get("content-length"));
          if (!response.ok || length > SKILL_REDIRECTS_MAX_BYTES) {
            return [];
          }
          return parseSkillRedirectsFile(await response.text());
        } catch {
          return [];
        }
      })();
      redirectFiles.set(url, pending);
    }
    return pending;
  }

  /** 配布元の宣言を先に並べ、同じ日なら配布元側を優先する */
  async function declaredRedirect(
    repo: UpstreamRepo,
    ref: string,
    sourceId: string,
    bundled: readonly SourceSkillRedirect[] | undefined,
    path: string,
    installedAt: string | undefined,
  ): Promise<SkillRedirect | undefined> {
    return findDeclaredRedirect(
      [
        ...(await fetchRepositoryRedirects(repo, ref)),
        ...(bundled || []).filter(
          (entry) => entry.source.toLowerCase() === sourceId.toLowerCase(),
        ),
      ],
      path,
      installedAt,
    );
  }

  /** 旧パスに最後に触れたコミットから、改名先か削除コミットを読む */
  async function pathHistory(
    repo: UpstreamRepo,
    ref: string,
    path: string,
  ): Promise<SkillPathHistory | undefined> {
    if (!isSafeRepoPath(path)) {
      return undefined;
    }
    const base = `https://api.github.com/repos/${repo.owner}/${repo.repo}`;
    const commits = (await json(
      `${base}/commits?sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=1`,
    )) as Array<{ sha?: unknown }> | undefined;
    const commitSha = Array.isArray(commits) ? commits[0]?.sha : undefined;
    if (typeof commitSha !== "string" || !/^[a-f0-9]{40}$/i.test(commitSha)) {
      return undefined;
    }

    const single = /\.md$/i.test(path);
    const marker = single ? path : `${path}/SKILL.md`;
    for (let page = 1; page <= MAX_COMMIT_FILE_PAGES; page += 1) {
      const commit = (await json(
        `${base}/commits/${commitSha}?per_page=100&page=${page}`,
      )) as { files?: unknown } | undefined;
      const files = Array.isArray(commit?.files) ? commit.files : [];
      const renamed = files.find(
        (file) =>
          (file as { status?: unknown }).status === "renamed" &&
          (file as { previous_filename?: unknown }).previous_filename ===
            marker,
      ) as { filename?: unknown } | undefined;
      if (renamed && typeof renamed.filename === "string") {
        const to = single
          ? renamed.filename
          : renamed.filename.replace(/\/SKILL\.md$/i, "");
        const validTarget =
          (single || renamed.filename.endsWith("/SKILL.md")) &&
          isSafeRepoPath(to) &&
          to !== path;
        return validTarget ? { commitSha, to } : { commitSha };
      }
      if (files.length < 100) {
        break;
      }
    }
    return { commitSha };
  }

  async function status(input: {
    repo: UpstreamRepo;
    ref: string;
    sourceId: string;
    path: string;
    installedAt?: string;
    bundled?: readonly SourceSkillRedirect[];
  }): Promise<UpstreamSkillStatus> {
    const { repo, ref, path } = input;
    const treeUrl = (target: string) =>
      `https://github.com/${repo.owner}/${repo.repo}/${/\.md$/i.test(target) ? "blob" : "tree"}/${encodePath(ref)}/${encodePath(target)}`;
    try {
      const declared = await declaredRedirect(
        repo,
        ref,
        input.sourceId,
        input.bundled,
        path,
        input.installedAt,
      );
      if (declared) {
        return {
          kind: "moved",
          to: declared.to,
          via: "declared",
          url: treeUrl(declared.to),
        };
      }
      let skillGone = false;
      try {
        const revision = await resolveRevision({
          owner: repo.owner,
          repo: repo.repo,
          branch: ref,
          remotePath: path,
        });
        if (revision.kind === "tree") {
          // フォルダが残っていても SKILL.md が無ければ、索引の更新では見つからない
          const remote = await readSkillRemoteFiles(
            revision,
            token,
            signal,
            request,
          );
          skillGone =
            !remote.truncated &&
            ![...remote.files.keys()].some(
              (file) => file.toLowerCase() === "skill.md",
            );
        }
        if (!skillGone) {
          return { kind: "present" };
        }
      } catch (error) {
        if (!(error instanceof SkillSourcePathMissingError)) {
          return { kind: "unknown" };
        }
      }
      const history = await pathHistory(repo, ref, path);
      if (!history) {
        return { kind: "unknown" };
      }
      return history.to
        ? {
            kind: "moved",
            to: history.to,
            via: "history",
            url: buildCommitUrl(repo, history.commitSha),
          }
        : { kind: "removed", url: buildCommitUrl(repo, history.commitSha) };
    } catch {
      return { kind: "unknown" };
    }
  }

  return { fetchRepositoryRedirects, declaredRedirect, pathHistory, status };
}
