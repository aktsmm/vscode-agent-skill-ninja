// GitHub API が使えない（SSO 拒否・rate limit）ときに、公開リポジトリだけを匿名の git で読む。
// 返すのは API と同じ形の Response なので、走査・版の解決・絞り込みは呼び出し側のまま使える。
// 資格情報と利用者の URL 書き換えは使わない。proxy と CA の設定だけを引き継ぐ。

import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface GitFallbackOptions {
  /** git の実行ファイル。既定は PATH 上の git */
  gitPath?: () => string;
  /** 保存済みの repository ID。違えば木・版は返さない */
  expectedRepoId?: (
    owner: string,
    repo: string,
  ) => PromiseLike<number | undefined> | number | undefined;
  log?: (line: string) => void;
  onGitMissing?: () => void;
  fetch?: typeof fetch;
  tmpDir?: string;
  env?: NodeJS.ProcessEnv;
  /** テスト用。本番は https のみ */
  remoteUrl?: (owner: string, repo: string) => string;
  allowProtocol?: string;
  timeoutMs?: number;
}

interface TreeItem {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

interface Snapshot {
  commitSha?: string;
  rootSha: string;
  entries: TreeItem[];
  /** この内容を取った時点の repository ID */
  id: number;
}

interface RepositoryInfo {
  id: number;
  nwo: string;
}

type ApiRequest =
  | { kind: "repository" }
  | { kind: "tree"; ref: string; recursive: boolean }
  | { kind: "commit"; ref: string }
  | { kind: "gitCommit"; ref: string }
  | { kind: "contents"; ref: string; dir: string };

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;
// 自分の設定ファイルへ写してよいのは、到達に必要な proxy と CA だけ
const NETWORK_CONFIG_KEY =
  /^http\.(.+\.)?(proxy|proxyauthmethod|proxysslcert|proxysslkey|proxysslcainfo|sslcainfo|sslcapath|sslbackend|sslversion|schannelcheckrevoke|schannelusesslcainfo)$/i;

class GitUnavailableError extends Error {}
class GitCommandError extends Error {
  constructor(readonly missingRef: boolean) {
    super("git command failed");
  }
}

function abortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function isSha(value: string): boolean {
  return /^[0-9a-f]{40}$/i.test(value);
}

function isName(value: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(value) && value !== "..";
}

/** option や refspec として解釈される文字を通さない */
function isRef(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 255 &&
    !/^[-+/.]/.test(value) &&
    // eslint-disable-next-line no-control-regex
    !/[\x00-\x20\x7f~^:?*[\\]|\.\.|@\{|\/\/|\.lock$|[/.]$/.test(value)
  );
}

export function parseApiUrl(
  url: string,
): { owner: string; repo: string; request: ApiRequest } | undefined {
  let parsed: URL;
  let segments: string[];
  try {
    parsed = new URL(url);
    segments = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
  const [prefix, owner, repo, ...rest] = segments;
  if (
    parsed.protocol !== "https:" ||
    parsed.host !== "api.github.com" ||
    prefix !== "repos" ||
    !owner ||
    !repo ||
    !isName(owner) ||
    !isName(repo)
  ) {
    return undefined;
  }
  const result = (request: ApiRequest) => ({ owner, repo, request });
  if (rest.length === 0) {
    return result({ kind: "repository" });
  }
  if (rest[0] === "git" && rest[1] === "trees") {
    const ref = rest.slice(2).join("/");
    return isRef(ref)
      ? result({
          kind: "tree",
          ref,
          recursive: parsed.searchParams.has("recursive"),
        })
      : undefined;
  }
  if (rest[0] === "git" && rest[1] === "commits" && rest.length === 3) {
    return isSha(rest[2])
      ? result({ kind: "gitCommit", ref: rest[2] })
      : undefined;
  }
  if (rest[0] === "commits" && rest.length > 1 && !parsed.search) {
    const ref = rest.slice(1).join("/");
    return isRef(ref) ? result({ kind: "commit", ref }) : undefined;
  }
  if (rest[0] === "contents") {
    const ref = parsed.searchParams.get("ref") ?? "";
    const dir = rest.slice(1).join("/");
    return isRef(ref) && !dir.split("/").includes("..")
      ? result({ kind: "contents", ref, dir })
      : undefined;
  }
  return undefined;
}

function buildGitEnv(
  base: NodeJS.ProcessEnv,
  home: string,
  config: Array<[string, string]>,
  allowProtocol: string,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    // git の動きを変える変数と資格情報は渡さない（CA の指定は残す）
    if (
      (/^git_/i.test(key) && !/^git_ssl_ca(info|path)$/i.test(key)) ||
      /^(ssh_askpass|gh_token|github_token|curl_home|netrc)$/i.test(key)
    ) {
      continue;
    }
    env[key] = value;
  }
  env.HOME = home;
  env.USERPROFILE = home;
  env.XDG_CONFIG_HOME = home;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = path.join(home, "gitconfig");
  env.GIT_TERMINAL_PROMPT = "0";
  env.GCM_INTERACTIVE = "never";
  env.GIT_ALLOW_PROTOCOL = allowProtocol;
  const settings: Array<[string, string]> = [
    ["credential.helper", ""],
    ...config,
  ];
  env.GIT_CONFIG_COUNT = String(settings.length);
  settings.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return env;
}

function runGit(
  gitPath: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    signal: AbortSignal;
    timeoutMs: number;
  },
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(abortError());
      return;
    }
    // cwd を自分の一時フォルダにして、workspace の git.exe を拾わせない
    const child = spawn(gitPath, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      // helper まで止められるよう、プロセスグループを分ける（Windows は taskkill /T）
      detached: process.platform !== "win32",
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let failure: Error | undefined;
    const stop = (error: Error) => {
      failure ??= error;
      if (process.platform === "win32" && child.pid) {
        // git-remote-https を残すと一時フォルダを掴んだままになる
        spawn(
          path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"),
          ["/pid", String(child.pid), "/T", "/F"],
          { stdio: "ignore", windowsHide: true },
        ).on("error", () => child.kill());
      } else if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    };
    const timer = setTimeout(
      () => stop(new GitCommandError(false)),
      options.timeoutMs,
    );
    const onAbort = () => stop(abortError());
    options.signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) {
        stop(new GitCommandError(false));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-4096);
    });
    const finish = () => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
    };
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish();
      reject(error.code === "ENOENT" ? new GitUnavailableError() : error);
    });
    child.on("close", (code) => {
      finish();
      if (failure) {
        reject(failure);
      } else if (code !== 0) {
        // stderr は proxy の資格情報を含み得るので、外へ出さず判定だけに使う
        reject(
          new GitCommandError(
            /couldn't find remote ref|not our ref|unadvertised object/i.test(
              stderr,
            ),
          ),
        );
      } else {
        resolve(Buffer.concat(chunks).toString("utf8"));
      }
    });
  });
}

function parseLsTree(output: string): TreeItem[] {
  return output
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf("\t");
      const [mode, type, sha] = record.slice(0, tab).split(" ");
      return { path: record.slice(tab + 1), mode, type, sha };
    });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

const notFound = () => jsonResponse({ message: "Not Found" }, 404);

/** 走査や照合が API と同じ結果になるよう、指定フォルダ配下を相対パスで返す */
function subtree(snapshot: Snapshot, dir: string): TreeItem[] {
  const prefix = dir ? `${dir}/` : "";
  return snapshot.entries
    .filter((item) => item.path.startsWith(prefix))
    .map((item) => ({ ...item, path: item.path.slice(prefix.length) }));
}

export function createGitApiFallback(options: GitFallbackOptions = {}) {
  const cache = new Map<
    string,
    { at: number; value: Promise<unknown>; controller: AbortController; waiting: number; done: boolean }
  >();
  const fetchImpl = options.fetch ?? ((...args) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const log = (line: string) => options.log?.(`[GIT-FALLBACK] ${line}`);

  /** 同じ対象への同時要求は 1 回にまとめ、全員が中断したときだけ止める */
  function cached<T>(
    key: string,
    signal: AbortSignal | undefined,
    load: (signal: AbortSignal) => Promise<T>,
    ttlMs: number = CACHE_TTL_MS,
  ): Promise<T> {
    let entry = cache.get(key);
    if (!entry || (entry.done && Date.now() - entry.at >= ttlMs)) {
      const controller = new AbortController();
      const created = {
        at: Date.now(),
        controller,
        waiting: 0,
        done: false,
        value: load(controller.signal),
      };
      created.value.then(
        () => {
          created.done = true;
          created.at = Date.now();
        },
        () => {
          if (cache.get(key) === created) {
            cache.delete(key);
          }
        },
      );
      cache.delete(key);
      cache.set(key, created);
      while (cache.size > MAX_CACHE_ENTRIES) {
        cache.delete(cache.keys().next().value as string);
      }
      entry = created;
    }
    const current = entry;
    if (!signal || current.done) {
      current.waiting += 1;
      return current.value as Promise<T>;
    }
    if (signal.aborted) {
      return Promise.reject(abortError());
    }
    current.waiting += 1;
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        current.waiting -= 1;
        if (current.waiting <= 0 && !current.done) {
          current.controller.abort();
          cache.delete(key);
        }
        reject(abortError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
      (current.value as Promise<T>).then(
        (value) => {
          signal.removeEventListener("abort", onAbort);
          resolve(value);
        },
        (error) => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  }

  async function withRepository<T>(
    owner: string,
    repo: string,
    signal: AbortSignal,
    use: (git: (...args: string[]) => Promise<string>, url: string) => Promise<T>,
  ): Promise<T> {
    const root = await fs.promises.mkdtemp(
      path.join(options.tmpDir ?? os.tmpdir(), "skill-ninja-git-"),
    );
    try {
      const home = path.join(root, "home");
      const dir = path.join(root, "repo");
      await fs.promises.mkdir(home);
      await fs.promises.mkdir(dir);
      const gitPath = options.gitPath?.() || "git";
      const source = options.env ?? process.env;
      // 利用者の設定は proxy と CA を読むためだけに開く（通信しない）
      const listed = await runGit(gitPath, ["config", "--list", "-z"], {
        cwd: root,
        env: { ...source, GIT_CEILING_DIRECTORIES: path.dirname(root) },
        signal,
        timeoutMs,
      }).catch((error) => {
        if (error instanceof GitCommandError) {
          return "";
        }
        throw error;
      });
      const config = listed
        .split("\0")
        .filter(Boolean)
        .map((record): [string, string] => {
          const newline = record.indexOf("\n");
          return newline < 0
            ? [record, "true"]
            : [record.slice(0, newline), record.slice(newline + 1)];
        })
        .filter(([key]) => NETWORK_CONFIG_KEY.test(key));
      const env = buildGitEnv(
        source,
        home,
        config,
        options.allowProtocol ?? "https",
      );
      // 一時フォルダの外側にある repository の設定を拾わせない
      env.GIT_CEILING_DIRECTORIES = path.dirname(root);
      const git = (...args: string[]) =>
        runGit(gitPath, args, { cwd: dir, env, signal, timeoutMs });
      const url =
        options.remoteUrl?.(owner, repo) ??
        `https://github.com/${owner}/${repo}.git`;
      await git("init", "--quiet", "--template=");
      return await use(git, url);
    } finally {
      await fs.promises
        .rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
        .catch(() => log("could not remove a temporary folder"));
    }
  }

  function defaultBranch(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<string> {
    return cached(`head:${owner}/${repo}`.toLowerCase(), signal, (inner) =>
      withRepository(owner, repo, inner, async (git, url) => {
        const output = await git("ls-remote", "--symref", "--", url, "HEAD");
        const match = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(output);
        if (!match) {
          throw new GitCommandError(false);
        }
        return match[1];
      }),
    );
  }

  function snapshot(
    owner: string,
    repo: string,
    ref: string,
    signal?: AbortSignal,
  ): Promise<Snapshot> {
    const prefix = `${owner}/${repo}`.toLowerCase();
    return cached(`tree:${prefix}@${ref}`, signal, (inner) =>
      withRepository(owner, repo, inner, async (git, url) => {
        await git("remote", "add", "origin", url);
        await git(
          "fetch",
          "--quiet",
          "--depth",
          "1",
          "--filter=blob:none",
          "--no-tags",
          "origin",
          ref,
        );
        const rootSha = (await git("rev-parse", "FETCH_HEAD^{tree}")).trim();
        // tree そのものを取った場合は commit が無い
        const commitSha = await git("rev-parse", "FETCH_HEAD^{commit}").then(
          (value) => value.trim(),
          () => undefined,
        );
        const entries = parseLsTree(
          await git("ls-tree", "-r", "-t", "-z", "--full-tree", rootSha),
        );
        // 取得後に読み直す。同じ名前の repository に置き換わっていれば ID が変わる
        const { id } = await readRepositoryPage(owner, repo, inner);
        return { commitSha, rootSha, entries, id };
      }),
    );
  }

  function repositoryInfo(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<RepositoryInfo> {
    // 覚えた木と覚えた ID が一致しても置き換えを見落とすので、ID は毎回読み直す
    return cached(
      `page:${owner}/${repo}`.toLowerCase(),
      signal,
      (inner) => readRepositoryPage(owner, repo, inner),
      0,
    );
  }

  /** 公開ページを資格情報なしで読み、repository の ID と現在の名前を返す */
  async function readRepositoryPage(
    owner: string,
    repo: string,
    signal: AbortSignal,
  ): Promise<RepositoryInfo> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    try {
      const response = await fetchImpl(`https://github.com/${owner}/${repo}`, {
        headers: { "User-Agent": "VSCode-SkillNinja", Accept: "text/html" },
        credentials: "omit",
        signal: controller.signal,
      });
      const finalHost = response.url
        ? new URL(response.url).host
        : "github.com";
      const length = Number(response.headers.get("content-length") ?? 0);
      if (!response.ok || finalHost !== "github.com" || length > MAX_PAGE_BYTES) {
        throw new Error("repository page unavailable");
      }
      const page = (await response.text()).slice(0, MAX_PAGE_BYTES);
      const id = Number(
        /<meta name="octolytics-dimension-repository_id" content="(\d+)"/.exec(
          page,
        )?.[1],
      );
      const nwo =
        /<meta name="octolytics-dimension-repository_nwo" content="([^"/]+\/[^"/]+)"/.exec(
          page,
        )?.[1];
      if (!Number.isSafeInteger(id) || id <= 0 || !nwo) {
        throw new Error("repository identity unavailable");
      }
      return { id, nwo };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  async function answer(
    owner: string,
    repo: string,
    request: ApiRequest,
    signal?: AbortSignal,
  ): Promise<Response | undefined> {
    // ID が読めない（非公開を含む）ときは代替しない
    const info = await repositoryInfo(owner, repo, signal);
    if (request.kind === "repository") {
      const branch = await defaultBranch(owner, repo, signal);
      // ID が変わっていれば、API と同じ照合で呼び出し側が止める
      return jsonResponse({
        id: info.id,
        full_name: info.nwo,
        default_branch: branch,
        private: false,
      });
    }
    const expected = await options.expectedRepoId?.(owner, repo);
    if (expected !== undefined && expected !== info.id) {
      log(`${owner}/${repo}: repository id changed; not used`);
      return undefined;
    }

    let current: Snapshot;
    try {
      current = await snapshot(owner, repo, request.ref, signal);
    } catch (error) {
      if (error instanceof GitCommandError && error.missingRef) {
        return notFound();
      }
      throw error;
    }
    if (
      current.id !== info.id ||
      (expected !== undefined && current.id !== expected)
    ) {
      log(`${owner}/${repo}: repository id changed; not used`);
      // 置き換え前の内容も、置き換え後の内容も使い回さない
      cache.delete(`tree:${owner}/${repo}`.toLowerCase() + `@${request.ref}`);
      return undefined;
    }
    if (request.kind === "tree") {
      const sha = isSha(request.ref) ? request.ref.toLowerCase() : current.rootSha;
      const entries = subtree(current, "");
      return jsonResponse({
        sha,
        truncated: false,
        tree: request.recursive
          ? entries
          : entries.filter((item) => !item.path.includes("/")),
      });
    }
    if (!current.commitSha) {
      return notFound();
    }
    if (request.kind === "commit") {
      return jsonResponse({
        sha: current.commitSha,
        commit: { tree: { sha: current.rootSha } },
      });
    }
    if (request.kind === "gitCommit") {
      return jsonResponse({
        sha: current.commitSha,
        tree: { sha: current.rootSha },
      });
    }
    return contents(owner, repo, current, request.dir, signal);
  }

  /** Contents API と同じ形。ファイル本文は raw から読む */
  async function contents(
    owner: string,
    repo: string,
    current: Snapshot,
    dir: string,
    signal?: AbortSignal,
  ): Promise<Response | undefined> {
    const rawUrl = (filePath: string) =>
      `https://raw.githubusercontent.com/${owner}/${repo}/${current.commitSha}/${filePath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
    const self = current.entries.find((item) => item.path === dir);
    if (dir && !self) {
      return notFound();
    }
    if (self?.mode === "120000") {
      const response = await fetchImpl(rawUrl(dir), {
        credentials: "omit",
        signal,
      });
      return response.ok
        ? jsonResponse({ type: "symlink", path: dir, target: await response.text() })
        : undefined;
    }
    if (self && self.type !== "tree") {
      return undefined;
    }
    return jsonResponse(
      subtree(current, dir)
        .filter((item) => !item.path.includes("/"))
        .map((item) => {
          const full = dir ? `${dir}/${item.path}` : item.path;
          const type =
            item.type === "tree"
              ? "dir"
              : item.mode === "120000"
                ? "symlink"
                : "file";
          return {
            name: item.path,
            path: full,
            sha: item.sha,
            type,
            download_url: item.type === "blob" ? rawUrl(full) : null,
          };
        }),
    );
  }

  return async function fallback(
    url: string,
    signal?: AbortSignal,
  ): Promise<Response | undefined> {
    const parsed = parseApiUrl(url);
    if (!parsed) {
      return undefined;
    }
    const { owner, repo, request } = parsed;
    try {
      const response = await answer(owner, repo, request, signal);
      if (response?.ok) {
        log(`${owner}/${repo}: ${request.kind} read with anonymous git`);
      }
      return response;
    } catch (error) {
      if (signal?.aborted) {
        throw abortError();
      }
      if (error instanceof GitUnavailableError) {
        options.onGitMissing?.();
        log(`${owner}/${repo}: git is not available`);
      } else {
        log(`${owner}/${repo}: anonymous read failed`);
      }
      return undefined;
    }
  };
}
