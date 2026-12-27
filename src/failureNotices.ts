// 自動で出す失敗の通知は、同じ原因につき 1 日 1 回にする。利用者の操作では毎回出す。

import { isGitHubResponseError } from "./githubResponse";

export type FailureNoticeDays = Record<string, string>;

const MAX_NOTICE_KEYS = 100;

/** 原因の単位。SSO は組織ごと、GitHub の失敗は分類ごと */
export function getFailureNoticeKey(error: unknown): string {
  if (isGitHubResponseError(error)) {
    return error.ssoCause?.anonymousLimitReached
      ? `sso:${error.ssoCause.owner}`
      : `github:${error.kind}`;
  }
  return "other";
}

export function claimDailyNotice(
  stored: unknown,
  key: string,
  today: string,
): { notify: boolean; days: FailureNoticeDays } {
  const days: FailureNoticeDays = {};
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const [name, day] of Object.entries(stored)) {
      if (day === today && Object.keys(days).length < MAX_NOTICE_KEYS) {
        days[name] = today;
      }
    }
  }
  const notify = !Object.hasOwn(days, key);
  days[key] = today;
  return { notify, days };
}
