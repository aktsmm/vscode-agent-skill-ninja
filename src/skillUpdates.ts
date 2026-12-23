import {
  fetchGitHubWithOptionalAuthRetry,
  GITHUB_REQUEST_TIMEOUT_MS,
} from "./githubFetch";
import {
  classifyTransportError,
  createGitHubResponseError,
  GitHubResponseError,
  isGitHubResponseError,
} from "./githubResponse";
import type { GitHubDirectoryEntry } from "./githubDirectoryTraversal";

export interface SkillSourceRevision {
  owner: string;
  repo: string;
  ref: string;
  remotePath: string;
  commitSha: string;
  contentSha: string;
  kind: "tree" | "blob";
}

export interface SkillDownloadTarget {
  owner: string;
  repo: string;
  branch: string;
  remotePath: string;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sha(value: unknown): value is string {
  return typeof value === "string" && /^[a-fA-F0-9]{40}$/.test(value);
}

function segment(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_.-]+$/.test(value) &&
    value !== "." &&
    value !== ".."
  );
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function remotePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === "" ||
      (!hasControlCharacters(value) &&
        !/[\\%:*?"<>|]/.test(value) &&
        value
          .split("/")
          .every(
            (part) =>
              part !== "" &&
              part !== "." &&
              part !== ".." &&
              !/[. ]$/.test(part),
          )))
  );
}

function ref(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value !== "." &&
    value !== ".." &&
    !hasControlCharacters(value)
  );
}

function revision(value: unknown): value is SkillSourceRevision {
  return (
    record(value) &&
    segment(value.owner) &&
    segment(value.repo) &&
    ref(value.ref) &&
    remotePath(value.remotePath) &&
    sha(value.commitSha) &&
    sha(value.contentSha) &&
    (value.kind === "tree" ||
      (value.kind === "blob" && /\.md$/i.test(value.remotePath)))
  );
}

function failure(): Error {
  return new Error("Unable to resolve skill source revision.");
}

export class SkillSourcePathMissingError extends Error {
  constructor() {
    super("Skill source path no longer exists.");
    this.name = "SkillSourcePathMissingError";
  }
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error("Skill source revision request cancelled.");
    error.name = "AbortError";
    throw error;
  }
}

interface TreeEntry {
  path: string;
  sha: string;
  type: "tree" | "blob" | "commit";
  mode: string;
  size?: number;
}

interface Tree {
  entries: TreeEntry[];
  truncated: boolean;
}

/**
 * commit と tree は SHA で内容が決まるので、同じ値を API で取り直さない。
 * 大きい repo の tree を抱え込まないよう、少数だけ新しい順に保持する。
 */
const MAX_SNAPSHOT_TREES = 4;
const MAX_SNAPSHOT_COMMITS = 64;
const snapshotTrees = new Map<string, Tree>();
const snapshotRootByCommit = new Map<string, string>();

function snapshotKey(owner: string, repo: string, id: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}@${id.toLowerCase()}`;
}

function rememberSnapshot(
  owner: string,
  repo: string,
  commitSha: string,
  rootSha: string,
  rootTree: Tree,
): void {
  const treeKey = snapshotKey(owner, repo, rootSha);
  snapshotTrees.delete(treeKey);
  snapshotTrees.set(treeKey, rootTree);
  snapshotRootByCommit.set(snapshotKey(owner, repo, commitSha), rootSha);
  while (snapshotTrees.size > MAX_SNAPSHOT_TREES) {
    const oldest = snapshotTrees.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    snapshotTrees.delete(oldest);
  }
  while (snapshotRootByCommit.size > MAX_SNAPSHOT_COMMITS) {
    const oldest = snapshotRootByCommit.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    snapshotRootByCommit.delete(oldest);
  }
}

function getSnapshotTree(
  owner: string,
  repo: string,
  commitSha: string,
): Tree | undefined {
  const rootSha = snapshotRootByCommit.get(
    snapshotKey(owner, repo, commitSha),
  );
  const tree = rootSha
    ? snapshotTrees.get(snapshotKey(owner, repo, rootSha))
    : undefined;
  return tree && !tree.truncated ? tree : undefined;
}

export function clearSkillSnapshotCache(): void {
  snapshotTrees.clear();
  snapshotRootByCommit.clear();
}

/**
 * 解決済みの commit の tree から、1 つのフォルダ直下の一覧を Contents API と同じ形で返す。
 * tree に無い・symlink を含む・tree が途中で切れている場合は undefined を返し、
 * 呼び出し側は従来どおり API で取得する。
 */
export function listSnapshotDirectory(
  owner: string,
  repo: string,
  commitSha: string,
  dirPath: string,
): GitHubDirectoryEntry[] | undefined {
  if (!sha(commitSha)) {
    return undefined;
  }
  const tree = getSnapshotTree(owner, repo, commitSha);
  if (!tree) {
    return undefined;
  }
  const dir = dirPath.replace(/^\/+|\/+$/g, "");
  const prefix = dir ? `${dir}/` : "";
  if (dir && !tree.entries.some((e) => e.path === dir && e.type === "tree")) {
    return undefined;
  }

  const children: GitHubDirectoryEntry[] = [];
  for (const entry of tree.entries) {
    if (!entry.path.startsWith(prefix)) {
      continue;
    }
    const name = entry.path.slice(prefix.length);
    if (!name || name.includes("/")) {
      continue;
    }
    if (entry.type === "tree") {
      children.push({ name, type: "dir", download_url: null });
    } else if (entry.type === "blob") {
      if (entry.mode === "120000") {
        return undefined;
      }
      children.push({
        name,
        type: "file",
        download_url: `https://raw.githubusercontent.com/${owner}/${repo}/${commitSha}/${entry.path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`,
      });
    }
  }
  // 空の tree は実在しない（git は空フォルダを持たない）ので、不整合とみなして API に任せる
  return children.length > 0 ? children : undefined;
}

function parseTree(
  value: unknown,
  expectedSha: string,
  recursive: boolean,
): Tree {
  if (
    !record(value) ||
    !sha(value.sha) ||
    value.sha.toLowerCase() !== expectedSha ||
    typeof value.truncated !== "boolean" ||
    !Array.isArray(value.tree)
  ) {
    throw failure();
  }
  const paths = new Set<string>();
  const entries: TreeEntry[] = value.tree.map((entry: unknown) => {
    if (
      !record(entry) ||
      !remotePath(entry.path) ||
      !entry.path ||
      (!recursive && entry.path.includes("/")) ||
      !sha(entry.sha) ||
      (entry.size !== undefined &&
        (typeof entry.size !== "number" ||
          !Number.isSafeInteger(entry.size) ||
          entry.size < 0)) ||
      (entry.type !== "tree" &&
        entry.type !== "blob" &&
        entry.type !== "commit") ||
      paths.has(entry.path) ||
      (entry.type === "tree" && entry.mode !== "040000") ||
      (entry.type === "blob" &&
        entry.mode !== "100644" &&
        entry.mode !== "100755" &&
        entry.mode !== "120000") ||
      (entry.type === "commit" && entry.mode !== "160000")
    ) {
      throw failure();
    }
    paths.add(entry.path);
    return {
      path: entry.path,
      sha: entry.sha.toLowerCase(),
      type: entry.type as TreeEntry["type"],
      mode: entry.mode as string,
      ...(typeof entry.size === "number" ? { size: entry.size } : {}),
    };
  });
  return { entries, truncated: value.truncated };
}

export function createSkillRevisionResolver(
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
): (target: SkillDownloadTarget) => Promise<SkillSourceRevision> {
  const snapshots = new Map<
    string,
    Promise<{ commitSha: string; rootSha: string; tree: Tree }>
  >();
  const trees = new Map<string, Promise<Tree>>();

  async function json(url: string): Promise<unknown> {
    assertActive(signal);
    const response = await request(url, {
      accept: "application/vnd.github.v3+json",
      token,
      retry: { signal },
    });
    assertActive(signal);
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw createGitHubResponseError(response, body, "Skill revision check");
    }
    const value: unknown = await response.json();
    assertActive(signal);
    return value;
  }

  function tree(
    base: string,
    treeSha: string,
    recursive: boolean,
  ): Promise<Tree> {
    const url = `${base}/git/trees/${treeSha}${recursive ? "?recursive=1" : ""}`;
    let pending = trees.get(url);
    if (!pending) {
      pending = json(url).then((value) => parseTree(value, treeSha, recursive));
      trees.set(url, pending);
    }
    return pending;
  }

  return async (target) => {
    try {
      assertActive(signal);
      if (
        !record(target) ||
        !segment(target.owner) ||
        !segment(target.repo) ||
        !ref(target.branch) ||
        !remotePath(target.remotePath)
      ) {
        throw failure();
      }
      const owner = target.owner.toLowerCase();
      const repo = target.repo.toLowerCase();
      const base = `https://api.github.com/repos/${owner}/${repo}`;
      const key = `${base}/commits/${encodeURIComponent(target.branch)}`;
      let snapshot = snapshots.get(key);
      if (!snapshot) {
        snapshot = (async () => {
          const commit = await json(key);
          if (
            !record(commit) ||
            !sha(commit.sha) ||
            !record(commit.commit) ||
            !record(commit.commit.tree) ||
            !sha(commit.commit.tree.sha)
          ) {
            throw failure();
          }
          const rootSha = commit.commit.tree.sha.toLowerCase();
          const commitSha = commit.sha.toLowerCase();
          const rootTree =
            snapshotTrees.get(snapshotKey(owner, repo, rootSha)) ??
            (await tree(base, rootSha, true));
          rememberSnapshot(owner, repo, commitSha, rootSha, rootTree);
          return { commitSha, rootSha, tree: rootTree };
        })();
        snapshots.set(key, snapshot);
      }
      const current = await snapshot;
      assertActive(signal);
      let selected: TreeEntry | undefined =
        target.remotePath === ""
          ? { path: "", sha: current.rootSha, type: "tree", mode: "040000" }
          : undefined;
      if (target.remotePath && current.tree.truncated) {
        let parentSha = current.rootSha;
        const parts = target.remotePath.split("/");
        for (const [index, part] of parts.entries()) {
          const parent = await tree(base, parentSha, false);
          if (parent.truncated) {
            throw failure();
          }
          selected = parent.entries.find((entry) => entry.path === part);
          if (!selected) {
            throw new SkillSourcePathMissingError();
          }
          if (index < parts.length - 1 && selected.type !== "tree") {
            throw failure();
          }
          parentSha = selected.sha;
        }
      } else if (target.remotePath) {
        selected = current.tree.entries.find(
          (entry) => entry.path === target.remotePath,
        );
      }
      assertActive(signal);
      if (!selected) {
        throw new SkillSourcePathMissingError();
      }
      if (
        selected.type !== "tree" &&
        !(selected.type === "blob" && /\.md$/i.test(target.remotePath))
      ) {
        throw failure();
      }
      return {
        owner,
        repo,
        ref: target.branch,
        remotePath: target.remotePath,
        commitSha: current.commitSha,
        contentSha: selected.sha,
        kind: selected.type as "tree" | "blob",
      };
    } catch (error) {
      assertActive(signal);
      if (error instanceof SkillSourcePathMissingError) {
        throw error;
      }
      if (isGitHubResponseError(error)) {
        throw new GitHubResponseError(
          error.kind,
          error.status,
          "Unable to resolve skill source revision.",
        );
      }
      // 通信の失敗はそのまま返し、呼び出し側が「届かない」と判断できるようにする
      if (classifyTransportError(error) === "transport") {
        throw error;
      }
      throw failure();
    }
  };
}

export async function findRenamedSkillRevision(
  previous: SkillSourceRevision,
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
): Promise<SkillSourceRevision | undefined> {
  if (!revision(previous) || previous.kind !== "tree" || !previous.remotePath) {
    return undefined;
  }
  assertActive(signal);
  const owner = previous.owner.toLowerCase();
  const repo = previous.repo.toLowerCase();
  const response = await request(
    `https://api.github.com/repos/${owner}/${repo}/compare/${previous.commitSha}...${encodeURIComponent(previous.ref)}`,
    { accept: "application/vnd.github.v3+json", token, retry: { signal } },
  );
  assertActive(signal);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw createGitHubResponseError(response, body, "Skill rename check");
  }
  const comparison: unknown = await response.json();
  assertActive(signal);
  if (
    !record(comparison) ||
    comparison.status !== "ahead" ||
    typeof comparison.total_commits !== "number" ||
    comparison.total_commits < 1 ||
    comparison.total_commits > 250 ||
    !record(comparison.base_commit) ||
    !record(comparison.merge_base_commit) ||
    comparison.base_commit.sha !== previous.commitSha ||
    comparison.merge_base_commit.sha !== previous.commitSha ||
    !Array.isArray(comparison.commits) ||
    comparison.commits.length !== comparison.total_commits ||
    !Array.isArray(comparison.files) ||
    comparison.files.length >= 300
  ) {
    return undefined;
  }
  const head = comparison.commits.at(-1);
  if (!record(head) || !sha(head.sha)) {
    return undefined;
  }
  const oldFile = `${previous.remotePath}/SKILL.md`;
  const renames = comparison.files.filter(
    (file: unknown) =>
      record(file) &&
      file.status === "renamed" &&
      file.previous_filename === oldFile &&
      typeof file.filename === "string" &&
      file.filename.endsWith("/SKILL.md"),
  );
  if (renames.length !== 1) {
    return undefined;
  }
  const newPath = (renames[0] as { filename: string }).filename.slice(
    0,
    -"/SKILL.md".length,
  );
  if (newPath === previous.remotePath || !newPath.split("/").every(segment)) {
    return undefined;
  }
  const current = await createSkillRevisionResolver(
    token,
    signal,
    request,
  )({
    owner,
    repo,
    branch: previous.ref,
    remotePath: newPath,
  });
  if (current.commitSha !== head.sha.toLowerCase()) {
    return undefined;
  }
  return current;
}

export function classifySkillUpdate(
  meta: {
    sourceRevision?: SkillSourceRevision;
    repairState?: string;
    incomplete?: boolean;
  },
  current: SkillSourceRevision,
): "changed" | "unchanged" | "untracked" | "repair" {
  if (meta.incomplete || meta.repairState) {
    return "repair";
  }
  if (!revision(current)) {
    throw failure();
  }
  const previous = meta.sourceRevision;
  if (!revision(previous)) {
    return "untracked";
  }
  return previous.owner.toLowerCase() === current.owner.toLowerCase() &&
    previous.repo.toLowerCase() === current.repo.toLowerCase() &&
    previous.ref === current.ref &&
    previous.remotePath === current.remotePath &&
    previous.kind === current.kind &&
    previous.contentSha.toLowerCase() === current.contentSha.toLowerCase()
    ? "unchanged"
    : "changed";
}

export interface SkillRemoteFiles {
  /** スキルフォルダからの相対パス → git blob SHA */
  files: Map<string, string>;
  /** Git tree がサイズを返したファイルだけを含む */
  sizes?: Map<string, number>;
  truncated: boolean;
}

export const MAX_REINSTALL_DIFF_BYTES = 64 * 1024;

/**
 * 明示された 1 ファイルだけを、計画で固定したコミットからサイズ制限付きで読む。
 * truncate は先頭だけ読めば足りる呼び出し（frontmatter の確認）向け。
 */
export async function readSkillRemoteFile(
  target: SkillSourceRevision,
  filePath: string,
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
  options: { truncate?: boolean } = {},
): Promise<Uint8Array> {
  if (
    !revision(target) ||
    !remotePath(filePath) ||
    !filePath ||
    (target.kind === "blob" && filePath !== "SKILL.md")
  ) {
    throw failure();
  }
  assertActive(signal);
  const parts =
    target.kind === "blob"
      ? target.remotePath.split("/")
      : [
          ...target.remotePath.split("/").filter(Boolean),
          ...filePath.split("/"),
        ];
  const url = `https://raw.githubusercontent.com/${target.owner.toLowerCase()}/${target.repo.toLowerCase()}/${target.commitSha.toLowerCase()}/${parts
    .map(encodeURIComponent)
    .join("/")}`;
  const response = await request(url, {
    accept: "application/octet-stream",
    token,
    retry: { signal },
  });
  assertActive(signal);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw createGitHubResponseError(response, body, "Skill diff content check");
  }
  const length = response.headers.get("content-length");
  if (
    !options.truncate &&
    length &&
    /^\d+$/.test(length) &&
    Number(length) > MAX_REINSTALL_DIFF_BYTES
  ) {
    throw new Error("Source file is too large for a text diff.");
  }
  if (!response.body) {
    return new Uint8Array();
  }
  const reader = response.body.getReader();
  let timedOut = false;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  const timer = setTimeout(() => {
    timedOut = true;
    cancel();
  }, GITHUB_REQUEST_TIMEOUT_MS);
  signal?.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    assertActive(signal);
    for (;;) {
      const { done, value } = await reader.read();
      assertActive(signal);
      if (timedOut) {
        throw new Error("Source diff download timed out.");
      }
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > MAX_REINSTALL_DIFF_BYTES) {
        cancel();
        if (options.truncate) {
          chunks.push(value);
          total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
          break;
        }
        throw new Error("Source file is too large for a text diff.");
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}

/**
 * 指定 commit の tree を取得して覚える。同じ commit の多数のスキルを 1 回の取得で照合するため。
 */
export async function primeSkillSnapshot(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
): Promise<void> {
  if (!segment(owner) || !segment(repo) || !sha(commitSha)) {
    throw failure();
  }
  if (getSnapshotTree(owner, repo, commitSha)) {
    return;
  }
  const base = `https://api.github.com/repos/${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const json = async (url: string): Promise<unknown> => {
    assertActive(signal);
    const response = await request(url, {
      accept: "application/vnd.github.v3+json",
      token,
      retry: { signal },
    });
    assertActive(signal);
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw createGitHubResponseError(response, body, "Skill content check");
    }
    return response.json();
  };
  const commit = await json(`${base}/git/commits/${commitSha.toLowerCase()}`);
  if (
    !record(commit) ||
    !record(commit.tree) ||
    !sha(commit.tree.sha)
  ) {
    throw failure();
  }
  const rootSha = commit.tree.sha.toLowerCase();
  const tree = parseTree(
    await json(`${base}/git/trees/${rootSha}?recursive=1`),
    rootSha,
    true,
  );
  rememberSnapshot(owner, repo, commitSha.toLowerCase(), rootSha, tree);
}

/**
 * 指定した revision のスキルフォルダに含まれるファイルと blob SHA を返す。
 * ローカルの内容との照合（独自編集・取得元との一致）にだけ使い、書き込みはしない。
 */
export async function readSkillRemoteFiles(
  target: SkillSourceRevision,
  token?: string,
  signal?: AbortSignal,
  request: typeof fetchGitHubWithOptionalAuthRetry = fetchGitHubWithOptionalAuthRetry,
): Promise<SkillRemoteFiles> {
  if (!revision(target)) {
    throw failure();
  }
  if (target.kind === "blob") {
    return {
      files: new Map([["SKILL.md", target.contentSha.toLowerCase()]]),
      truncated: false,
    };
  }
  assertActive(signal);
  const snapshot = getSnapshotTree(target.owner, target.repo, target.commitSha);
  if (snapshot) {
    const prefix = target.remotePath ? `${target.remotePath}/` : "";
    const blobs = snapshot.entries.filter(
      (entry) => entry.type === "blob" && entry.path.startsWith(prefix),
    );
    return {
      files: new Map(
        blobs.map((entry) => [entry.path.slice(prefix.length), entry.sha]),
      ),
      sizes: new Map(
        blobs
          .filter(
            (entry): entry is TreeEntry & { size: number } =>
              entry.size !== undefined,
          )
          .map((entry) => [entry.path.slice(prefix.length), entry.size]),
      ),
      truncated: false,
    };
  }
  const response = await request(
    `https://api.github.com/repos/${target.owner.toLowerCase()}/${target.repo.toLowerCase()}/git/trees/${target.contentSha.toLowerCase()}?recursive=1`,
    { accept: "application/vnd.github.v3+json", token, retry: { signal } },
  );
  assertActive(signal);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw createGitHubResponseError(response, body, "Skill content check");
  }
  const parsed = parseTree(
    await response.json(),
    target.contentSha.toLowerCase(),
    true,
  );
  return {
    files: new Map(
      parsed.entries
        .filter((entry) => entry.type === "blob")
        .map((entry) => [entry.path, entry.sha]),
    ),
    sizes: new Map(
      parsed.entries
        .filter(
          (entry): entry is TreeEntry & { size: number } =>
            entry.type === "blob" && entry.size !== undefined,
        )
        .map((entry) => [entry.path, entry.size]),
    ),
    truncated: parsed.truncated,
  };
}
