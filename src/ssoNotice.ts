// SSO 拒否の通知。資格情報の種類で案内を変え、SSO を開く・コマンドをコピーした後も
// 同じ通知を出し直して「今すぐ再試行」を選べるようにする。

import {
  isGitHubResponseError,
  resolveSsoAuthorizationUrl,
} from "./githubResponse";

/** 拡張は実行しない。利用者がターミナルで実行する */
export const GH_SSO_REFRESH_COMMAND = "gh auth refresh -h github.com";

export interface SsoNoticeSeams {
  show: (
    message: string,
    ...actions: string[]
  ) => PromiseLike<string | undefined>;
  openExternal: (url: string) => PromiseLike<unknown>;
  copyText: (text: string) => PromiseLike<unknown>;
  /** 認可した資格情報を次の要求で読み直す */
  resetCredentials: () => void;
  messages: {
    actionOpenGitHubSso: () => string;
    actionCopyCommand: () => string;
    githubSsoSessionSteps: (command: string) => string;
    githubSsoSessionStepsRedo: (command: string) => string;
  };
}

/** gh CLI / OAuth / app の token（種類が分からないものを含む） */
export function needsSsoSessionRefresh(error: unknown): boolean {
  return (
    isGitHubResponseError(error) &&
    Boolean(error.ssoCause || error.kind === "sso-required") &&
    error.ssoCredential !== "classic-pat"
  );
}

/**
 * 通知を出し、SSO を開く・コピー以外の選択（再試行、詳細など）を返す。
 * 閉じられたら undefined
 */
export async function showSsoNotice(
  seams: SsoNoticeSeams,
  error: unknown,
  message: string,
  options: { retryAction?: string; actions?: string[] } = {},
): Promise<string | undefined> {
  const session = needsSsoSessionRefresh(error);
  const authorize = seams.messages.actionOpenGitHubSso();
  const copy = seams.messages.actionCopyCommand();
  const url = () =>
    isGitHubResponseError(error)
      ? resolveSsoAuthorizationUrl(error)
      : undefined;
  const actions = [
    ...(url() ? [authorize] : []),
    ...(session ? [copy] : []),
    ...(options.retryAction ? [options.retryAction] : []),
    ...(options.actions ?? []),
  ];
  const steps = session
    ? options.retryAction
      ? seams.messages.githubSsoSessionSteps(GH_SSO_REFRESH_COMMAND)
      : seams.messages.githubSsoSessionStepsRedo(GH_SSO_REFRESH_COMMAND)
    : "";

  for (;;) {
    const choice = await seams.show(
      [message, steps].filter(Boolean).join(" "),
      ...actions,
    );
    if (choice === authorize) {
      // 期限は押した時点で確かめる
      const target = url();
      if (target) {
        await seams.openExternal(target);
        seams.resetCredentials();
      }
      continue;
    }
    if (choice === copy) {
      await seams.copyText(GH_SSO_REFRESH_COMMAND);
      continue;
    }
    if (choice && choice === options.retryAction) {
      seams.resetCredentials();
    }
    return choice;
  }
}
