import * as os from "os";
import * as path from "path";

import type { Source } from "./skillIndex";

export type SourceEntry = Pick<
  Source,
  | "id"
  | "name"
  | "url"
  | "type"
  | "branch"
  | "lastIndexedAt"
  | "lastIndexedBy"
  | "description"
  | "description_ja"
  | "includePaths"
  | "excludePaths"
  | "scanner"
  | "repoId"
>;

export interface SharedSourcesManifest {
  schemaVersion: 1;
  sources: SourceEntry[];
  lastUpdated: string;
  updatedBy: string;
}

export const SHARED_MANIFEST_SCHEMA_VERSION = 1;
export const SHARED_AGENT_NINJA_DIR_WINDOWS = "agent-ninja";
export const SHARED_SOURCES_MANIFEST_FILE = "sources.json";
export const SHARED_SOURCES_MANIFEST_TEMP_FILE = "sources.json.tmp";
// 共有ストアではなく各拡張の globalStorage に置く。最後に見た source ID と、そこから消えた ID
export const SHARED_SOURCES_STATE_FILE = "shared-sources-base.json";
export const SHARED_STORE_LOCK_FILE = "index.lock";
// 回収は削除ではなく rename なので、遷移先の prefix も sibling との契約に含む
export const SHARED_STORE_LOCK_RECLAIM_SUFFIX = ".reclaim-";
export const SHARED_STORE_RETRY_DELAY_MS = 100;
export const SHARED_STORE_LOCK_RETRY_COUNT = 5;
export const SHARED_STORE_LOCK_STALE_MS = 60 * 1000;
// 所有プロセスが生きていてもここまで古ければ回収する。PID 再利用で恒久停止しないため
export const SHARED_STORE_LOCK_HARD_STALE_MS = 10 * 60 * 1000;
export const SHARED_STORE_LOCK_HEARTBEAT_MS = 15 * 1000;
// lock も共有ディレクトリ上の untrusted input なので manifest と同じく上限を持たせる
export const SHARED_STORE_LOCK_MAX_BYTES = 4 * 1024;
// 書き込み途中で落ちたプロセスが残す staging ファイルの掃除規則。名前と閾値は sibling との契約に含む
export const SHARED_STORE_STAGING_PATTERN =
  /^index\.lock\.(?:refresh-)?[0-9a-f-]{36}$/;
// hard stale (10 分) より十分長くし、生きている staging ファイルに触れない
export const SHARED_STORE_STAGING_MIN_AGE_MS = 24 * 60 * 60 * 1000;
export const SHARED_STORE_STAGING_MAX_DELETIONS = 20;

// 共有ストアは他拡張・第三者も書き込める untrusted input として扱う
export const SHARED_SOURCES_MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
export const SHARED_SOURCES_MANIFEST_MAX_ENTRIES = 500;
export const SHARED_SOURCE_TEXT_MAX_LENGTH = 512;
export const SHARED_SOURCE_PATH_LIST_MAX_ENTRIES = 64;
export const SHARED_SOURCE_PATH_MAX_LENGTH = 256;
export const SHARED_SOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const SHARED_SOURCE_URL_PATTERN =
  /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
export const SHARED_SOURCE_BRANCH_PATTERN = /^[A-Za-z0-9._\-/]{1,255}$/;
export const SHARED_SOURCE_TYPE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
// 別拡張の scanner 値も残すので、列挙ではなく書式だけを制限する
export const SHARED_SOURCE_SCANNER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function getAgentNinjaSharedDirectoryPath(): string {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA?.trim();
    if (appData) {
      return path.join(appData, SHARED_AGENT_NINJA_DIR_WINDOWS);
    }
  }

  return path.join(os.homedir(), ".agent-ninja");
}

export function getSharedSourcesManifestPath(): string {
  return path.join(
    getAgentNinjaSharedDirectoryPath(),
    SHARED_SOURCES_MANIFEST_FILE,
  );
}

export function createEmptySharedSourcesManifest(
  updatedBy: string,
): SharedSourcesManifest {
  return {
    schemaVersion: SHARED_MANIFEST_SCHEMA_VERSION,
    sources: [],
    lastUpdated: new Date().toISOString(),
    updatedBy,
  };
}
