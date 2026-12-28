// 多言語対応ヘルパー
// vscode.env.language を使用してローカライズ

import * as vscode from "vscode";

// 日本語メッセージ
const jaMessages = {
  noWorkspace: "ワークスペースを開いてください",
  installSuccess: "{0} をインストールしました",
  installFailed: "インストール失敗: {0}",
  installing: "{0} をインストール中...",
  uninstallSuccess: "「{0}」をアンインストールしました",
  uninstallFailed: "アンインストール失敗: {0}",
  selectSkillToUninstall: "アンインストールするスキルを選択",
  selectSkillsToUninstall: "アンインストールするスキルを選択（複数選択可）",
  uninstallNothingSelected: "アンインストールできるスキルが選択されていません",
  searchPlaceholder: "スキル名またはキーワードを入力...",
  searchResultsLimited:
    "上位 {0} / {1} 件を表示中です。絞り込むと探しやすくなります。",
  browseResultsLimited:
    "先頭 {0} 件のみ表示中です。入力して絞り込んでください。",
  installConfirm: '"{0}" をインストールしますか？',
  noInstalledSkills: "インストール済みスキルはありません",
  searchInstalledPlaceholder: "名前・説明・ソースで検索",
  installedScopeWorkspace: "ワークスペース",
  installedScopeUserGlobal: "ユーザー / グローバル",
  installedScopeExtension: "拡張機能",
  installedScopeBuiltIn: "Built-in",
  actionOpenSkillFile: "開く",
  installedSkillsPlaceholder: "インストール済みスキル",
  skillNotFound: "SKILL.md が見つかりません: {0}",
  invalidSkillInfo: "スキル情報が不正です",
  updatingIndex: "スキルインデックスを更新中...",
  updatingSource: "{0} を更新中...",
  indexUpdated: "インデックスを更新しました ({0} → {1} スキル, {2})",
  updateFailed: "更新失敗: {0}",
  staleSourceIndexPrompt:
    "30日以上更新されていない source index が {0} 件あります（{1}）。更新しますか？",
  staleSourceIndexAgeDays: "{0}日",
  staleSourceIndexUpdating: "古い source index を更新中...",
  staleSourceIndexUpdated:
    "古い source index を更新しました ({0}/{1} source)",
  staleSourceIndexPartialFailed:
    "source index の更新結果: 更新 {0}/{2}、失敗 {1}、未試行 {5}。失敗: {3}。理由: {4}",
  sourceIndexSkillsUpdatedProgress: "{0} スキルを更新しました",
  sourceIndexNotIndexed: "未インデックス",
  sourceIndexRateLimitDeferred:
    "レート制限のため {0} 件の source 更新を中断しました。{1} 以降に再開できます",
  sourceIndexRateLimitResumeStarted:
    "中断していた {0} 件の source 更新を再開します",
  sourceIndexRateLimitResumeNothing: "再開待ちの source 更新はありません",
  sourceIndexRateLimitResumeNotReady:
    "まだレート制限の解除時刻前です。{0} 以降に再開してください",
  actionResumeNow: "今すぐ再開",
  actionRetryNow: "今すぐ再試行",
  sourceIndexEmptyScanKept:
    "取得結果が 0 件だったため更新を中止し、既存の {0} スキルを保持しました",
  sourceIndexForeignScannerKept:
    "このソースはこの拡張が実行できない scanner（{0}）を宣言しています。別の基準で上書きしないよう、走査を見送り既存のインデックスを保持しました",
  sourceIndexForeignScannerSkipped:
    "実行できない scanner を宣言している {0} 個のソースは走査を見送りました（{1}）",
  sourceIndexRepositoryIdentityChanged:
    "URL の参照先が別のリポジトリに変わっています（repository ID {0} → {1}）。意図した変更なら、このソースを削除してから追加し直してください",
  sourceIndexRepositoryIdentitySkipped:
    "参照先が別のリポジトリに変わったため更新をスキップしました: {0}",
  sourceIndexRateLimitStopped:
    "{0} でレート制限に達したため、残り {1} 件の source を走査せずに中断しました。既存のスキルはそのまま保持しています",
  sourceIndexUpdated: "{0} を更新しました: {1} → {2} スキル ({3})",
  githubRateLimitReason: "GitHub API のレート制限に達しました",
  githubRateLimitResetAt: "再試行可能時刻: {0}",
  githubSsoRequiredReason: "GitHub organization の SSO 認可が必要です",
  githubClassicPatForbiddenReason:
    "GitHub organization のポリシーで classic PAT が拒否されました",
  githubAuthRequiredReason: "GitHub の認証またはリポジトリ権限が必要です",
  actionShowDetails: "詳細を表示",
  actionConfigureGitHubAuth: "GitHub 認証を設定",
  actionOpenGitHubSso: "SSO を認可",
  actionClearStoredGitHubToken:
    "保存・設定済み GitHub トークンをクリア",
  actionUpdateNow: "今すぐ更新",
  actionLater: "後で",
  actionOpenSourceUrl: "URL を開く",
  actionSkipSource: "今後スキップ",
  missingSkillsNotIndexed:
    "{0} 個のスキルがインデックスに見つかりません: {1}。",
  missingSkillsMoved:
    "配布元で名前や場所が変わりました: {0}。インデックスを更新しても解決しません。",
  missingSkillsRemoved:
    "配布元で削除されました: {0}。インデックスを更新しても解決しません。",
  missingSkillsSourceUnregistered:
    "配布元が登録されていません: {0}。インデックスを更新しても解決しません。",
  actionShowUpstreamChange: "配布元の変更を表示",
  updatePathReusedConfirm:
    "{0} 件のスキルは、配布元の同じ場所に別のスキルが入っている可能性があります。新しい内容に置き換えますか？",
  updatePathReusedReplace: "新しい内容に置き換える",
  updatePathReusedMoved: "以前のスキルは {0} へ移動しました",
  updatePathReusedName: "同じ場所のスキル名が {0} に変わりました",
  updatePathReusedKept: "現在の内容を保持しました（{0}）",
  indexNothingUpdated:
    "更新できたソースがありません。出力チャネル「Agent Skills Ninja: Source Index」を確認してください",
  actionStopChecking: "今後確認しない",
  sourceIndexSourceUnavailable:
    "「{0}」を更新できません: {1}。同じ原因では再通知せず、自動更新は 7 日に 1 回だけ再試行します。",
  sourceIndexSourceSkipped:
    "「{0}」を自動更新の対象から外しました。ソースを手動で更新して成功すると再開します。",
  sourceIndexFailureEmptyScan:
    "取得結果が 0 件でした（リポジトリの構造変更の可能性）",
  sourceIndexFailureNotFound: "{0} が見つからないか、アクセス権がありません",
  githubSsoLimitNotice:
    "{0} を更新できませんでした。リポジトリが削除されたとは判定していません。{1} の SSO が未許可のため認証なしで取得し、上限（60回/時）に達しました。",
  githubSsoAnonymousReason:
    "{0} の SSO が未許可のため認証なしで取得し、上限（60回/時）に達しました",
  githubRetriesAfter: "{0} 以降に再試行します。",
  githubUpdateManually: "手動で更新してください。",
  actionCopyCommand: "コマンドをコピー",
  githubSsoSessionSteps:
    "ブラウザーで SSO にサインインし、ターミナルで {0} を実行してから「今すぐ再試行」を押してください。",
  githubSsoSessionStepsRedo:
    "ブラウザーで SSO にサインインし、ターミナルで {0} を実行してから、操作をやり直してください。",
  sourceIndexFailureIdentityChanged:
    "URL の参照先が別のリポジトリに変わっています",
  chatFollowupSearchSkills: "スキルを検索",
  chatFollowupListInstalled: "インストール済み一覧",
  chatFollowupRecommend: "おすすめ",
  chatError: "❌ エラー: {0}",
  chatSearchMissingQuery:
    "🔍 **検索キーワードを入力してください**\n\n例: `/search MCP server` または `/search github tools`",
  chatSearchNoResults:
    '🔍 "{0}" に一致するスキルが見つかりませんでした\n\n別のキーワードで検索してください。',
  chatSearchResults: '## 🔍 "{1}" の検索結果: {0} 件\n\n',
  chatNoDescription: "説明はありません",
  chatInstallMissingSkillName:
    "📦 **インストールするスキル名を入力してください**\n\n例: `/install github-mcp`",
  chatInstallSkillNotFound:
    '❓ スキル "{0}" が見つかりませんでした。\n\n`/search {0}` で利用可能なスキルを検索してください。',
  chatInstallNoExactMatch:
    '"{0}" と完全に一致するスキルはありません。何もインストールしていません。名前が近いもの:\n\n',
  chatInstallAmbiguous:
    '"{0}" という名前のスキルが複数あります。何もインストールしていません。インストールするものを選んでください:\n\n',
  chatNoWorkspaceFolderOpen:
    "❌ ワークスペースフォルダーが開かれていません。先にフォルダーを開いてください。",
  chatNoManagedSkillRoot:
    "❌ このワークスペースで利用できる managed skill root がありません。",
  chatInstallingSkill: "## 📦 {0} をインストール中\n\n",
  chatInstallSuccess: "✅ **{0}** をインストールしました。\n\n",
  chatInstallCheckFolder: "📂 スキル設定は {0} を確認してください。",
  chatNoInstalledSkillsUsage:
    "📋 **インストール済みスキルはまだありません**\n\n`/search` でスキルを探すか、`/recommend` でおすすめを確認してください。",
  chatInstalledSkillsHeader: "## 📋 インストール済みスキル ({0})\n\n",
  chatRecommendedSkillsHeader: "## 💡 おすすめスキル\n\n",
  chatNoWorkspacePopular:
    "ワークスペースが開かれていません。人気スキルを表示します。\n\n",
  chatReasonTypeScript: "TypeScript ファイルを検出しました",
  chatReasonNode: "Node.js プロジェクトを検出しました",
  chatReasonPython: "Python ファイルを検出しました",
  chatReasonGithub: "GitHub workflow を検出しました",
  chatReasonDocker: "Docker 設定を検出しました",
  chatNoSpecificRecommendations:
    "このプロジェクトに固有のおすすめは見つかりませんでした。\n\n",
  chatPopularSkillsHeader: "### ⭐ 人気スキル\n\n",
  chatIntroBody:
    "GitHub Copilot 用の Agent Skills を探したり管理したりできます。\n\n## コマンド\n\n- `/search <query>` - スキルを検索\n- `/install <name>` - スキルをインストール\n- `/list` - インストール済みスキルを一覧\n- `/recommend` - おすすめスキルを表示\n\n必要なことをそのまま書いても、関連するスキルを探します。\n",
  updating: "{0} を更新中...",
  updateSourceSelectRequired:
    "リモートスキル ビューから更新するソースを選択してください。",
  sourceIdNotFound: "ソース ID が見つかりません。",
  copiedToClipboard: "コピーしました",
  copiedToClipboardWithValue: "コピーしました: {0}",
  copyUrlUnavailable:
    "この項目にはコピーできる URL がありません。インデックスを更新して再試行してください。",
  commandNeedsSkillSelection:
    "Agent Skills Ninja のビューでスキルを選んでから実行してください。",
  copyPathUnavailable: "この項目にはコピーできるローカルパスがありません。",
  openInTerminalUnavailable:
    "この項目にはターミナルで開けるフォルダーがありません。",
  enterRepoUrl:
    "GitHub リポジトリ URL、またはリポジトリ内のフォルダ/ファイル URL を入力してください",
  repoUrlPlaceholder: "https://github.com/owner/repo",
  invalidRepoUrl:
    "有効な GitHub リポジトリ URL、または GitHub 上のフォルダ/ファイル URL を入力してください",
  scanningRepo: "リポジトリをスキャン中...",
  sourceAdded: "ソースを追加しました ({0} スキル発見)",
  addSourceFailed: "ソース追加失敗: {0}",
  noSkillsInRepo: "このリポジトリにはスキルが見つかりませんでした",
  selectSourceToRemove: "削除するソースを選択",
  confirmRemoveSource:
    '"{0}" を削除しますか？このソースのすべてのスキルがインデックスから削除されます。インストール済みファイルは削除されません。',
  actionRemove: "削除",
  sourceRemoved: "ソースを削除しました ({0} スキル)",
  removeSourceFailed: "ソース削除失敗: {0}",
  webSearchPrompt: "GitHub でスキルを検索",
  webSearchPlaceholder: "keyword... or username keyword...",
  searchingGitHub: "GitHub を検索中...",
  noSearchResults: '"{0}" に一致するスキルが見つかりませんでした',
  searchResultsCount: "{0} 件のスキルが見つかりました",
  searchFailed: "検索失敗: {0}",
  actionInstall: "インストール",
  actionCancel: "キャンセル",
  actionDontAskAgain: "今後表示しない",
  actionAddSourceRepo: "このリポジトリをソースに追加",
  actionOpenGitHub: "GitHub で開く",
  authRequired:
    "GitHub認証が必要です。未認証の API 制限に達したか、対象リポジトリや検索に認証が必要な可能性があります。GitHub トークンまたは gh CLI 認証を設定してください。",
  skillDownloadNotFoundNoAuth:
    'スキル "{0}" が見つかりません。プライベート リポジトリの場合は GitHub 認証が必要です。認証を設定するか、インデックスを更新してください。',
  skillDownloadNotFoundWithAuth:
    'スキル "{0}" が見つかりません。インデックスのパスが古いか、GitHub 認証に対象リポジトリの Contents: read 権限がない可能性があります。',
  actionUpdateIndex: "インデックス更新",
  actionRetry: "再試行",
  searchGitHubFor: "GitHub で「{0}」を検索",
  sourceUpdatePartialFailure: "{0} 件のソースを更新できませんでした: {1}",
  actionReportBug: "バグ報告",
  actionRetryInstall: "再インストール",
  actionRemoveSkill: "アンインストール",
  installIncomplete:
    'スキル "{0}" のインストールが完了していません。SKILL.md の内容を取得できなかったため、仮の内容だけが保存されています。',
  installPartial:
    'スキル "{0}" の一部のファイルを取得できませんでした。SKILL.md は正常にインストールされています。',
  installPartialRateLimitAdvice:
    "リセット後に再インストールすると、残りのファイルを取得できます。",
  installTargetConflictPrompt:
    'インストール先フォルダ "{0}" は別のソース ({1}) のスキルが使用中です。上書きすると既存フォルダとローカルの変更は削除され、ソース {2} の内容で入れ直します。続行しますか？',
  installTargetUnknownOwner: "不明",
  retryFailedInstallsAction: "失敗した {0} 件を再試行",
  retryingFailedInstallsTitle: "失敗したスキルを再試行中...",
  retryingFailedInstalls: "{0} を再試行中...",
  retryFailedInstallsSummary: "再試行: {0}/{1} 件をインストールしました",
  repairIncompleteNoTargets: "修復が必要なスキルはありません",
  repairIncompleteSummary: "修復: {0}/{1} 件のスキルを入れ直しました",
  repairIncompleteTitle: "不完全なスキルを修復中...",
  installTargetConflictOverwrite: "上書きする",
  installTargetConflictBlocked:
    'インストール先フォルダ "{0}" は別のソース ({1}) が所有しているため、ソース {2} のインストールを中止しました。',
  incompleteSkillsDetected:
    "内容が不完全なスキルが {0} 件あります: {1}。再インストールしてください。",
  installSkippedUnsafeEntries:
    'スキル "{0}" の配布元に安全でないファイル名が {1} 件含まれていたため、それらを除外してインストールしました: {2}',
  rootLevelSkillArtifactsDetected:
    "スキルルート直下に SKILL.md / .skill-meta.json が直接置かれています ({0})。旧バージョンの不具合による残骸の可能性があります。内容を確認して手動で整理してください（自動削除は行いません）。",
  bulkUninstallSummary: "{0} 個のスキルをアンインストールしました",
  bulkUninstallSummaryWithFailures:
    "{0} 個のスキルをアンインストールしました。{1} 個はアンインストールできませんでした。",
  uninstallEdited:
    "「{0}」は編集されています。入れ直しても編集内容は戻りません。ごみ箱へ移動しますか？",
  uninstallUnavailable:
    "「{0}」は配布元にないため、入れ直せません。ごみ箱へ移動しますか？",
  uninstallUnverified:
    "「{0}」を入れ直せるか確認できませんでした。ごみ箱へ移動しますか？",
  uninstallMoveConfirm: "「{0}」をごみ箱へ移動しますか？",
  uninstallManyConfirm: "{0} 件をごみ箱へ移動しますか？",
  uninstallDeleteForever: "「{0}」を完全に削除しますか？",
  uninstallDeleteManyForever: "{0} 件を完全に削除しますか？",
  uninstallNoTrash: "この環境ではごみ箱を使えないため、元に戻せません。",
  uninstallNested: "一緒にアンインストールされる内側のスキル: {0}",
  uninstallChanged: "確認中に内容が変わったため残しました",
  skillWriteBusy:
    "このスキルは別の操作で書き換え中です。終わってからもう一度実行してください。",
  skillRecoveryPending:
    "中断したスキル更新が残っています（{0}）。バックアップ: {1}。その拡張の「中断したスキル更新の復旧を確認」で解決してから実行してください。",
  restoreOccupied:
    "「{0}」の場所には別のコピーがあるため、再インストールしませんでした。",
  uninstallReasonEdited:
    "「{0}」は編集されています。入れ直しても編集内容は戻りません。",
  uninstallReasonUnavailable: "「{0}」は配布元にないため、入れ直せません。",
  uninstallReasonUnverified: "「{0}」を入れ直せるか確認できませんでした。",
  actionDeleteOnlyReinstallable: "入れ直せるものだけ削除",
  uninstallLostList: "入れ直せないか、元に戻らない可能性があるもの: {0}",
  uninstallLostMore: " ほか {0} 件",
  uninstallChecking: "入れ直せるか確認中...",
  actionMoveToTrash: "ごみ箱へ移動",
  actionMoveAll: "すべて移動",
  actionMoveOnlyReinstallable: "入れ直せるものだけ移動",
  actionDeleteForever: "完全に削除",
  openSettings: "設定を開く",
  resetSettingsTitle: "設定の初期化",
  resetSettingsPrompt: "初期化する項目を選択してください",
  resetCache: "キャッシュをクリア",
  resetAllSettings: "すべての設定をリセット",
  resetAllIncludingToken: "すべての設定をリセット（トークン含む）",
  resetComplete: "初期化が完了しました。VS Codeを再起動してください。",
  githubTokenCleared: "保存・設定済みの GitHub トークンを削除しました。",
  githubTokenNotStored:
    "保存・設定済みの GitHub トークンはありません。",
  githubTokenLegacyPlaintextFound:
    "GitHub トークンを SecretStorage へ移行しました。settings.json に平文のコピーが残っています。",
  githubTokenLegacyPlaintextOnly:
    "settings.json に平文の GitHub トークンがあります。SecretStorage へは移行していないので、削除する前に値を控えてください。",
  githubTokenRemoveLegacyPlaintext: "平文のコピーを削除",
  githubTokenLegacyPlaintextRemoved:
    "settings.json から GitHub トークンの平文コピーを削除しました。",
  githubTokenLegacyPlaintextRemoveFailed:
    "settings.json の平文コピーを削除できませんでした。skillNinja.githubToken を手動で削除してください。",
  githubTokenClearFailed:
    "GitHub トークンを削除できませんでした。VS Code を再読み込みして再試行してください。",
  authWithGhCli: "gh CLIで認証",
  ghCliTimedOut:
    "gh CLI の起動が時間内に終わらなかったため、GitHub トークンを取得できませんでした。認証なしでは API の上限(1 時間 60 回)にすぐ達します。PC の負荷を確認するか、トークンを拡張機能に保存してください。",
  ghCliTimeoutRateLimitHint:
    "原因: gh CLI の起動が遅く GitHub トークンを取得できなかったため、認証なし（1 時間 60 回）で実行されています。トークンを拡張機能に保存すると解消します。",
  ghAccountInvalid:
    "gh CLI のアクティブアカウント「{0}」の資格情報が使えません。他のアカウントにログイン済みでも、拡張機能はアクティブなアカウントだけを使います。",
  ghAccountRateLimited:
    "gh CLI のアクティブアカウント「{0}」が GitHub API の制限に達しています。トークン自体は有効なので、削除しないでください。",
  ghSwitchAccountAction: "「{0}」に切り替えて再試行",
  ghSwitchAccountConfirm:
    "gh CLI のアクティブアカウントを「{0}」へ切り替えます。この変更は VS Code 内だけでなく、保存済みの github.com 資格情報を使う gh コマンド全体に適用されます。続行しますか？",
  ghSwitchAccountConfirmAction: "切り替える",
  ghSwitchAccountSucceeded:
    "gh CLI のアクティブアカウントを「{0}」へ切り替えました。",
  ghSwitchAccountFailed:
    "gh CLI のアカウント切替に失敗しました。ターミナルで gh auth switch を実行してください。",
  installedFolder: "インストール済み",
  rateLimitExceeded:
    "GitHub API の制限に達しました。GitHub トークンで認証してください。",
  repoNotFound: "リポジトリが見つかりません: {0}",
  githubApiError: "GitHub API エラー: {0}",
  actionPreview: "プレビュー",
  actionNewSearch: "新しい検索",
  actionBack: "戻る",
  previewTitle: "スキル プレビュー",
  loading: "読み込み中...",
  addSourceButtonLabel: "ソース追加",
  githubButtonLabel: "GitHub",
  sourceLabel: "ソース",
  categoriesLabel: "カテゴリ",
  noneLabel: "なし",
  starsLabel: "スター",
  organizationLabel: "組織",
  standaloneWarningTitle: "⚠️ 警告:",
  standaloneWarningBody: "このスキルは他のスキルと組み合わせて動作します。",
  requiresLabel: "必要スキル:",
  bundleLabel: "バンドル:",
  invocationLabel: "呼び出し",
  usageLabel: "使い方",
  viewOptionsSelected: "選択中",
  installMultipleTitle: "複数のスキルをインストール",
  installMultiplePlaceholder:
    "インストールするスキルを選択（複数選択可、インストール済みは選べません）",
  installMultipleNoCandidates:
    "インストールできるスキルがありません。絞り込みを「すべて」に戻すか、インデックスを更新してください。",
  installedBadge: "インストール済み",
  installSelectedTitle: "選択したスキル",
  installSelectedNone:
    "インストールできるスキル行が選択されていません。リモートスキル ビューでスキルを選択してください。",
  bulkInstallNothing:
    "インストールできるスキルがありません（インストール済み {0} 個、インストール先が重複する {1} 個）",
  bulkInstallConfirm: "{1} のスキル {0} 個をインストールしますか？",
  bulkInstallConfirmDetail: "インストール済みの {0} 個は対象から除きます。",
  bulkInstallConfirmConflictDetail:
    "インストール先のフォルダが、インストール済みの別のスキルや、この一括内の別のスキルと重なる {0} 個は対象から除きます（フォルダ名は小文字化し空白や記号をハイフンにした名前で決まり、名前が違っても上書きし合うため）。",
  installMultipleNoneSelected: "インストールするスキルが選択されていません。",
  bulkInstallBusy:
    "別の一括処理が実行中、または確認中です。終わってからもう一度実行してください。",
  bulkNetworkStopped:
    "（通信できないため止めました。残り {0} 件は変更していません）",
  bulkBusySkipped:
    "（別の操作が書き換え中のスキルは変更していません。少し待ってからもう一度実行してください）",
  bulkSiblingRecovery:
    "（別の拡張に中断した更新が残っているスキルは変更していません。その拡張の「中断したスキル更新の復旧を確認」で解決してください）",
  bulkUnsavedSkipped:
    "（確認の後に変更されたか、未保存の編集があるスキルは変更していません）",
  reinstallPlaceFailed:
    "古いコピーはごみ箱へ移しましたが、新しい版を配置できませんでした。「中断したスキル更新の復旧を確認」で配置できます。取得済みの版: {0}",
  bulkInstallLargeWarning:
    "件数が多いため、時間がかかり GitHub のレート制限に達する可能性があります。途中で中断することもできます。",
  bulkInstallingTitle: "{0} をインストール中...",
  bulkInstallAllOk: "{0}: {1} 個のスキルをインストールしました{2}",
  bulkInstallSomeFailed: "{0}: {1}/{2} 個インストール完了（{3} 個失敗）{4}",
  bulkInstallSkippedInstalled: "（インストール済み {0} 個は除外）",
  bulkInstallNameConflict: "（インストール先が重複する {0} 個は除外）",
  bundleInstallRecommended: "（バンドル全体のインストール推奨）",
  previewFailed: "プレビューに失敗しました: {0}",
  sourceNotFoundInPreview:
    "ソースが見つかりません: {0}。手動でソースを追加してください。",
  sourceResolutionFailedInPreview:
    "ソースIDを特定できませんでした: {0}。ソース追加後の解決に失敗しました。",
  skillNotFoundAfterAddSource:
    'ソース追加後にスキル "{0}" が見つかりませんでした。手動でインストールしてください。',
  githubUrlNotDetermined: "{0} の GitHub URL を特定できませんでした",
  addToFavorites: "お気に入りに追加",
  removeFromFavorites: "お気に入りから削除",
  favorites: "お気に入り",
  noFavorites: "お気に入りはありません",
  openOnGitHub: "GitHub で開く",
  popularSkill: "⭐ 人気スキル",
  orgManagedSkill: "☑ 組織管理",
  starsCount: "{0} スター",
  addSourceFromSearch: "このリポジトリをソースに追加",
  selectCategory: "カテゴリを選択",
  allCategories: "すべてのカテゴリ",
  recentlyInstalled: "最近インストールしたスキル",
  noRecentSkills: "最近インストールしたスキルはありません",
  skillsInCategory: "{0} のスキル ({1}件)",
  localSkillRegistered: "{0} を instruction file に登録しました",
  localSkillUnregistered: "{0} を instruction file から削除しました",
  localSkillAlreadyRegistered: "{0} は既に登録されています",
  embeddedSkillNotRegistrable:
    "{0} は別のスキルのフォルダ内にあるため、単独では登録できません（親スキル経由で読まれます）。",
  localSkillActionUnavailable:
    "この項目はローカルスキルではないため、instruction file への登録状態を変更できません。",
  localSkillRegistrationFailed:
    "{0} の登録状態を更新できませんでした。読み取り専用のスキルか、書き込みに失敗した可能性があります。",
  skillStateUnavailable:
    "この項目にはスキル情報がないため、状態を説明できません。",
  slashCommandModelOnly:
    "{0} はモデル専用 (user-invocable: false) のため、/ コマンドでは呼び出せません。",
  invocationReadOnly:
    "読み取り専用のスキルは、呼び出しモードを変更できません。",
  invocationNoFrontmatter:
    "{0} の SKILL.md に frontmatter がないため、呼び出しモードを変更できません。",
  invocationUpdated: "{0} を「{1}」に変更しました",
  invocationUpdateFailed: "{0} の呼び出しモードを更新できませんでした。",
  invocationPickPlaceholder: "{0} の呼び出しモードを選択",
  invocationAutoDetail: "モデルの自動利用と /name の明示呼び出しの両方（既定）",
  invocationExplicitDetail:
    "モデルは自動で使わず、/name で明示的に呼び出す (disable-model-invocation: true)",
  invocationModelDetail:
    "/ メニューには出さず、モデルだけが使う (user-invocable: false)",
  invocationFilterAll: "すべて表示",
  viewOptionsTitle: "絞り込みと並べ替え",
  viewOptionsPlaceholder: "選ぶとすぐ反映されます（Esc で閉じる）",
  viewOptionsFilterHeading: "呼び出しモードで絞り込み",
  viewOptionsSortHeading: "並べ替え",
  sortDefaultLocal: "既定（パス順）",
  sortDefaultBrowse: "既定（インデックス順）",
  sortName: "名前順",
  sortStars: "スター数の多い順",
  sortInvocation: "呼び出しモード順",
  sortInvocationDetail: "手動専用 → モデル専用 → 自動",
  viewOptionsFilterPart: "絞り込み: {0}",
  viewOptionsSortPart: "並べ替え: {0}",
  viewOptionsActiveMessage: "{0}（タイトルのアイコンで変更）",
  createSkillPrompt: "スキル名を入力してください",
  createSkillPlaceholder: "my-awesome-skill",
  skillCreated: "{0} を作成しました",
  noLocalSkills: "ローカルスキルが見つかりません",
  instructionFileUpdatedOnSettingChange:
    "設定変更により AGENTS.md を更新しました",
  outputTargetsPickPlaceholder:
    "スキル一覧を出力する先を選んでください（チェックを外すと管理ブロックと生成カタログを削除）",
  outputTargetsNone: "管理できる出力先が見つかりません",
  outputTargetsFormatPlaceholder:
    "形式を変える出力先を選んでください（Esc で終了）",
  outputTargetsFormatFor: "{0} の出力形式",
  outputTargetsUseDefault: "全体の既定に従う ({0})",
  outputTargetsAutoLoaded: "VS Code が常時読み込むファイル",
  outputTargetsShared: "{0} 件の出力先がこのファイルを共有",
  outputTargetsDisabledWarning:
    "{0} 件の出力先を無効にします。管理ブロックと生成済みカタログを削除しますか？自分で書いた本文は残ります。",
  outputTargetsDisableConfirm: "削除して続行",
  outputTargetsApplied: "出力ターゲットを更新しました（有効 {0} 件）",
  sourceRepositoryRenamed:
    "リポジトリ名が変わっていたので追従しました: {0} → {1}",
  outputTargetsUndecided:
    "新しい出力先を見つけました: {0}。出力ターゲットを個別に設定しているため、この出力先にはまだスキル一覧を書いていません。",
  outputTargetsConfigureAction: "出力ターゲットを設定",
  outputWriteWarning: "一部のスキル出力を再生成できませんでした: {0}。",
  outputCauseLockBusy: "共有ロックを取得できません",
  outputCauseLockLost: "生成中に共有ロックを喪失",
  outputCauseFileAccess: "読み書きまたは生成エラー",
  actionRegenerateOutput: "スキル出力を再生成",
  actionReinstall: "再インストール",
  actionKeepCurrent: "今のコピーを残す",
  reinstallAllKept:
    "編集のある {0} 個を残しました。再インストールするものはありません。",
  reinstallConfirmReplace:
    "{0} を配布元から再インストールしますか？ローカル編集が上書きされる可能性があります。",
  reinstallConfirmEdited:
    "{0} にはローカルの編集があります。再インストールすると編集内容は失われます。続けますか？",
  reinstallEditedConfirm:
    "{0} 個のスキルにローカル編集がある（または確認できない）ようです。再インストールで上書きしますか？",
  reinstallOverwriteEdited: "上書きして再インストール",
  reinstallSkipEdited: "該当スキルを除いて再インストール",
  reinstallCheckingEdits: "ローカルの編集を確認中 ({0}/{1})",
  reinstallPreparing: "配布元の一覧を確認中...",
  updateEditedConfirm:
    "{0} 個のスキルはローカルで編集されています。配布元の新しい版で上書きしますか？",
  updateOverwriteEdited: "編集したものも上書き",
  updateKeepEdited: "編集したものは残す",
  reinstallCheckAborted:
    "ローカルの編集を確認できないため中止しました（{0}）。何も変更していません。",
  githubUnreachableReason: "GitHub に接続できません",
  githubServerErrorReason: "GitHub のサーバーエラー",
  reinstallUnverifiedItem: "{0}（未確認）",
  chatInstallKeptEdited:
    "⚠️ \"{0}\" はインストール済みで、ローカルの編集がある（または確認できない）ため、何もインストールしていません。インストール済みビューの「再インストール」を使ってください。\n\n",
  reinstallLocalConflict:
    "スキルの内容が変わったか未保存の編集があるため、再インストールを中止しました。変更を確認してからやり直してください。",
  reinstallRecoveryRequired:
    "スキル更新の状態を確認する必要があります。再試行の前に復旧の詳細を確認してください。",
  reinstallFailed:
    "再インストールできませんでした（{0}）。以前のバージョンは置き換えていません。",
  updateReinstallFailedAction: "失敗分を再インストール",
  updateConfirmFailedReinstall:
    "失敗した {0} 件を配布元から再インストールしますか？ローカル編集が上書きされる可能性があります。",
  updateRetryTargetChanged:
    "インストール済みスキル、配布元、またはルートが変わったため再インストールを保留",
  updateRetryMoreTargets: "…ほか {0} 件",
  updateCompletedNames: "更新したスキル: {0}",
  updateCompletedMore: "ほか {0} 件",
  updateItemUpdated: "更新",
  updateItemSynchronized: "初回同期",
  updateItemFailed: "更新失敗（{0}）",
  updateCheckFailedReason: "確認失敗（{0}）",
  updateNestedIndependent:
    "別管理または配布元にない子スキルを検出。子スキルの配置・管理情報を確認してください",
  updateNestedUnverified:
    "同梱子スキルの比較情報を確認できません。配布元と記録済み revision を確認してください",
  updateNestedModified:
    "同梱子スキルにローカル変更があります。内容を保護するため更新を中止しました",
  updateUpgradeConfirm:
    "配布元が変更されたスキル {0} 件を更新しますか？ローカル編集が上書きされる可能性があります。比較情報のない {1} 件は保留します。",
  updateUpgradeLegacyHeld:
    "比較情報なし。手動の「全管理ルートの変更されたスキルを更新」から初回同期を選択できます",
  updateUpgradeStartFailed:
    "スキルの更新確認を開始できませんでした。手動で「全管理ルートの変更されたスキルを更新」を実行してください。",
  updateUpgradeMetadataSkipped:
    "スキルのメタデータ再抽出を保留しています。原因を解消し、必要ならバックアップを復元した後、「全管理ルートの変更されたスキルを更新」を実行すると再試行します。",
  updateUpgradeMetadataFailed:
    "一部のスキルのメタデータを再抽出できませんでした。既存のメタデータは保持されています。原因を解消して「全管理ルートの変更されたスキルを更新」を実行すると再試行します。詳細は拡張機能ホストのログを確認してください。",
  updateUpgradeMetadataRetried:
    "保留していたメタデータ再抽出が完了しました（更新 {0} 件）。",
  updateUpgradeMetadataWorkspaceChanged:
    "メタデータ再抽出を保留したワークスペースが現在の先頭と異なります。元のワークスペースを先頭に戻してから「全管理ルートの変更されたスキルを更新」を実行してください。",
  updateLocalConflict:
    "スキルの内容が変わったか未保存の編集があるため保留。変更を確認してからやり直してください",
  updateRecoveryRequired: "復旧の確認が必要なため保留しました",
  skillRootAutoDetected: "自動検出",
  autoDetectedRootNotManaged:
    "自動検出したフォルダは、生成されるスキル一覧への出力と登録の対象外です。管理するには skillNinja.additionalSkillRoots にフォルダを追加してください",
  recoveryStartup:
    "中断した可能性のあるスキル更新が {0} 件あります。内容を確認するまで対象の再更新は保留します。",
  recoveryStoreUnavailable:
    "スキルの復旧記録を確認できません。インストールや更新を行う前に復旧記録を確認してください。",
  recoveryStoreInsideRoot:
    "復旧記録の保存先がスキルの走査ルート内にあるため、更新を中止しました。スキルの場所の設定を確認してください。",
  recoveryReviewAction: "復旧を確認",
  recoveryOpenRecordsAction: "復旧記録を開く",
  recoveryPickerPlaceholder: "確認するスキル更新の復旧記録を選択",
  recoveryNone: "確認が必要な復旧記録はありません。",
  recoveryInUse:
    "この更新のプロセスが動作中の可能性があります。該当の VS Code ウィンドウで処理を終えるか閉じてから確認してください。",
  recoveryMissingTarget:
    "対象に SKILL.md がありません。詳細のバックアップを確認してください。記録だけを解除しても、バックアップは変更しません。",
  recoveryMissingRestorable:
    "対象のスキルがありません。中断前の内容がバックアップに残っています。元の場所へ戻しますか？記録だけを解除しても、バックアップは残ります。",
  recoveryRestoreAction: "バックアップから元に戻す",
  recoveryForgetAction: "記録だけを解除",
  recoveryRestored: "バックアップから元の場所へ戻しました。",
  recoveryAutoRestored:
    "中断していた入れ替えのスキルを元の場所に戻しました: {0}",
  recoveryConfirm:
    "表示したスキル本体とバックアップを手動で確認・復旧しましたか？記録だけを解除します。スキルやバックアップは変更しません。",
  recoveryResolveAction: "復旧済みとして記録を解除",
  recoveryResolved:
    "復旧記録を解除しました。スキルとバックアップは変更していません。",
  recoveryResolveFailed:
    "復旧記録を解除できませんでした。状態が変わっていないか確認してください。",
  recoveryTargetLabel: "対象",
  recoveryBackupLabel: "バックアップ候補（存在しない場合もあります）",
  recoveryTransactionLabel: "一時フォルダー",
  recoveryRecordsLabel: "復旧記録の保存先",
} as const;

type MessageKey = keyof typeof jaMessages;
type MessageDictionary = Readonly<Record<MessageKey, string>>;

// 英語メッセージ（デフォルト）
const enMessages: MessageDictionary = {
  noWorkspace: "Please open a workspace",
  installSuccess: "{0} installed successfully",
  installFailed: "Installation failed: {0}",
  installing: "Installing {0}...",
  uninstallSuccess: "Uninstalled \"{0}\"",
  uninstallFailed: "Uninstall failed: {0}",
  selectSkillToUninstall: "Select skill to uninstall",
  selectSkillsToUninstall: "Select skills to uninstall (multiple selection)",
  uninstallNothingSelected: "No selected skill can be uninstalled",
  searchPlaceholder: "Enter skill name or keyword...",
  searchResultsLimited:
    "Showing top {0} of {1} matches. Refine your query to narrow the list.",
  browseResultsLimited:
    "Showing the first {0} skills only. Type to narrow the list.",
  installConfirm: 'Install "{0}"?',
  noInstalledSkills: "No skills installed",
  searchInstalledPlaceholder: "Search by name, description, or source",
  installedScopeWorkspace: "Workspace",
  installedScopeUserGlobal: "User / Global",
  installedScopeExtension: "Extension",
  installedScopeBuiltIn: "Built-in",
  actionOpenSkillFile: "Open",
  installedSkillsPlaceholder: "Installed Skills",
  skillNotFound: "SKILL.md not found: {0}",
  invalidSkillInfo: "Invalid skill information",
  updatingIndex: "Updating skill index...",
  updatingSource: "Updating {0}...",
  indexUpdated: "Index updated ({0} → {1} skills, {2})",
  updateFailed: "Update failed: {0}",
  staleSourceIndexPrompt:
    "{0} source index(es) have not been updated for more than 30 days ({1}). Update now?",
  staleSourceIndexAgeDays: "{0}d",
  staleSourceIndexUpdating: "Updating stale source indexes...",
  staleSourceIndexUpdated:
    "Updated stale source indexes ({0}/{1} source(s))",
  staleSourceIndexPartialFailed:
    "Source index update result: {0}/{2} updated, {1} failed, {5} not attempted. Failed: {3}. Reason: {4}",
  sourceIndexSkillsUpdatedProgress: "Updated {0} skill(s)",
  sourceIndexNotIndexed: "not indexed",
  sourceIndexRateLimitDeferred:
    "Rate limit stopped {0} source update(s). They can resume after {1}",
  sourceIndexRateLimitResumeStarted: "Resuming {0} deferred source update(s)",
  sourceIndexRateLimitResumeNothing: "No deferred source updates to resume",
  sourceIndexRateLimitResumeNotReady:
    "The rate limit has not reset yet. Resume after {0}",
  actionResumeNow: "Resume now",
  actionRetryNow: "Retry now",
  sourceIndexEmptyScanKept:
    "The scan returned 0 skills, so the update was cancelled and the existing {0} skill(s) were kept",
  sourceIndexForeignScannerKept:
    "This source declares a scanner this extension cannot run ({0}). The scan was skipped and the existing index was kept so it is not overwritten under different semantics",
  sourceIndexForeignScannerSkipped:
    "Skipped {0} source(s) that declare a scanner this extension cannot run ({1})",
  sourceIndexRepositoryIdentityChanged:
    "This URL now resolves to a different repository (repository ID {0} -> {1}). If the change is intentional, remove this source and add it again",
  sourceIndexRepositoryIdentitySkipped:
    "Skipped updating source(s) whose URL now resolves to a different repository: {0}",
  sourceIndexRateLimitStopped:
    "Hit the rate limit on {0} and stopped before scanning {1} more source(s). Existing skills are kept",
  sourceIndexUpdated: "Updated {0}: {1} → {2} skill(s) ({3})",
  githubRateLimitReason: "GitHub API rate limit exceeded",
  githubRateLimitResetAt: "retry after {0}",
  githubSsoRequiredReason: "GitHub organization SSO authorization is required",
  githubClassicPatForbiddenReason:
    "GitHub organization policy rejected the classic PAT",
  githubAuthRequiredReason:
    "GitHub authentication or repository permission is required",
  actionShowDetails: "Show details",
  actionConfigureGitHubAuth: "Configure GitHub Authentication",
  actionOpenGitHubSso: "Authorize SSO",
  actionClearStoredGitHubToken:
    "Clear Stored and Configured GitHub Token",
  actionUpdateNow: "Update Now",
  actionLater: "Later",
  actionOpenSourceUrl: "Open URL",
  actionSkipSource: "Skip from Now On",
  missingSkillsNotIndexed: "{0} skill(s) not found in the index: {1}.",
  missingSkillsMoved:
    "Renamed or moved upstream: {0}. Updating the index will not resolve this.",
  missingSkillsRemoved:
    "Removed upstream: {0}. Updating the index will not resolve this.",
  missingSkillsSourceUnregistered:
    "Source not registered: {0}. Updating the index will not resolve this.",
  actionShowUpstreamChange: "Show Upstream Change",
  updatePathReusedConfirm:
    "{0} skill(s) may now hold a different skill at the same upstream path. Replace them with the new content?",
  updatePathReusedReplace: "Replace with New Content",
  updatePathReusedMoved: "the previous skill moved to {0}",
  updatePathReusedName: "the path now holds a skill named {0}",
  updatePathReusedKept: "kept the current copy ({0})",
  indexNothingUpdated:
    "no source could be updated; the stored index was kept",
  actionStopChecking: "Do Not Check Again",
  sourceIndexSourceUnavailable:
    'Cannot update "{0}": {1}. This is not shown again for the same cause, and automatic updates retry only once every 7 days.',
  sourceIndexSourceSkipped:
    '"{0}" was removed from automatic updates. A successful manual update of the source resumes them.',
  sourceIndexFailureEmptyScan:
    "The scan returned 0 skills (the repository layout may have changed)",
  sourceIndexFailureNotFound: "{0} was not found or you don't have access",
  githubSsoLimitNotice:
    "Couldn't update {0}. This does not mean the repository is gone. {1} rejected your credential (SSO not authorized), and the anonymous limit (60/hour) is used up.",
  githubSsoAnonymousReason:
    "{0} rejected your credential (SSO not authorized), and the anonymous limit (60/hour) is used up",
  githubRetriesAfter: "It retries after {0}.",
  githubUpdateManually: "Update manually.",
  actionCopyCommand: "Copy command",
  githubSsoSessionSteps:
    "Sign in on the SSO page, run {0} in a terminal, then choose Retry now.",
  githubSsoSessionStepsRedo:
    "Sign in on the SSO page, run {0} in a terminal, then try again.",
  sourceIndexFailureIdentityChanged:
    "The URL now resolves to a different repository",
  chatFollowupSearchSkills: "Search Skills",
  chatFollowupListInstalled: "List Installed",
  chatFollowupRecommend: "Recommend",
  chatError: "❌ Error: {0}",
  chatSearchMissingQuery:
    "🔍 **Please provide a search query**\n\nExample: `/search MCP server` or `/search github tools`",
  chatSearchNoResults:
    '🔍 No skills found for "{0}"\n\nTry a different search term.',
  chatSearchResults: '## 🔍 Found {0} skill(s) for "{1}"\n\n',
  chatNoDescription: "No description",
  chatInstallMissingSkillName:
    "📦 **Please provide a skill name to install**\n\nExample: `/install github-mcp`",
  chatInstallSkillNotFound:
    '❓ Skill "{0}" not found.\n\nUse `/search {0}` to find available skills.',
  chatInstallNoExactMatch:
    'No skill is named exactly "{0}". Nothing was installed. Similar names:\n\n',
  chatInstallAmbiguous:
    'Multiple skills are named "{0}". Nothing was installed; choose one to install:\n\n',
  chatNoWorkspaceFolderOpen:
    "❌ No workspace folder open. Please open a folder first.",
  chatNoManagedSkillRoot:
    "❌ No managed skill root is available for this workspace.",
  chatInstallingSkill: "## 📦 Installing {0}\n\n",
  chatInstallSuccess: "✅ **{0}** has been installed successfully!\n\n",
  chatInstallCheckFolder: "📂 Check {0} for the skill configuration.",
  chatNoInstalledSkillsUsage:
    "📋 **No skills installed yet**\n\nUse `/search` to find skills or `/recommend` for suggestions.",
  chatInstalledSkillsHeader: "## 📋 Installed Skills ({0})\n\n",
  chatRecommendedSkillsHeader: "## 💡 Recommended Skills\n\n",
  chatNoWorkspacePopular:
    "No workspace open. Here are some popular skills:\n\n",
  chatReasonTypeScript: "TypeScript files detected",
  chatReasonNode: "Node.js project detected",
  chatReasonPython: "Python files detected",
  chatReasonGithub: "GitHub workflow detected",
  chatReasonDocker: "Docker configuration detected",
  chatNoSpecificRecommendations:
    "No specific recommendations based on your project.\n\n",
  chatPopularSkillsHeader: "### ⭐ Popular Skills\n\n",
  chatIntroBody:
    "I can help you find and manage Agent Skills for GitHub Copilot.\n\n## Commands\n\n- `/search <query>` - Search for skills\n- `/install <name>` - Install a skill\n- `/list` - List installed skills\n- `/recommend` - Get skill recommendations\n\nOr just describe what you need, and I'll find relevant skills!\n",
  updating: "Updating {0}...",
  updateSourceSelectRequired:
    "Please select a source to update from the Remote Skills view.",
  sourceIdNotFound: "Source ID not found.",
  copiedToClipboard: "Copied to clipboard",
  copiedToClipboardWithValue: "Copied: {0}",
  copyUrlUnavailable:
    "This item has no URL to copy. Update the index and try again.",
  commandNeedsSkillSelection:
    "Select a skill in the Agent Skills Ninja view first.",
  copyPathUnavailable: "This item has no local path to copy.",
  openInTerminalUnavailable: "This item has no folder to open in a terminal.",
  enterRepoUrl:
    "Enter a GitHub repository URL, or a folder/file URL inside the repository",
  repoUrlPlaceholder: "https://github.com/owner/repo",
  invalidRepoUrl:
    "Please enter a valid GitHub repository URL, or a GitHub folder/file URL inside that repository",
  scanningRepo: "Scanning repository for skills...",
  sourceAdded: "Source added ({0} skills found)",
  addSourceFailed: "Failed to add source: {0}",
  noSkillsInRepo: "No skills found in this repository",
  selectSourceToRemove: "Select source to remove",
  confirmRemoveSource:
    'Remove "{0}"? All skills from this source will be removed from the index. Installed files will not be deleted.',
  actionRemove: "Remove",
  sourceRemoved: "Source removed ({0} skills)",
  removeSourceFailed: "Failed to remove source: {0}",
  webSearchPrompt: "Search skills on GitHub",
  webSearchPlaceholder: "keyword... or username keyword...",
  searchingGitHub: "Searching GitHub...",
  noSearchResults: 'No skills found for "{0}"',
  searchResultsCount: "{0} skills found",
  searchFailed: "Search failed: {0}",
  actionInstall: "Install",
  actionCancel: "Cancel",
  actionDontAskAgain: "Don't ask again",
  actionAddSourceRepo: "Add this repository as source",
  actionOpenGitHub: "Open on GitHub",
  authRequired:
    "GitHub authentication required. You may have hit the unauthenticated API limit, or this repository/search requires authentication. Configure a GitHub token or authenticate with gh CLI.",
  skillDownloadNotFoundNoAuth:
    'Skill "{0}" was not found. Private repositories require GitHub authentication. Configure authentication or update the skill index.',
  skillDownloadNotFoundWithAuth:
    'Skill "{0}" was not found. The index path may be outdated, or GitHub authentication may not have Contents: read access to the repository.',
  actionUpdateIndex: "Update Index",
  actionRetry: "Retry",
  searchGitHubFor: "Search GitHub for \"{0}\"",
  sourceUpdatePartialFailure: "Could not update {0} source(s): {1}",
  actionReportBug: "Report Bug",
  actionRetryInstall: "Retry Install",
  actionRemoveSkill: "Uninstall",
  installIncomplete:
    'Skill "{0}" was not installed completely. SKILL.md content could not be downloaded, so only placeholder text was saved.',
  installPartial:
    'Some files for skill "{0}" could not be downloaded. SKILL.md was installed successfully.',
  installPartialRateLimitAdvice:
    "Reinstall after the limit resets to fetch the remaining files.",
  installTargetConflictPrompt:
    'The install folder "{0}" is already used by a skill from another source ({1}). Overwriting deletes the existing folder and any local changes, then reinstalls it from source {2}. Continue?',
  installTargetUnknownOwner: "unknown",
  retryFailedInstallsAction: "Retry {0} failed",
  retryingFailedInstallsTitle: "Retrying failed skills...",
  retryingFailedInstalls: "Retrying {0}...",
  retryFailedInstallsSummary: "Retry: installed {0}/{1}",
  repairIncompleteNoTargets: "No skills need repair",
  repairIncompleteSummary: "Repair: reinstalled {0}/{1} skill(s)",
  repairIncompleteTitle: "Repairing incomplete skills...",
  installTargetConflictOverwrite: "Overwrite",
  installTargetConflictBlocked:
    'The install folder "{0}" is owned by another source ({1}), so the install from source {2} was cancelled.',
  incompleteSkillsDetected:
    "{0} installed skill(s) have incomplete content: {1}. Reinstall them to restore the full content.",
  installSkippedUnsafeEntries:
    'The source of skill "{0}" contained {1} unsafe file name(s), which were excluded from the install: {2}',
  rootLevelSkillArtifactsDetected:
    "SKILL.md / .skill-meta.json were found directly in a skill root ({0}). These may be leftovers from a bug in an earlier version. Review and clean them up manually (nothing was deleted automatically).",
  bulkUninstallSummary: "Uninstalled {0} skills",
  bulkUninstallSummaryWithFailures:
    "Uninstalled {0} skills. {1} could not be uninstalled.",
  uninstallEdited:
    "\"{0}\" has local edits. Reinstalling will not restore them. Move it to Trash?",
  uninstallUnavailable:
    "\"{0}\" is not available from its source and cannot be reinstalled. Move it to Trash?",
  uninstallUnverified:
    "Could not confirm that \"{0}\" can be reinstalled. Move it to Trash?",
  uninstallMoveConfirm: "Move \"{0}\" to Trash?",
  uninstallManyConfirm: "Move {0} items to Trash?",
  uninstallDeleteForever: "Delete \"{0}\" permanently?",
  uninstallDeleteManyForever: "Delete {0} items permanently?",
  uninstallNoTrash:
    "The Trash is not available here, so this cannot be undone.",
  uninstallNested: "Nested skills that are uninstalled too: {0}",
  uninstallChanged: "Kept because it changed during the check",
  skillWriteBusy:
    "This skill is being changed by another operation. Try again when it finishes.",
  skillRecoveryPending:
    "An interrupted skill update is pending ({0}). Backup: {1}. Resolve it with that extension's interrupted-update review, then try again.",
  restoreOccupied:
    "Not reinstalled: another copy of \"{0}\" is already there.",
  uninstallReasonEdited:
    "\"{0}\" has local edits. Reinstalling will not restore them.",
  uninstallReasonUnavailable:
    "\"{0}\" is not available from its source and cannot be reinstalled.",
  uninstallReasonUnverified:
    "Could not confirm that \"{0}\" can be reinstalled.",
  actionDeleteOnlyReinstallable: "Delete Only Reinstallable",
  uninstallLostList:
    "These cannot be restored by reinstalling, or may not be: {0}",
  uninstallLostMore: " and {0} more",
  uninstallChecking: "Checking whether it can be reinstalled...",
  actionMoveToTrash: "Move to Trash",
  actionMoveAll: "Move All",
  actionMoveOnlyReinstallable: "Move Only Reinstallable",
  actionDeleteForever: "Delete Permanently",
  openSettings: "Open Settings",
  resetSettingsTitle: "Reset Settings",
  resetSettingsPrompt: "Select items to reset",
  resetCache: "Clear Cache",
  resetAllSettings: "Reset All Settings",
  resetAllIncludingToken: "Reset All Settings (including token)",
  resetComplete: "Reset complete. Please restart VS Code.",
  githubTokenCleared: "Cleared the stored and configured GitHub token.",
  githubTokenNotStored: "No GitHub token is stored or configured.",
  githubTokenLegacyPlaintextFound:
    "The GitHub token was migrated to SecretStorage. A plaintext copy is still in settings.json.",
  githubTokenLegacyPlaintextOnly:
    "A plaintext GitHub token is stored in settings.json. It was not migrated to SecretStorage, so copy the value before removing it.",
  githubTokenRemoveLegacyPlaintext: "Remove plaintext copy",
  githubTokenLegacyPlaintextRemoved:
    "Removed the plaintext GitHub token from settings.json.",
  githubTokenLegacyPlaintextRemoveFailed:
    "Could not remove the plaintext copy. Please delete skillNinja.githubToken from settings.json manually.",
  githubTokenClearFailed:
    "Could not remove the GitHub token. Reload VS Code and try again.",
  authWithGhCli: "Authenticate with gh CLI",
  ghCliTimedOut:
    "The gh CLI did not finish starting in time, so no GitHub token was available. Without one the API limit (60 requests/hour) is reached quickly. Check the PC load, or store a token in the extension.",
  ghCliTimeoutRateLimitHint:
    "Cause: the gh CLI was too slow to start, so no GitHub token was used and the unauthenticated limit (60 requests/hour) was reached. Store a token in the extension to avoid this.",
  ghAccountInvalid:
    'The credential for the active gh CLI account "{0}" cannot be used. Even if other accounts are signed in, this extension only uses the active one.',
  ghAccountRateLimited:
    'The active gh CLI account "{0}" hit the GitHub API rate limit. The token itself is still valid, so do not delete it.',
  ghSwitchAccountAction: 'Switch to "{0}" and retry',
  ghSwitchAccountConfirm:
    'This switches the active gh CLI account to "{0}". The change applies to every gh command that uses the stored github.com credential, not just VS Code. Continue?',
  ghSwitchAccountConfirmAction: "Switch",
  ghSwitchAccountSucceeded: 'Switched the active gh CLI account to "{0}".',
  ghSwitchAccountFailed:
    "Could not switch the gh CLI account. Run gh auth switch in a terminal.",
  installedFolder: "Installed",
  rateLimitExceeded:
    "GitHub API rate limit exceeded. Please authenticate with a GitHub token.",
  repoNotFound: "Repository not found: {0}",
  githubApiError: "GitHub API error: {0}",
  actionPreview: "Preview",
  actionNewSearch: "New Search",
  actionBack: "Back",
  previewTitle: "Skill Preview",
  loading: "Loading...",
  addSourceButtonLabel: "Add Source",
  githubButtonLabel: "GitHub",
  sourceLabel: "Source",
  categoriesLabel: "Categories",
  noneLabel: "None",
  starsLabel: "Stars",
  organizationLabel: "Organization",
  standaloneWarningTitle: "⚠️ Warning:",
  standaloneWarningBody: "This skill requires other skills to work properly.",
  requiresLabel: "Requires:",
  bundleLabel: "Bundle:",
  invocationLabel: "Invocation",
  usageLabel: "Usage",
  viewOptionsSelected: "Selected",
  installMultipleTitle: "Install Multiple Skills",
  installMultiplePlaceholder:
    "Select skills to install (multiple selection; installed skills cannot be selected)",
  installMultipleNoCandidates:
    "No skills to install. Reset the filter to show all, or update the index.",
  installedBadge: "Installed",
  installSelectedTitle: "Selected skills",
  installSelectedNone:
    "No installable skill rows are selected. Select skills in Browse first.",
  bulkInstallNothing:
    "No skills to install ({0} already installed, {1} with a colliding install folder)",
  bulkInstallConfirm: "Install {0} skills ({1})?",
  bulkInstallConfirmDetail: "{0} already installed skill(s) are excluded.",
  bulkInstallConfirmConflictDetail:
    "{0} skill(s) are excluded because their install folder collides with another installed skill or another skill in this batch (the folder name is the lower-cased skill name with spaces and punctuation turned into hyphens, so differently named skills can still overwrite each other).",
  installMultipleNoneSelected: "No skills are selected to install.",
  bulkInstallBusy:
    "Another bulk operation is running or waiting for confirmation. Try again when it finishes.",
  bulkNetworkStopped:
    " (stopped because the network failed; {0} remaining skill(s) were not changed)",
  bulkBusySkipped:
    " (skills being written by another operation were not changed; try again shortly)",
  bulkSiblingRecovery:
    " (skills with an interrupted update in another extension were not changed; resolve it with that extension's interrupted-update review)",
  bulkUnsavedSkipped:
    " (skills changed after you confirmed, or with unsaved edits, were not changed)",
  reinstallPlaceFailed:
    "The old copy was moved to the Trash, but the new version could not be placed. Use Review Interrupted Updates to place it. Downloaded version: {0}",
  bulkInstallLargeWarning:
    "This is a large batch. It can take a while and may hit the GitHub rate limit. You can cancel part-way.",
  bulkInstallingTitle: "Installing {0}...",
  bulkInstallAllOk: "{0}: installed {1} skills{2}",
  bulkInstallSomeFailed: "{0}: {1}/{2} installed ({3} failed){4}",
  bulkInstallSkippedInstalled: " ({0} already installed, skipped)",
  bulkInstallNameConflict:
    " ({0} skill(s) with a colliding install folder skipped)",
  bundleInstallRecommended: "(Install full bundle recommended)",
  previewFailed: "Preview failed: {0}",
  sourceNotFoundInPreview:
    "Source not found: {0}. Please add the source manually.",
  sourceResolutionFailedInPreview:
    "Unable to resolve source ID after adding source: {0}",
  skillNotFoundAfterAddSource:
    'Skill "{0}" not found after adding source. Please try installing manually.',
  githubUrlNotDetermined: "GitHub URL could not be determined for {0}",
  addToFavorites: "Add to Favorites",
  removeFromFavorites: "Remove from Favorites",
  favorites: "Favorites",
  noFavorites: "No favorites yet",
  openOnGitHub: "Open on GitHub",
  popularSkill: "⭐ Popular",
  orgManagedSkill: "☑ Organization",
  starsCount: "{0} stars",
  addSourceFromSearch: "Add this repository to sources",
  selectCategory: "Select Category",
  allCategories: "All Categories",
  recentlyInstalled: "Recently Installed Skills",
  noRecentSkills: "No recently installed skills",
  skillsInCategory: "{0} skills ({1})",
  localSkillRegistered: "{0} registered in the instruction file",
  localSkillUnregistered: "{0} removed from the instruction file",
  localSkillAlreadyRegistered: "{0} is already registered",
  embeddedSkillNotRegistrable:
    "{0} is inside another skill's folder, so it cannot be registered on its own (it is read through its parent skill).",
  localSkillActionUnavailable:
    "This item is not a local skill, so its instruction-file registration cannot be changed.",
  localSkillRegistrationFailed:
    "Could not update the registration state for {0}. The skill may be read-only, or the write failed.",
  skillStateUnavailable:
    "This item has no skill metadata, so its state cannot be explained.",
  slashCommandModelOnly:
    "{0} is model-only (user-invocable: false), so it cannot be invoked with a slash command.",
  invocationReadOnly: "Read-only skills cannot change their invocation mode.",
  invocationNoFrontmatter:
    "{0} has no frontmatter in SKILL.md, so its invocation mode cannot be changed.",
  invocationUpdated: '{0} is now "{1}"',
  invocationUpdateFailed: "Could not update the invocation mode of {0}.",
  invocationPickPlaceholder: "Choose how {0} is invoked",
  invocationAutoDetail:
    "Both the model and an explicit /name call can use it (default)",
  invocationExplicitDetail:
    "The model never loads it on its own; call it with /name (disable-model-invocation: true)",
  invocationModelDetail:
    "Hidden from the slash menu; only the model uses it (user-invocable: false)",
  invocationFilterAll: "Show all",
  viewOptionsTitle: "Filter and Sort",
  viewOptionsPlaceholder: "Changes apply immediately (Esc to close)",
  viewOptionsFilterHeading: "Filter by invocation mode",
  viewOptionsSortHeading: "Sort",
  sortDefaultLocal: "Default (by path)",
  sortDefaultBrowse: "Default (index order)",
  sortName: "Name",
  sortStars: "Most stars",
  sortInvocation: "Invocation mode",
  sortInvocationDetail: "Manual only → Model only → Auto",
  viewOptionsFilterPart: "Filter: {0}",
  viewOptionsSortPart: "Sort: {0}",
  viewOptionsActiveMessage: "{0} (change it with the icon in the view title)",
  createSkillPrompt: "Enter skill name",
  createSkillPlaceholder: "my-awesome-skill",
  skillCreated: "{0} created",
  noLocalSkills: "No local skills found",
  instructionFileUpdatedOnSettingChange:
    "AGENTS.md updated due to setting change",
  outputTargetsPickPlaceholder:
    "Choose where the skill list is written (unchecking removes the managed block and generated catalog)",
  outputTargetsNone: "No manageable output targets were found",
  outputTargetsFormatPlaceholder:
    "Pick a target to change its format (Esc to finish)",
  outputTargetsFormatFor: "Output format for {0}",
  outputTargetsUseDefault: "Follow the global default ({0})",
  outputTargetsAutoLoaded: "Always loaded by VS Code",
  outputTargetsShared: "{0} targets share this file",
  outputTargetsDisabledWarning:
    "Disable {0} target(s)? Their managed block and generated catalog will be removed. Your own text is kept.",
  outputTargetsDisableConfirm: "Remove and continue",
  outputTargetsApplied: "Output targets updated ({0} enabled)",
  sourceRepositoryRenamed:
    "The repository was renamed, so the source now follows it: {0} → {1}",
  outputTargetsUndecided:
    "Found a new output location: {0}. Output targets are configured individually, so no skill list is written there yet.",
  outputTargetsConfigureAction: "Configure Output Targets",
  outputWriteWarning: "Some skill outputs could not be regenerated: {0}.",
  outputCauseLockBusy: "shared lock busy",
  outputCauseLockLost: "shared lock lost during generation",
  outputCauseFileAccess: "file access or generation error",
  actionRegenerateOutput: "Regenerate Skill Output",
  actionReinstall: "Reinstall",
  actionKeepCurrent: "Keep Current Copy",
  reinstallAllKept:
    "Kept {0} edited skill(s). There is nothing else to reinstall.",
  reinstallConfirmReplace:
    "Reinstall {0} from its source? Local edits may be overwritten.",
  reinstallConfirmEdited:
    "{0} has local edits. Reinstalling will discard them. Continue?",
  reinstallEditedConfirm:
    "{0} skill(s) have local edits (or could not be checked). Overwrite them when reinstalling?",
  reinstallOverwriteEdited: "Overwrite and Reinstall",
  reinstallSkipEdited: "Reinstall Without Them",
  reinstallCheckingEdits: "Checking local edits ({0}/{1})",
  reinstallPreparing: "Checking the sources...",
  updateEditedConfirm:
    "{0} skill(s) have local edits. Overwrite them with the new upstream version?",
  updateOverwriteEdited: "Overwrite Edited Too",
  updateKeepEdited: "Keep Edited Skills",
  reinstallCheckAborted:
    "Stopped because local edits could not be checked ({0}). Nothing was changed.",
  githubUnreachableReason: "GitHub could not be reached",
  githubServerErrorReason: "GitHub server error",
  reinstallUnverifiedItem: "{0} (not verified)",
  chatInstallKeptEdited:
    "⚠️ \"{0}\" is already installed and has local edits (or they could not be checked), so nothing was installed. Use Reinstall in the Installed view.\n\n",
  reinstallLocalConflict:
    "Reinstall cancelled because the installed skill changed or has unsaved edits. Review the changes, then try again.",
  reinstallRecoveryRequired:
    "The skill update needs recovery review. See the local details before trying again.",
  reinstallFailed:
    "Reinstall did not complete ({0}). The previous version was not replaced.",
  updateReinstallFailedAction: "Reinstall Failed Skills",
  updateConfirmFailedReinstall:
    "Reinstall these {0} failed skills from their sources? Local edits may be overwritten.",
  updateRetryTargetChanged:
    "reinstall skipped because the installed skill, source, or root changed",
  updateRetryMoreTargets: "…and {0} more",
  updateCompletedNames: "Updated skills: {0}",
  updateCompletedMore: "and {0} more",
  updateItemUpdated: "updated",
  updateItemSynchronized: "first sync",
  updateItemFailed: "update failed ({0})",
  updateCheckFailedReason: "check failed ({0})",
  updateNestedIndependent:
    "independently managed or untracked nested skill; review its location and ownership",
  updateNestedUnverified:
    "bundled nested skill ownership could not be verified; review the source and recorded revision",
  updateNestedModified:
    "a bundled nested skill has local changes; the update was stopped to preserve them",
  updateUpgradeConfirm:
    "Update {0} skills changed upstream? Local edits may be overwritten. {1} skills without a comparison baseline will be deferred.",
  updateUpgradeLegacyHeld:
    "no comparison baseline; use Update Changed Skills to choose first sync",
  updateUpgradeStartFailed:
    "Could not start the skill update check. Run Update Changed Skills manually.",
  updateUpgradeMetadataSkipped:
    "Metadata refresh is pending. Resolve the cause and restore any retained backup if needed, then run Update Changed Skills to retry.",
  updateUpgradeMetadataFailed:
    "Some skill metadata could not be refreshed. Existing metadata was preserved. Resolve the cause and run Update Changed Skills to retry. Check the Extension Host log for details.",
  updateUpgradeMetadataRetried:
    "Deferred metadata refresh completed ({0} skill(s) updated).",
  updateUpgradeMetadataWorkspaceChanged:
    "Metadata refresh is pending for a different workspace. Restore the original first workspace and run Update Changed Skills.",
  updateLocalConflict:
    "skipped because the installed skill changed or has unsaved edits; review the changes before trying again",
  updateRecoveryRequired: "deferred because recovery needs review",
  skillRootAutoDetected: "Auto-detected",
  autoDetectedRootNotManaged:
    "Auto-detected folders are not written to the generated skill list and have no registration. Add the folder to skillNinja.additionalSkillRoots to manage it",
  recoveryStartup:
    "{0} skill update(s) may have been interrupted. Further updates to those skills are deferred until reviewed.",
  recoveryStoreUnavailable:
    "Skill recovery records cannot be checked. Review the recovery records before installing or updating skills.",
  recoveryStoreInsideRoot:
    "The recovery record location is inside a skill scan root, so the update was stopped. Check the configured skill locations.",
  recoveryReviewAction: "Review Recovery",
  recoveryOpenRecordsAction: "Open Recovery Records",
  recoveryPickerPlaceholder: "Select a skill update recovery record to review",
  recoveryNone: "There are no recovery records to review.",
  recoveryInUse:
    "The update process may still be running. Finish it or close its VS Code window before resolving this record.",
  recoveryMissingTarget:
    "The target has no SKILL.md. Review the backup in Details. Clearing only the record does not change the backup.",
  recoveryMissingRestorable:
    "The skill folder is missing, but the version from before the interrupted update is in the backup. Restore it? Clearing only the record keeps the backup.",
  recoveryRestoreAction: "Restore from Backup",
  recoveryForgetAction: "Clear Record Only",
  recoveryRestored: "The skill was restored from the backup.",
  recoveryAutoRestored: "Restored skills from an interrupted replace: {0}",
  recoveryConfirm:
    "Have you manually checked and recovered the displayed skill and backup? Only the record will be cleared; the skill and backup will not be changed.",
  recoveryResolveAction: "Mark Resolved and Clear Record",
  recoveryResolved:
    "The recovery record was cleared. The skill and backup were not changed.",
  recoveryResolveFailed:
    "The recovery record could not be cleared. Check whether its state has changed.",
  recoveryTargetLabel: "Target",
  recoveryBackupLabel: "Possible backup (may not exist)",
  recoveryTransactionLabel: "Transaction folder",
  recoveryRecordsLabel: "Recovery record location",
};

/**
 * 現在の言語設定を取得
 */
function getCurrentLanguage(): string {
  const config = vscode.workspace.getConfiguration("skillNinja");
  const langSetting = config.get<string>("language", "auto");

  if (langSetting === "auto") {
    return vscode.env.language;
  }
  return langSetting;
}

/**
 * 現在の言語が日本語かどうかを判定
 */
export function isJapanese(): boolean {
  return getCurrentLanguage().startsWith("ja");
}

// 現在の言語に応じたメッセージを取得
function getMessages(): MessageDictionary {
  if (isJapanese()) {
    return jaMessages;
  }
  return enMessages;
}

// フォーマット関数
function format(template: string, ...args: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (_, index) => {
    const i = parseInt(index, 10);
    return args[i] !== undefined ? String(args[i]) : `{${index}}`;
  });
}

// ローカライズ関数
function localize(key: MessageKey, ...args: (string | number)[]): string {
  const messages = getMessages();
  const template = messages[key];
  return format(template, ...args);
}

// メッセージキー定義
export const messages = {
  // 一般
  noWorkspace: () => localize("noWorkspace"),

  // インストール関連
  installSuccess: (name: string) => localize("installSuccess", name),
  installFailed: (error: string) => localize("installFailed", error),
  installing: (name: string) => localize("installing", name),

  // アンインストール関連
  uninstallSuccess: (name: string) => localize("uninstallSuccess", name),
  uninstallFailed: (error: string) => localize("uninstallFailed", error),
  selectSkillToUninstall: () => localize("selectSkillToUninstall"),
  selectSkillsToUninstall: () => localize("selectSkillsToUninstall"),
  uninstallNothingSelected: () => localize("uninstallNothingSelected"),

  // 検索関連
  searchPlaceholder: () => localize("searchPlaceholder"),
  searchResultsLimited: (shown: number, total: number) =>
    localize("searchResultsLimited", shown, total),
  browseResultsLimited: (shown: number) =>
    localize("browseResultsLimited", shown),
  installConfirm: (name: string) => localize("installConfirm", name),
  noInstalledSkills: () => localize("noInstalledSkills"),
  searchInstalledPlaceholder: () => localize("searchInstalledPlaceholder"),
  installedScopeWorkspace: () => localize("installedScopeWorkspace"),
  installedScopeUserGlobal: () => localize("installedScopeUserGlobal"),
  installedScopeExtension: () => localize("installedScopeExtension"),
  installedScopeBuiltIn: () => localize("installedScopeBuiltIn"),
  actionOpenSkillFile: () => localize("actionOpenSkillFile"),
  installedSkillsPlaceholder: () => localize("installedSkillsPlaceholder"),
  skillNotFound: (name: string) => localize("skillNotFound", name),
  invalidSkillInfo: () => localize("invalidSkillInfo"),

  // インデックス更新
  updatingIndex: () => localize("updatingIndex"),
  updatingSource: (name: string) => localize("updatingSource", name),
  indexUpdated: (oldCount: number, newCount: number, diff: string) =>
    localize("indexUpdated", oldCount, newCount, diff),
  updateFailed: (error: string) => localize("updateFailed", error),
  staleSourceIndexPrompt: (count: number, sources: string) =>
    localize("staleSourceIndexPrompt", count, sources),
  staleSourceIndexAgeDays: (days: number) =>
    localize("staleSourceIndexAgeDays", days),
  staleSourceIndexUpdating: () => localize("staleSourceIndexUpdating"),
  staleSourceIndexUpdated: (updated: number, total: number) =>
    localize("staleSourceIndexUpdated", updated, total),
  staleSourceIndexPartialFailed: (
    updated: number,
    failed: number,
    total: number,
    sources: string,
    reason: string,
    skipped: number,
  ) =>
    localize(
      "staleSourceIndexPartialFailed",
      updated,
      failed,
      total,
      sources,
      reason,
      skipped,
    ),
  sourceIndexSkillsUpdatedProgress: (count: number) =>
    localize("sourceIndexSkillsUpdatedProgress", count),
  sourceIndexNotIndexed: () => localize("sourceIndexNotIndexed"),
  sourceIndexRateLimitDeferred: (count: number, resetAt: string) =>
    localize("sourceIndexRateLimitDeferred", count, resetAt),
  sourceIndexRateLimitResumeStarted: (count: number) =>
    localize("sourceIndexRateLimitResumeStarted", count),
  sourceIndexRateLimitResumeNothing: () =>
    localize("sourceIndexRateLimitResumeNothing"),
  sourceIndexRateLimitResumeNotReady: (resetAt: string) =>
    localize("sourceIndexRateLimitResumeNotReady", resetAt),
  actionResumeNow: () => localize("actionResumeNow"),
  actionRetryNow: () => localize("actionRetryNow"),
  sourceIndexEmptyScanKept: (count: number) =>
    localize("sourceIndexEmptyScanKept", count),
  sourceIndexForeignScannerKept: (scanner: string) =>
    localize("sourceIndexForeignScannerKept", scanner),
  sourceIndexForeignScannerSkipped: (count: number, sources: string) =>
    localize("sourceIndexForeignScannerSkipped", String(count), sources),
  sourceIndexRepositoryIdentityChanged: (stored: number, scanned: number) =>
    localize("sourceIndexRepositoryIdentityChanged", stored, scanned),
  sourceIndexRepositoryIdentitySkipped: (sourceNames: string) =>
    localize("sourceIndexRepositoryIdentitySkipped", sourceNames),
  sourceIndexRateLimitStopped: (sourceId: string, remaining: number) =>
    localize("sourceIndexRateLimitStopped", sourceId, remaining),
  sourceIndexUpdated: (
    source: string,
    oldCount: number,
    newCount: number,
    diff: string,
  ) => localize("sourceIndexUpdated", source, oldCount, newCount, diff),
  githubRateLimitReason: () => localize("githubRateLimitReason"),
  githubRateLimitResetAt: (resetAt: string) =>
    localize("githubRateLimitResetAt", resetAt),
  githubSsoRequiredReason: () => localize("githubSsoRequiredReason"),
  githubClassicPatForbiddenReason: () =>
    localize("githubClassicPatForbiddenReason"),
  githubAuthRequiredReason: () => localize("githubAuthRequiredReason"),
  actionShowDetails: () => localize("actionShowDetails"),
  actionConfigureGitHubAuth: () => localize("actionConfigureGitHubAuth"),
  actionOpenGitHubSso: () => localize("actionOpenGitHubSso"),
  actionClearStoredGitHubToken: () => localize("actionClearStoredGitHubToken"),
  actionUpdateNow: () => localize("actionUpdateNow"),
  actionLater: () => localize("actionLater"),
  actionOpenSourceUrl: () => localize("actionOpenSourceUrl"),
  actionSkipSource: () => localize("actionSkipSource"),
  missingSkillsNotIndexed: (count: number, names: string) =>
    localize("missingSkillsNotIndexed", count, names),
  missingSkillsMoved: (names: string) =>
    localize("missingSkillsMoved", names),
  missingSkillsRemoved: (names: string) =>
    localize("missingSkillsRemoved", names),
  missingSkillsSourceUnregistered: (names: string) =>
    localize("missingSkillsSourceUnregistered", names),
  actionShowUpstreamChange: () => localize("actionShowUpstreamChange"),
  updatePathReusedConfirm: (count: number) =>
    localize("updatePathReusedConfirm", count),
  updatePathReusedReplace: () => localize("updatePathReusedReplace"),
  updatePathReusedMoved: (path: string) =>
    localize("updatePathReusedMoved", path),
  updatePathReusedName: (name: string) =>
    localize("updatePathReusedName", name),
  indexNothingUpdated: () => localize("indexNothingUpdated"),
  updatePathReusedKept: (reason: string) =>
    localize("updatePathReusedKept", reason),
  actionStopChecking: () => localize("actionStopChecking"),
  sourceIndexSourceUnavailable: (name: string, reason: string) =>
    localize("sourceIndexSourceUnavailable", name, reason),
  sourceIndexSourceSkipped: (name: string) =>
    localize("sourceIndexSourceSkipped", name),
  sourceIndexFailureEmptyScan: () => localize("sourceIndexFailureEmptyScan"),
  sourceIndexFailureNotFound: (repository: string) =>
    localize("sourceIndexFailureNotFound", repository),
  githubSsoLimitNotice: (name: string, owner: string) =>
    localize("githubSsoLimitNotice", name, owner),
  githubSsoAnonymousReason: (owner: string) =>
    localize("githubSsoAnonymousReason", owner),
  githubRetriesAfter: (time: string) => localize("githubRetriesAfter", time),
  githubUpdateManually: () => localize("githubUpdateManually"),
  actionCopyCommand: () => localize("actionCopyCommand"),
  githubSsoSessionSteps: (command: string) =>
    localize("githubSsoSessionSteps", command),
  githubSsoSessionStepsRedo: (command: string) =>
    localize("githubSsoSessionStepsRedo", command),
  sourceIndexFailureIdentityChanged: () =>
    localize("sourceIndexFailureIdentityChanged"),
  chatFollowupSearchSkills: () => localize("chatFollowupSearchSkills"),
  chatFollowupListInstalled: () => localize("chatFollowupListInstalled"),
  chatFollowupRecommend: () => localize("chatFollowupRecommend"),
  chatError: (error: string) => localize("chatError", error),
  chatSearchMissingQuery: () => localize("chatSearchMissingQuery"),
  chatSearchNoResults: (query: string) =>
    localize("chatSearchNoResults", query),
  chatSearchResults: (count: number, query: string) =>
    localize("chatSearchResults", count, query),
  chatNoDescription: () => localize("chatNoDescription"),
  chatInstallMissingSkillName: () => localize("chatInstallMissingSkillName"),
  chatInstallSkillNotFound: (name: string) =>
    localize("chatInstallSkillNotFound", name),
  chatInstallNoExactMatch: (name: string) =>
    localize("chatInstallNoExactMatch", name),
  chatInstallAmbiguous: (name: string) =>
    localize("chatInstallAmbiguous", name),
  chatNoWorkspaceFolderOpen: () => localize("chatNoWorkspaceFolderOpen"),
  chatNoManagedSkillRoot: () => localize("chatNoManagedSkillRoot"),
  chatInstallingSkill: (name: string) => localize("chatInstallingSkill", name),
  chatInstallSuccess: (name: string) => localize("chatInstallSuccess", name),
  chatInstallCheckFolder: (folder: string) =>
    localize("chatInstallCheckFolder", folder),
  chatNoInstalledSkillsUsage: () => localize("chatNoInstalledSkillsUsage"),
  chatInstalledSkillsHeader: (count: number) =>
    localize("chatInstalledSkillsHeader", count),
  chatRecommendedSkillsHeader: () => localize("chatRecommendedSkillsHeader"),
  chatNoWorkspacePopular: () => localize("chatNoWorkspacePopular"),
  chatReasonTypeScript: () => localize("chatReasonTypeScript"),
  chatReasonNode: () => localize("chatReasonNode"),
  chatReasonPython: () => localize("chatReasonPython"),
  chatReasonGithub: () => localize("chatReasonGithub"),
  chatReasonDocker: () => localize("chatReasonDocker"),
  chatNoSpecificRecommendations: () =>
    localize("chatNoSpecificRecommendations"),
  chatPopularSkillsHeader: () => localize("chatPopularSkillsHeader"),
  chatIntroBody: () => localize("chatIntroBody"),
  updating: (name: string) => localize("updating", name),
  updateSourceSelectRequired: () => localize("updateSourceSelectRequired"),
  sourceIdNotFound: () => localize("sourceIdNotFound"),
  copiedToClipboard: () => localize("copiedToClipboard"),
  copiedToClipboardWithValue: (value: string) =>
    localize("copiedToClipboardWithValue", value),
  copyUrlUnavailable: () => localize("copyUrlUnavailable"),
  commandNeedsSkillSelection: () => localize("commandNeedsSkillSelection"),
  copyPathUnavailable: () => localize("copyPathUnavailable"),
  openInTerminalUnavailable: () => localize("openInTerminalUnavailable"),

  // ソース追加
  enterRepoUrl: () => localize("enterRepoUrl"),
  repoUrlPlaceholder: () => localize("repoUrlPlaceholder"),
  invalidRepoUrl: () => localize("invalidRepoUrl"),
  scanningRepo: () => localize("scanningRepo"),
  sourceAdded: (count: number) => localize("sourceAdded", count),
  addSourceFailed: (error: string) => localize("addSourceFailed", error),
  noSkillsInRepo: () => localize("noSkillsInRepo"),

  // ソース削除
  selectSourceToRemove: () => localize("selectSourceToRemove"),
  confirmRemoveSource: (name: string) => localize("confirmRemoveSource", name),
  actionRemove: () => localize("actionRemove"),
  sourceRemoved: (count: number) => localize("sourceRemoved", count),
  removeSourceFailed: (error: string) => localize("removeSourceFailed", error),

  // Web検索
  webSearchPrompt: () => localize("webSearchPrompt"),
  webSearchPlaceholder: () => localize("webSearchPlaceholder"),
  searchingGitHub: () => localize("searchingGitHub"),
  noSearchResults: (query: string) => localize("noSearchResults", query),
  searchResultsCount: (count: number) => localize("searchResultsCount", count),
  searchFailed: (error: string) => localize("searchFailed", error),

  // アクション
  actionInstall: () => localize("actionInstall"),
  actionCancel: () => localize("actionCancel"),
  actionDontAskAgain: () => localize("actionDontAskAgain"),
  actionAddSourceRepo: () => localize("actionAddSourceRepo"),
  actionOpenGitHub: () => localize("actionOpenGitHub"),

  // 認証
  authRequired: () => localize("authRequired"),
  skillDownloadNotFoundNoAuth: (name: string) =>
    localize("skillDownloadNotFoundNoAuth", name),
  skillDownloadNotFoundWithAuth: (name: string) =>
    localize("skillDownloadNotFoundWithAuth", name),
  actionUpdateIndex: () => localize("actionUpdateIndex"),
  actionRetry: () => localize("actionRetry"),
  searchGitHubFor: (query: string) => localize("searchGitHubFor", query),
  sourceUpdatePartialFailure: (count: number, names: string) =>
    localize("sourceUpdatePartialFailure", count, names),
  actionReportBug: () => localize("actionReportBug"),
  actionRetryInstall: () => localize("actionRetryInstall"),
  actionRemoveSkill: () => localize("actionRemoveSkill"),
  installIncomplete: (name: string) => localize("installIncomplete", name),
  installPartial: (name: string) => localize("installPartial", name),
  installPartialRateLimitAdvice: () =>
    localize("installPartialRateLimitAdvice"),
  installTargetConflictPrompt: (
    folderName: string,
    existingSource: string,
    newSource: string,
  ) =>
    localize(
      "installTargetConflictPrompt",
      folderName,
      existingSource,
      newSource,
    ),
  installTargetConflictOverwrite: () =>
    localize("installTargetConflictOverwrite"),
  installTargetUnknownOwner: () => localize("installTargetUnknownOwner"),
  retryFailedInstallsAction: (count: number) =>
    localize("retryFailedInstallsAction", String(count)),
  retryingFailedInstallsTitle: () => localize("retryingFailedInstallsTitle"),
  retryingFailedInstalls: (name: string) =>
    localize("retryingFailedInstalls", name),
  retryFailedInstallsSummary: (succeeded: number, total: number) =>
    localize("retryFailedInstallsSummary", String(succeeded), String(total)),
  repairIncompleteNoTargets: () => localize("repairIncompleteNoTargets"),
  repairIncompleteSummary: (succeeded: number, total: number) =>
    localize("repairIncompleteSummary", String(succeeded), String(total)),
  repairIncompleteTitle: () => localize("repairIncompleteTitle"),
  installTargetConflictBlocked: (
    folderName: string,
    existingSource: string,
    newSource: string,
  ) =>
    localize(
      "installTargetConflictBlocked",
      folderName,
      existingSource,
      newSource,
    ),
  incompleteSkillsDetected: (count: number, names: string) =>
    localize("incompleteSkillsDetected", String(count), names),
  installSkippedUnsafeEntries: (name: string, count: number, names: string) =>
    localize("installSkippedUnsafeEntries", name, String(count), names),
  rootLevelSkillArtifactsDetected: (roots: string) =>
    localize("rootLevelSkillArtifactsDetected", roots),
  bulkUninstallSummary: (deleted: number, failed: number) =>
    failed > 0
      ? localize(
          "bulkUninstallSummaryWithFailures",
          String(deleted),
          String(failed),
        )
      : localize("bulkUninstallSummary", String(deleted)),
  openSettings: () => localize("openSettings"),
  authWithGhCli: () => localize("authWithGhCli"),
  ghCliTimedOut: () => localize("ghCliTimedOut"),
  ghCliTimeoutRateLimitHint: () => localize("ghCliTimeoutRateLimitHint"),
  ghAccountInvalid: (login: string) => localize("ghAccountInvalid", login),
  ghAccountRateLimited: (login: string) =>
    localize("ghAccountRateLimited", login),
  ghSwitchAccountAction: (login: string) =>
    localize("ghSwitchAccountAction", login),
  ghSwitchAccountConfirm: (login: string) =>
    localize("ghSwitchAccountConfirm", login),
  ghSwitchAccountConfirmAction: () => localize("ghSwitchAccountConfirmAction"),
  ghSwitchAccountSucceeded: (login: string) =>
    localize("ghSwitchAccountSucceeded", login),
  ghSwitchAccountFailed: () => localize("ghSwitchAccountFailed"),

  // 初期化
  resetSettingsTitle: () => localize("resetSettingsTitle"),
  resetSettingsPrompt: () => localize("resetSettingsPrompt"),
  resetCache: () => localize("resetCache"),
  resetAllSettings: () => localize("resetAllSettings"),
  resetAllIncludingToken: () => localize("resetAllIncludingToken"),
  resetComplete: () => localize("resetComplete"),
  githubTokenCleared: () => localize("githubTokenCleared"),
  githubTokenNotStored: () => localize("githubTokenNotStored"),
  githubTokenLegacyPlaintextFound: () =>
    localize("githubTokenLegacyPlaintextFound"),
  githubTokenLegacyPlaintextOnly: () =>
    localize("githubTokenLegacyPlaintextOnly"),
  githubTokenRemoveLegacyPlaintext: () =>
    localize("githubTokenRemoveLegacyPlaintext"),
  githubTokenLegacyPlaintextRemoved: () =>
    localize("githubTokenLegacyPlaintextRemoved"),
  githubTokenLegacyPlaintextRemoveFailed: () =>
    localize("githubTokenLegacyPlaintextRemoveFailed"),
  githubTokenClearFailed: () => localize("githubTokenClearFailed"),

  // TreeView
  installedFolder: () => localize("installedFolder"),

  // GitHub API エラー
  rateLimitExceeded: () => localize("rateLimitExceeded"),
  repoNotFound: (repo: string) => localize("repoNotFound", repo),
  githubApiError: (status: number) => localize("githubApiError", status),

  // 新機能: プレビュー、お気に入り、検索継続
  actionPreview: () => localize("actionPreview"),
  actionNewSearch: () => localize("actionNewSearch"),
  actionBack: () => localize("actionBack"),
  previewTitle: () => localize("previewTitle"),
  loading: () => localize("loading"),
  addSourceButtonLabel: () => localize("addSourceButtonLabel"),
  githubButtonLabel: () => localize("githubButtonLabel"),
  sourceLabel: () => localize("sourceLabel"),
  categoriesLabel: () => localize("categoriesLabel"),
  noneLabel: () => localize("noneLabel"),
  starsLabel: () => localize("starsLabel"),
  organizationLabel: () => localize("organizationLabel"),
  standaloneWarningTitle: () => localize("standaloneWarningTitle"),
  standaloneWarningBody: () => localize("standaloneWarningBody"),
  requiresLabel: () => localize("requiresLabel"),
  bundleLabel: () => localize("bundleLabel"),
  invocationLabel: () => localize("invocationLabel"),
  usageLabel: () => localize("usageLabel"),
  viewOptionsSelected: () => localize("viewOptionsSelected"),
  installMultipleTitle: () => localize("installMultipleTitle"),
  installMultiplePlaceholder: () => localize("installMultiplePlaceholder"),
  installMultipleNoCandidates: () => localize("installMultipleNoCandidates"),
  installedBadge: () => localize("installedBadge"),
  installSelectedTitle: () => localize("installSelectedTitle"),
  installSelectedNone: () => localize("installSelectedNone"),
  bulkInstallNothing: (alreadyInstalled: number, nameConflicts: number) =>
    localize("bulkInstallNothing", alreadyInstalled, nameConflicts),
  bulkInstallConfirm: (count: number, label: string) =>
    localize("bulkInstallConfirm", count, label),
  bulkInstallConfirmDetail: (alreadyInstalled: number) =>
    localize("bulkInstallConfirmDetail", alreadyInstalled),
  bulkInstallConfirmConflictDetail: (count: number) =>
    localize("bulkInstallConfirmConflictDetail", count),
  installMultipleNoneSelected: () => localize("installMultipleNoneSelected"),
  bulkInstallBusy: () => localize("bulkInstallBusy"),
  bulkNetworkStopped: (count: number) =>
    localize("bulkNetworkStopped", count),
  bulkBusySkipped: () => localize("bulkBusySkipped"),
  bulkSiblingRecovery: () => localize("bulkSiblingRecovery"),
  bulkUnsavedSkipped: () => localize("bulkUnsavedSkipped"),
  reinstallPlaceFailed: (path: string) =>
    localize("reinstallPlaceFailed", path),
  bulkInstallLargeWarning: () => localize("bulkInstallLargeWarning"),
  bulkInstallingTitle: (label: string) =>
    localize("bulkInstallingTitle", label),
  bulkInstallAllOk: (label: string, count: number, suffix: string) =>
    localize("bulkInstallAllOk", label, count, suffix),
  bulkInstallSomeFailed: (
    label: string,
    succeeded: number,
    total: number,
    failed: number,
    suffix: string,
  ) =>
    localize("bulkInstallSomeFailed", label, succeeded, total, failed, suffix),
  bulkInstallSkippedInstalled: (count: number) =>
    localize("bulkInstallSkippedInstalled", count),
  bulkInstallNameConflict: (count: number) =>
    localize("bulkInstallNameConflict", count),
  bundleInstallRecommended: () => localize("bundleInstallRecommended"),
  previewFailed: (error: string) => localize("previewFailed", error),
  sourceNotFoundInPreview: (source: string) =>
    localize("sourceNotFoundInPreview", source),
  sourceResolutionFailedInPreview: (source: string) =>
    localize("sourceResolutionFailedInPreview", source),
  skillNotFoundAfterAddSource: (name: string) =>
    localize("skillNotFoundAfterAddSource", name),
  githubUrlNotDetermined: (name: string) =>
    localize("githubUrlNotDetermined", name),
  addToFavorites: () => localize("addToFavorites"),
  removeFromFavorites: () => localize("removeFromFavorites"),
  favorites: () => localize("favorites"),
  noFavorites: () => localize("noFavorites"),

  // GitHubで開く・ハイライト
  openOnGitHub: () => localize("openOnGitHub"),
  popularSkill: () => localize("popularSkill"),
  orgManagedSkill: () => localize("orgManagedSkill"),
  starsCount: (count: number) => localize("starsCount", count),
  addSourceFromSearch: () => localize("addSourceFromSearch"),

  // カテゴリフィルタ・履歴
  selectCategory: () => localize("selectCategory"),
  allCategories: () => localize("allCategories"),
  recentlyInstalled: () => localize("recentlyInstalled"),
  noRecentSkills: () => localize("noRecentSkills"),
  skillsInCategory: (category: string, count: number) =>
    localize("skillsInCategory", category, count),

  // ローカルスキル
  localSkillRegistered: (name: string) =>
    localize("localSkillRegistered", name),
  localSkillUnregistered: (name: string) =>
    localize("localSkillUnregistered", name),
  localSkillAlreadyRegistered: (name: string) =>
    localize("localSkillAlreadyRegistered", name),
  embeddedSkillNotRegistrable: (name: string) =>
    localize("embeddedSkillNotRegistrable", name),
  localSkillActionUnavailable: () => localize("localSkillActionUnavailable"),
  localSkillRegistrationFailed: (name: string) =>
    localize("localSkillRegistrationFailed", name),
  skillStateUnavailable: () => localize("skillStateUnavailable"),
  slashCommandModelOnly: (name: string) =>
    localize("slashCommandModelOnly", name),
  invocationReadOnly: () => localize("invocationReadOnly"),
  invocationNoFrontmatter: (name: string) =>
    localize("invocationNoFrontmatter", name),
  invocationUpdated: (name: string, label: string) =>
    localize("invocationUpdated", name, label),
  invocationUpdateFailed: (name: string) =>
    localize("invocationUpdateFailed", name),
  invocationPickPlaceholder: (name: string) =>
    localize("invocationPickPlaceholder", name),
  invocationAutoDetail: () => localize("invocationAutoDetail"),
  invocationExplicitDetail: () => localize("invocationExplicitDetail"),
  invocationModelDetail: () => localize("invocationModelDetail"),
  invocationFilterAll: () => localize("invocationFilterAll"),
  viewOptionsTitle: () => localize("viewOptionsTitle"),
  viewOptionsPlaceholder: () => localize("viewOptionsPlaceholder"),
  viewOptionsFilterHeading: () => localize("viewOptionsFilterHeading"),
  viewOptionsSortHeading: () => localize("viewOptionsSortHeading"),
  sortDefaultLocal: () => localize("sortDefaultLocal"),
  sortDefaultBrowse: () => localize("sortDefaultBrowse"),
  sortName: () => localize("sortName"),
  sortStars: () => localize("sortStars"),
  sortInvocation: () => localize("sortInvocation"),
  sortInvocationDetail: () => localize("sortInvocationDetail"),
  viewOptionsFilterPart: (label: string) =>
    localize("viewOptionsFilterPart", label),
  viewOptionsSortPart: (label: string) =>
    localize("viewOptionsSortPart", label),
  viewOptionsActiveMessage: (parts: string) =>
    localize("viewOptionsActiveMessage", parts),
  createSkillPrompt: () => localize("createSkillPrompt"),
  createSkillPlaceholder: () => localize("createSkillPlaceholder"),
  skillCreated: (name: string) => localize("skillCreated", name),
  noLocalSkills: () => localize("noLocalSkills"),

  // 設定変更時の自動更新
  instructionFileUpdatedOnSettingChange: () =>
    localize("instructionFileUpdatedOnSettingChange"),

  // 出力ターゲット設定 UI
  outputTargetsPickPlaceholder: () => localize("outputTargetsPickPlaceholder"),
  outputTargetsNone: () => localize("outputTargetsNone"),
  outputTargetsFormatPlaceholder: () =>
    localize("outputTargetsFormatPlaceholder"),
  outputTargetsFormatFor: (target: string) =>
    localize("outputTargetsFormatFor", target),
  outputTargetsUseDefault: (format: string) =>
    localize("outputTargetsUseDefault", format),
  outputTargetsAutoLoaded: () => localize("outputTargetsAutoLoaded"),
  outputTargetsShared: (count: string) =>
    localize("outputTargetsShared", count),
  outputTargetsDisabledWarning: (count: string) =>
    localize("outputTargetsDisabledWarning", count),
  outputTargetsDisableConfirm: () => localize("outputTargetsDisableConfirm"),
  outputTargetsApplied: (count: string) =>
    localize("outputTargetsApplied", count),
  sourceRepositoryRenamed: (previous: string, next: string) =>
    localize("sourceRepositoryRenamed", previous, next),
  outputTargetsUndecided: (targets: string) =>
    localize("outputTargetsUndecided", targets),
  outputTargetsConfigureAction: () => localize("outputTargetsConfigureAction"),
  outputWriteWarning: (causes: string) =>
    localize("outputWriteWarning", causes),
  outputCauseLockBusy: () => localize("outputCauseLockBusy"),
  outputCauseLockLost: () => localize("outputCauseLockLost"),
  outputCauseFileAccess: () => localize("outputCauseFileAccess"),
  actionRegenerateOutput: () => localize("actionRegenerateOutput"),
  actionReinstall: () => localize("actionReinstall"),
  actionKeepCurrent: () => localize("actionKeepCurrent"),
  reinstallAllKept: (count: number) => localize("reinstallAllKept", count),
  uninstallEdited: (name: string) => localize("uninstallEdited", name),
  uninstallUnavailable: (name: string) =>
    localize("uninstallUnavailable", name),
  uninstallUnverified: (name: string) => localize("uninstallUnverified", name),
  uninstallMoveConfirm: (name: string) =>
    localize("uninstallMoveConfirm", name),
  uninstallManyConfirm: (count: number) =>
    localize("uninstallManyConfirm", count),
  uninstallDeleteForever: (name: string) =>
    localize("uninstallDeleteForever", name),
  uninstallDeleteManyForever: (count: number) =>
    localize("uninstallDeleteManyForever", count),
  uninstallNoTrash: () => localize("uninstallNoTrash"),
  uninstallNested: (names: string) => localize("uninstallNested", names),
  uninstallChanged: () => localize("uninstallChanged"),
  skillWriteBusy: () => localize("skillWriteBusy"),
  skillRecoveryPending: (extension: string, backup: string) =>
    localize("skillRecoveryPending", extension, backup),
  restoreOccupied: (name: string) => localize("restoreOccupied", name),
  uninstallReasonEdited: (name: string) =>
    localize("uninstallReasonEdited", name),
  uninstallReasonUnavailable: (name: string) =>
    localize("uninstallReasonUnavailable", name),
  uninstallReasonUnverified: (name: string) =>
    localize("uninstallReasonUnverified", name),
  actionDeleteOnlyReinstallable: () =>
    localize("actionDeleteOnlyReinstallable"),
  uninstallLostList: (names: string) => localize("uninstallLostList", names),
  uninstallLostMore: (count: number) => localize("uninstallLostMore", count),
  uninstallChecking: () => localize("uninstallChecking"),
  actionMoveToTrash: () => localize("actionMoveToTrash"),
  actionMoveAll: () => localize("actionMoveAll"),
  actionMoveOnlyReinstallable: () => localize("actionMoveOnlyReinstallable"),
  actionDeleteForever: () => localize("actionDeleteForever"),
  reinstallConfirmReplace: (name: string) =>
    localize("reinstallConfirmReplace", name),
  reinstallConfirmEdited: (name: string) =>
    localize("reinstallConfirmEdited", name),
  reinstallEditedConfirm: (count: number) =>
    localize("reinstallEditedConfirm", count),
  reinstallOverwriteEdited: () => localize("reinstallOverwriteEdited"),
  reinstallSkipEdited: () => localize("reinstallSkipEdited"),
  reinstallCheckingEdits: (done: number, total: number) =>
    localize("reinstallCheckingEdits", done, total),
  updateEditedConfirm: (count: number) =>
    localize("updateEditedConfirm", count),
  updateOverwriteEdited: () => localize("updateOverwriteEdited"),
  updateKeepEdited: () => localize("updateKeepEdited"),
  reinstallPreparing: () => localize("reinstallPreparing"),
  reinstallCheckAborted: (reason: string) =>
    localize("reinstallCheckAborted", reason),
  githubUnreachableReason: () => localize("githubUnreachableReason"),
  githubServerErrorReason: () => localize("githubServerErrorReason"),
  reinstallUnverifiedItem: (name: string) =>
    localize("reinstallUnverifiedItem", name),
  chatInstallKeptEdited: (name: string) =>
    localize("chatInstallKeptEdited", name),
  reinstallLocalConflict: () => localize("reinstallLocalConflict"),
  reinstallRecoveryRequired: () => localize("reinstallRecoveryRequired"),
  reinstallFailed: (kind: string) => localize("reinstallFailed", kind),
  updateReinstallFailedAction: () => localize("updateReinstallFailedAction"),
  updateConfirmFailedReinstall: (count: number) =>
    localize("updateConfirmFailedReinstall", count),
  updateRetryTargetChanged: () => localize("updateRetryTargetChanged"),
  updateRetryMoreTargets: (count: number) =>
    localize("updateRetryMoreTargets", count),
  updateCompletedNames: (names: string) =>
    localize("updateCompletedNames", names),
  updateCompletedMore: (count: number) =>
    localize("updateCompletedMore", count),
  updateItemUpdated: () => localize("updateItemUpdated"),
  updateItemSynchronized: () => localize("updateItemSynchronized"),
  updateItemFailed: (reason: string) => localize("updateItemFailed", reason),
  updateCheckFailedReason: (reason: string) =>
    localize("updateCheckFailedReason", reason),
  updateNestedIndependent: () => localize("updateNestedIndependent"),
  updateNestedUnverified: () => localize("updateNestedUnverified"),
  updateNestedModified: () => localize("updateNestedModified"),
  updateUpgradeConfirm: (changed: number, untracked: number) =>
    localize("updateUpgradeConfirm", changed, untracked),
  updateUpgradeLegacyHeld: () => localize("updateUpgradeLegacyHeld"),
  updateUpgradeStartFailed: () => localize("updateUpgradeStartFailed"),
  updateUpgradeMetadataSkipped: () => localize("updateUpgradeMetadataSkipped"),
  updateUpgradeMetadataFailed: () => localize("updateUpgradeMetadataFailed"),
  updateUpgradeMetadataRetried: (count: number) =>
    localize("updateUpgradeMetadataRetried", count),
  updateUpgradeMetadataWorkspaceChanged: () =>
    localize("updateUpgradeMetadataWorkspaceChanged"),
  updateLocalConflict: () => localize("updateLocalConflict"),
  updateRecoveryRequired: () => localize("updateRecoveryRequired"),
  skillRootAutoDetected: () => localize("skillRootAutoDetected"),
  autoDetectedRootNotManaged: () => localize("autoDetectedRootNotManaged"),
  recoveryStartup: (count: number) => localize("recoveryStartup", count),
  recoveryStoreUnavailable: () => localize("recoveryStoreUnavailable"),
  recoveryStoreInsideRoot: () => localize("recoveryStoreInsideRoot"),
  recoveryReviewAction: () => localize("recoveryReviewAction"),
  recoveryOpenRecordsAction: () => localize("recoveryOpenRecordsAction"),
  recoveryPickerPlaceholder: () => localize("recoveryPickerPlaceholder"),
  recoveryNone: () => localize("recoveryNone"),
  recoveryInUse: () => localize("recoveryInUse"),
  recoveryMissingTarget: () => localize("recoveryMissingTarget"),
  recoveryMissingRestorable: () => localize("recoveryMissingRestorable"),
  recoveryRestoreAction: () => localize("recoveryRestoreAction"),
  recoveryForgetAction: () => localize("recoveryForgetAction"),
  recoveryRestored: () => localize("recoveryRestored"),
  recoveryAutoRestored: (names: string) =>
    localize("recoveryAutoRestored", names),
  recoveryConfirm: () => localize("recoveryConfirm"),
  recoveryResolveAction: () => localize("recoveryResolveAction"),
  recoveryResolved: () => localize("recoveryResolved"),
  recoveryResolveFailed: () => localize("recoveryResolveFailed"),
  recoveryTargetLabel: () => localize("recoveryTargetLabel"),
  recoveryBackupLabel: () => localize("recoveryBackupLabel"),
  recoveryTransactionLabel: () => localize("recoveryTransactionLabel"),
  recoveryRecordsLabel: () => localize("recoveryRecordsLabel"),
};

export default messages;
