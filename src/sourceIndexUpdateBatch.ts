import { isGitHubResponseError } from "./githubResponse";

export interface SourceIndexUpdateFailure<TEntry> {
  entry: TEntry;
  error: unknown;
}

export interface OwnerDeferredEntry<TEntry> {
  entry: TEntry;
  owner: string;
  retryAt?: string;
}

export interface SourceIndexUpdateBatchResult<TEntry, TValue> {
  value: TValue;
  succeeded: TEntry[];
  failures: SourceIndexUpdateFailure<TEntry>[];
  skipped: TEntry[];
  /** SSO 拒否後の匿名上限で、同じ owner の分だけ持ち越したもの */
  deferredByOwner: OwnerDeferredEntry<TEntry>[];
}

export function getSourceOwner(url: string | undefined): string | undefined {
  return /github\.com\/([^/]+)\//i.exec(url ?? "")?.[1].toLowerCase();
}

/** 匿名の上限が SSO 拒否に由来するときだけ、その owner に限った失敗とみなす */
export function getOwnerLimit(
  error: unknown,
): { owner: string; retryAt?: string } | undefined {
  if (!isGitHubResponseError(error) || !error.ssoCause?.anonymousLimitReached) {
    return undefined;
  }
  return {
    owner: error.ssoCause.owner.toLowerCase(),
    retryAt: error.ssoCause.resetAt,
  };
}

export async function runSourceIndexUpdateBatch<TEntry, TValue>(
  entries: TEntry[],
  initialValue: TValue,
  update: (value: TValue, entry: TEntry) => Promise<TValue>,
  getOwner: (entry: TEntry) => string | undefined = () => undefined,
): Promise<SourceIndexUpdateBatchResult<TEntry, TValue>> {
  let value = initialValue;
  const succeeded: TEntry[] = [];
  const failures: SourceIndexUpdateFailure<TEntry>[] = [];
  let skipped: TEntry[] = [];
  const deferredByOwner: OwnerDeferredEntry<TEntry>[] = [];
  const limitedOwners = new Map<string, string | undefined>();

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const owner = getOwner(entry);
    if (owner && limitedOwners.has(owner)) {
      deferredByOwner.push({ entry, owner, retryAt: limitedOwners.get(owner) });
      continue;
    }
    try {
      value = await update(value, entry);
      succeeded.push(entry);
    } catch (error) {
      failures.push({ entry, error });
      const limit = getOwnerLimit(error);
      if (limit) {
        limitedOwners.set(limit.owner, limit.retryAt);
        if (owner) {
          limitedOwners.set(owner, limit.retryAt);
        }
        deferredByOwner.push({
          entry,
          owner: owner ?? limit.owner,
          retryAt: limit.retryAt,
        });
        continue;
      }
      if (isGitHubResponseError(error) && error.kind === "rate-limit") {
        skipped = entries.slice(index + 1);
        break;
      }
    }
  }

  return { value, succeeded, failures, skipped, deferredByOwner };
}

/**
 * 再試行集合は failures ∪ skipped。
 * rate limit を起こした要素は failures 側に入るので、skipped だけから作ると原因要素を落とす。
 */
export function getSourceIndexUpdateRetryEntries<TEntry, TValue>(
  result: Pick<
    SourceIndexUpdateBatchResult<TEntry, TValue>,
    "failures" | "skipped"
  >,
): TEntry[] {
  const entries: TEntry[] = [];
  const seen = new Set<TEntry>();

  for (const entry of [
    ...result.failures.map((failure) => failure.entry),
    ...result.skipped,
  ]) {
    if (seen.has(entry)) {
      continue;
    }

    seen.add(entry);
    entries.push(entry);
  }

  return entries;
}
