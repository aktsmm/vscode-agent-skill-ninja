export type GitHubFailureKind =
  | "rate-limit"
  | "sso-required"
  | "classic-pat-forbidden"
  | "auth-required"
  | "not-found"
  | "server-error"
  | "transport"
  | "other";

/** SSO で資格情報を拒否され、匿名で取りに行ったことの補足。kind は変えない */
export interface GitHubSsoCause {
  owner: string;
  /** 匿名の上限にも達した（この補足付きの失敗は通知で SSO を案内する） */
  anonymousLimitReached: boolean;
  /** 匿名枠の reset 時刻 */
  resetAt?: string;
}

/** ログ 1 行に出す要求の状況。秘密は含めない */
export interface GitHubRequestInfo {
  repository?: string;
  authenticated?: boolean;
  remaining?: string;
  limit?: string;
  reset?: string;
}

export interface GitHubErrorDetails {
  ssoCause?: GitHubSsoCause;
  ssoCredential?: GitHubSsoCredential;
  ssoExpiresAt?: number;
  request?: GitHubRequestInfo;
}

/**
 * SSO で拒否された資格情報の種類。classic PAT はリンクで認可できる。
 * gh CLI / OAuth / app の token はリンクが開けないことがあるので、SSO のページと
 * `gh auth refresh` で更新し直す
 */
export type GitHubSsoCredential = "classic-pat" | "session";

export function getGitHubSsoCredential(token: string): GitHubSsoCredential {
  return token.startsWith("ghp_") ? "classic-pat" : "session";
}

/** 認可先は classic PAT にだけ query（authorization_request）を残す */
export function getSsoUrlForCredential(
  url: string | undefined,
  credential: GitHubSsoCredential | undefined,
): string | undefined {
  return credential === "classic-pat" ? url : url?.split("?")[0];
}

export class GitHubResponseError extends Error {
  /** 認可先は短命の capability なので、列挙・直列化・ログに出ない形で持つ */
  declare readonly ssoAuthorizationUrl?: string;
  declare readonly ssoExpiresAt?: number;
  readonly ssoCause?: GitHubSsoCause;
  readonly ssoCredential?: GitHubSsoCredential;
  readonly request?: GitHubRequestInfo;

  constructor(
    public readonly kind: GitHubFailureKind,
    public readonly status: number,
    message: string,
    public readonly resetAt?: string,
    ssoAuthorizationUrl?: string,
    details?: GitHubErrorDetails,
  ) {
    super(message);
    this.name = "GitHubResponseError";
    this.ssoCause = details?.ssoCause;
    this.ssoCredential = details?.ssoCredential;
    this.request = details?.request;
    Object.defineProperty(this, "ssoAuthorizationUrl", {
      value: ssoAuthorizationUrl,
      enumerable: false,
    });
    Object.defineProperty(this, "ssoExpiresAt", {
      // 最初の拒否からの期限。後で作る失敗で延ばさない
      value: ssoAuthorizationUrl
        ? (details?.ssoExpiresAt ?? Date.now() + SSO_AUTHORIZATION_URL_TTL_MS)
        : undefined,
      enumerable: false,
    });
  }
}

/** 認可 URL の有効期限（GitHub の案内は 1 時間） */
export const SSO_AUTHORIZATION_URL_TTL_MS = 60 * 60 * 1000;

/** 期限が切れた認可 URL は、認可対象を含まない組織の SSO ページへ落とす */
export function resolveSsoAuthorizationUrl(
  error: Pick<GitHubResponseError, "ssoAuthorizationUrl" | "ssoExpiresAt">,
  now: number = Date.now(),
): string | undefined {
  const url = error.ssoAuthorizationUrl;
  if (!url) {
    return undefined;
  }
  return now < (error.ssoExpiresAt ?? 0) ? url : url.split("?")[0];
}

/** fetch 層が応答に付ける補足。createGitHubResponseError が読み取る */
export interface GitHubResponseAnnotation {
  repository?: string;
  authenticated?: boolean;
  ssoCause?: GitHubSsoCause;
  ssoCredential?: GitHubSsoCredential;
  ssoAuthorizationUrl?: string;
  ssoExpiresAt?: number;
}

const responseAnnotations = new WeakMap<object, GitHubResponseAnnotation>();

export function annotateGitHubResponse(
  response: object,
  annotation: GitHubResponseAnnotation,
): void {
  responseAnnotations.set(response, {
    ...responseAnnotations.get(response),
    ...annotation,
  });
}

/** 文言だけを差し替える。分類、SSO の補足、要求の状況は引き継ぐ */
export function withGitHubErrorMessage(
  error: GitHubResponseError,
  message: string,
): GitHubResponseError {
  return new GitHubResponseError(
    error.kind,
    error.status,
    message,
    error.resetAt,
    error.ssoAuthorizationUrl,
    {
      ssoCause: error.ssoCause,
      ssoCredential: error.ssoCredential,
      ssoExpiresAt: error.ssoExpiresAt,
      request: error.request,
    },
  );
}

export function isGitHubResponseError(
  error: unknown,
): error is GitHubResponseError {
  return error instanceof GitHubResponseError;
}

/**
 * 分類済み error を作れなかった経路のための最後の手段。日本語 UI では自前の文言が
 * 英語マーカーを含まないので、両言語の目印を 1 か所に集める。
 */
const GITHUB_AUTH_MESSAGE_MARKERS = [
  "rate limit",
  "authentication",
  "unauthorized",
  "forbidden",
  "認証",
  "アクセスが拒否",
  "制限に達し",
];

/**
 * status code は裸の部分一致で拾わない。`4291` バイトや `azure-403-troubleshoot`
 * のようなスキル名まで認証エラー扱いになる。
 */
export function containsHttpStatus(
  message: string,
  ...statuses: readonly number[]
): boolean {
  return statuses.some((status) =>
    new RegExp(`(?<![\\w-])${status}(?![\\w-])`).test(message),
  );
}

export function looksLikeGitHubAuthMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    GITHUB_AUTH_MESSAGE_MARKERS.some((marker) => normalized.includes(marker)) ||
    containsHttpStatus(message, 401, 403, 429)
  );
}

export function classifyGitHubFailure(
  response: Pick<Response, "status" | "headers">,
  bodyText: string,
): GitHubFailureKind {
  const lowerBody = bodyText.toLowerCase();
  const headers = response.headers;
  const readHeader = (name: string): string =>
    typeof headers?.get === "function" ? headers.get(name) || "" : "";
  const ssoHeader = readHeader("x-github-sso").toLowerCase();

  if (
    ssoHeader.includes("required") ||
    lowerBody.includes("saml enforcement") ||
    lowerBody.includes("must grant your oauth token access")
  ) {
    return "sso-required";
  }

  if (
    lowerBody.includes("forbids access via a personal access tokens (classic)")
  ) {
    return "classic-pat-forbidden";
  }

  if (
    response.status === 429 ||
    (response.status === 403 && Boolean(readHeader("retry-after").trim())) ||
    readHeader("x-ratelimit-remaining") === "0" ||
    lowerBody.includes("rate limit")
  ) {
    return "rate-limit";
  }

  if (response.status === 404) {
    return "not-found";
  }

  if (response.status === 401 || response.status === 403) {
    return "auth-required";
  }

  if (response.status >= 500) {
    return "server-error";
  }

  return "other";
}

const TRANSPORT_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/**
 * fetch が Response を返さずに throw した場合だけ transient と見なす。
 * 判別できないものは transport 扱いにしない（再試行対象を広げない）。
 */
export function classifyTransportError(
  error: unknown,
): "transport" | undefined {
  // realm をまたぐと instanceof が効かないので、形で判定する
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const candidate = error as {
    code?: unknown;
    cause?: { code?: unknown };
    name?: unknown;
    message?: unknown;
  };

  const codes: unknown[] = [candidate.code, candidate.cause?.code];
  if (
    codes.some(
      (code) => typeof code === "string" && TRANSPORT_ERROR_CODES.has(code),
    )
  ) {
    return "transport";
  }

  // undici は接続失敗を TypeError("fetch failed") + cause で表す
  if (
    candidate.name === "TypeError" &&
    /fetch failed/i.test(String(candidate.message))
  ) {
    return "transport";
  }

  return undefined;
}

const AUTHORIZATION_REQUEST_PATTERN = /^[A-Za-z0-9._~+=%-]{1,4096}$/;

/**
 * `X-GitHub-SSO: required; url=...` から SSO 認可先を取る。
 * `authorization_request` は認可を拒否された資格情報に結び付ける値なので残すが、
 * それ以外の query は捨てる。呼び出し側はメモリにだけ持ち、ログや保存はしない。
 */
export function extractSsoAuthorizationUrl(
  response: Pick<Response, "headers">,
): string | undefined {
  const headers = response.headers;
  const header =
    typeof headers?.get === "function" ? headers.get("x-github-sso") || "" : "";
  const match = /url="?([^\s;,"]+)"?/i.exec(header);
  if (!match) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(match[1]);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "https:" || parsed.host !== "github.com") {
    return undefined;
  }

  if (!/^\/(orgs|enterprises)\/[^/]+\/sso$/.test(parsed.pathname)) {
    return undefined;
  }

  const result = `https://github.com${parsed.pathname}`;
  // 符号化を解くと + が空白になるので、値はそのまま引き継ぐ
  const authorizationRequest = /[?&]authorization_request=([^&#]*)/.exec(
    parsed.search,
  )?.[1];
  return authorizationRequest &&
    AUTHORIZATION_REQUEST_PATTERN.test(authorizationRequest)
    ? `${result}?authorization_request=${authorizationRequest}`
    : result;
}

export function getRateLimitResetAt(
  response: Pick<Response, "headers">,
): string | undefined {
  const headers = response.headers;
  if (typeof headers?.get !== "function") {
    return undefined;
  }

  const resetSeconds = Number(headers.get("x-ratelimit-reset"));
  if (!Number.isFinite(resetSeconds) || resetSeconds <= 0) {
    return undefined;
  }

  return new Date(resetSeconds * 1000).toISOString();
}

export function createGitHubResponseError(
  response: Pick<Response, "status" | "headers">,
  bodyText: string,
  context: string,
): GitHubResponseError {
  const kind = classifyGitHubFailure(response, bodyText);
  const resetAt =
    kind === "rate-limit" ? getRateLimitResetAt(response) : undefined;
  const detail =
    kind === "rate-limit"
      ? `GitHub API rate limit exceeded${resetAt ? ` until ${resetAt}` : ""}`
      : kind === "sso-required"
        ? "GitHub organization SSO authorization is required"
        : kind === "classic-pat-forbidden"
          ? "GitHub organization policy rejected the classic PAT"
          : kind === "auth-required"
            ? "GitHub authentication or repository permission is required"
            : kind === "not-found"
              ? "GitHub resource was not found"
              : kind === "server-error"
                ? `GitHub API returned a server error (${response.status})`
                : `GitHub API request failed (${response.status})`;

  const annotation = responseAnnotations.get(response);
  // SSO の補足は、匿名の上限に当たった失敗（と、拒否された本人の失敗）だけに付ける
  const ssoCause =
    kind === "rate-limit" || kind === "sso-required"
      ? annotation?.ssoCause
      : undefined;
  const readHeader = (name: string): string | undefined =>
    typeof response.headers?.get === "function"
      ? response.headers.get(name) || undefined
      : undefined;

  return new GitHubResponseError(
    kind,
    response.status,
    `${context}: ${detail}`,
    resetAt,
    ssoCause
      ? annotation?.ssoAuthorizationUrl
      : kind === "sso-required"
        ? getSsoUrlForCredential(
            extractSsoAuthorizationUrl(response),
            annotation?.ssoCredential,
          )
        : undefined,
    {
      ssoCause,
      ssoCredential:
        ssoCause || kind === "sso-required"
          ? annotation?.ssoCredential
          : undefined,
      ssoExpiresAt: ssoCause ? annotation?.ssoExpiresAt : undefined,
      request: {
        repository: annotation?.repository,
        authenticated: annotation?.authenticated,
        remaining: readHeader("x-ratelimit-remaining"),
        limit: readHeader("x-ratelimit-limit"),
        reset: getRateLimitResetAt(response),
      },
    },
  );
}

/** 失敗 1 件をログ 1 行にする。token や認可 URL は持たないので出ない */
export function formatGitHubFailureLogLine(
  source: string,
  error: unknown,
): string {
  const clean = (value: string) =>
    value.replace(/[\p{Cc}\s]+/gu, " ").slice(0, 200);
  if (!isGitHubResponseError(error)) {
    const kind = (error as { kind?: unknown })?.kind;
    const name = (error as { name?: unknown })?.name;
    return `[GitHub] source=${clean(source)} kind=${clean(
      String(typeof kind === "string" ? kind : (name ?? "error")),
    )}`;
  }
  const request = error.request;
  const auth =
    request?.authenticated === undefined
      ? "unknown"
      : request.authenticated
        ? "authenticated"
        : "anonymous";
  return [
    `[GitHub] source=${clean(source)}`,
    `status=${error.status}`,
    `kind=${error.kind}`,
    `auth=${auth}`,
    `remaining=${request?.remaining ?? "?"}/${request?.limit ?? "?"}`,
    `reset=${request?.reset ?? "?"}`,
    ...(error.ssoCause ? [`sso=${clean(error.ssoCause.owner)}`] : []),
  ].join(" ");
}
