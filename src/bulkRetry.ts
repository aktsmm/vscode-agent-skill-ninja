import type { BulkInstallOutcomeOf } from "./bulkInstall";

const failureKinds = new Set([
  "server-error",
  "transport",
  "rate-limit",
  "auth",
  "auth-required",
  "sso-required",
  "classic-pat-forbidden",
  "other",
  "not-found",
  "policy-limit",
  "filesystem",
  "cancelled",
  "unknown",
  "recovery-required",
  "recovery-store",
  "busy",
  "sibling-recovery",
  "unsaved",
]);
const blockedKinds = new Set(["busy", "sibling-recovery", "unsaved"]);

export function formatBulkFailureDetails<TItem>(
  outcomes: BulkInstallOutcomeOf<TItem>[],
  manualRetries: number,
): string {
  const lines = outcomes
    .filter((outcome) => outcome.status !== "ok")
    .slice(0, 20)
    .map((outcome, index) => {
      const kinds = (
        outcome.failureKinds?.length ? outcome.failureKinds : ["unknown"]
      ).map((kind) => (failureKinds.has(kind) ? kind : "unknown"));
      const status =
        outcome.attempts === 0
          ? "not attempted"
          : outcome.status === "partial"
            ? "partial"
            : "failed";
      const attempts =
        outcome.attempts === 0 ? 0 : outcome.attempts === 2 ? 2 : 1;
      const previous = outcome.previousFailureKinds?.map((kind) =>
        failureKinds.has(kind) ? kind : "unknown",
      );
      const previousDetails = previous?.length
        ? `; previous kinds=${[...new Set(previous)].join(", ")}`
        : "";
      return `- Item ${index + 1}: ${status}; kinds=${[...new Set(kinds)].join(", ")}; attempts in last batch=${attempts}${previousDetails}`;
    });
  return `**Bulk install diagnostics**\nManual retries: ${manualRetries === 1 ? 1 : 0}\n${lines.join("\n")}\n\nSkill names, repository URLs, local paths and raw errors are omitted. Add only details that are safe to share.`;
}

export function showBulkFailureActions<TItem>(
  summary: string,
  outcomes: BulkInstallOutcomeOf<TItem>[],
  manualRetries: number,
  deps: {
    retryLabel(count: number): string;
    reportLabel: string;
    recoveryLabel?: string;
    stoppedText: string;
    showWarning(
      message: string,
      ...actions: string[]
    ): Thenable<string | undefined>;
    retry(items: TItem[]): Promise<void>;
    report(details: string): Promise<void>;
    reviewRecovery?(): Promise<void>;
    onError(): void;
  },
): void {
  const rateLimitReached = outcomes.some((outcome) =>
    outcome.failureKinds?.includes("rate-limit"),
  );
  const retryable =
    manualRetries === 0 && !rateLimitReached
      ? outcomes.filter(
          (outcome) =>
            outcome.status !== "ok" &&
            !!outcome.failureKinds?.length &&
            outcome.failureKinds.every(
              (kind) => kind === "transport" || kind === "server-error",
            ),
        )
      : [];
  const retryLabel = deps.retryLabel(retryable.length);
  const hasRecovery = outcomes.some((outcome) =>
    outcome.failureKinds?.some(
      (kind) => kind === "recovery-required" || kind === "recovery-store",
    ),
  );
  const actions = retryable.length
    ? [retryLabel, deps.reportLabel]
    : [deps.reportLabel];
  if (hasRecovery && deps.recoveryLabel && deps.reviewRecovery) {
    actions.push(deps.recoveryLabel);
  }
  // 利用者が待つか解決すれば済むものは、再試行の停止やバグ報告を勧めない
  const expected = outcomes
    .filter((outcome) => outcome.status !== "ok")
    .every((outcome) =>
      outcome.failureKinds?.every((kind) => blockedKinds.has(kind)),
    );
  void deps
    .showWarning(
      retryable.length || rateLimitReached || hasRecovery || expected
        ? summary
        : `${summary}${deps.stoppedText}`,
      ...actions,
    )
    .then(async (choice) => {
      if (choice === deps.reportLabel) {
        await deps.report(formatBulkFailureDetails(outcomes, manualRetries));
      } else if (retryable.length && choice === retryLabel) {
        await deps.retry(retryable.map((outcome) => outcome.item));
      } else if (hasRecovery && choice === deps.recoveryLabel) {
        await deps.reviewRecovery?.();
      }
    })
    .then(undefined, deps.onError);
}
