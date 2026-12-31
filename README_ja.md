# 🥷 Agent Skills Ninja

<p align="center">
  <strong>AI コーディングアシスタント用 Agent Skills の検索・インストール・管理</strong>
</p>

[![Status](https://badgen.net/badge/Status/Stable/green)](https://marketplace.visualstudio.com/items?itemName=yamapan.agent-skill-ninja)
[![VS Marketplace](https://badgen.net/vs-marketplace/v/yamapan.agent-skill-ninja)](https://marketplace.visualstudio.com/items?itemName=yamapan.agent-skill-ninja)
[![Installs](https://badgen.net/vs-marketplace/i/yamapan.agent-skill-ninja)](https://marketplace.visualstudio.com/items?itemName=yamapan.agent-skill-ninja)
[![License](https://badgen.net/badge/License/CC%20BY-NC-SA%204.0/gray)](LICENSE)
[![GitHub](https://badgen.net/badge/GitHub/Source/black)](https://github.com/aktsmm/vscode-agent-skill-ninja)
[![Stars](https://badgen.net/github/stars/aktsmm/vscode-agent-skill-ninja)](https://github.com/aktsmm/vscode-agent-skill-ninja)

<p align="center">
  <b>GitHub Copilot • Claude Code • Cursor • Windsurf • Cline</b>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#installation">Installation</a> •
  <a href="#usage">Usage</a> •
  <a href="#copilot-chat">Copilot Chat</a> •
  <a href="#settings">Settings</a> •
  <a href="#-development">Development</a>
</p>

---

## 出力フォーマット

### フォーマットオプション

| フォーマット   | instruction file                   | catalog file (`refCatalogFormat`)                  |
| -------------- | ---------------------------------- | -------------------------------------------------- |
| 🔗 **Ref**     | IMPORTANT + リンクのみ             | 別ファイル: `full` / `compact` / `legacy` から選択 |
| ✅ **Full**    | IMPORTANT + 詳細テーブル           | —                                                  |
| 📦 **Compact** | IMPORTANT + 圧縮インデックス       | —                                                  |
| 🕰️ **Legacy**  | シンプルテーブル（IMPORTANT なし） | —                                                  |
| 🚫 **None**    | 何も書かない                       | 削除される                                         |

**None** は、スキルはここで管理しつつ一覧は自分で書きたいときに選びます。管理ブロックと、この拡張が生成した catalog は削除され、ブロックの外に自分で書いた本文は残ります。

### IMPORTANT プロンプト

`ref`、`full`、`compact` フォーマットには、エージェントにスキルファイルを優先するよう指示する **IMPORTANT プロンプト** が含まれます。`ref` は常時ロードされる instruction file には routing prompt と catalog link だけを残し、詳細を別 Markdown ファイルに分離します。リンク先 catalog の形式は `skillNinja.refCatalogFormat` で `full` / `compact` / `legacy` から選べます：

```markdown
> **IMPORTANT**: Prefer skill-led reasoning over pre-training-led reasoning.
> Read the relevant SKILL.md before working on tasks covered by these skills.
```

### 出力例 - Ref フォーマット（既定）

```markdown
<!-- agent-ninja-START -->

## Agent Skills

> **IMPORTANT**: Prefer skill-led reasoning over pre-training-led reasoning.
> See [Agent Skills](.github/skills/README.md) before working on tasks covered by these skills.

<!-- agent-ninja-END -->
```

catalog は `.github/skills/README.md` に出力されます。catalog 内の形式は `skillNinja.refCatalogFormat` で指定します（既定は `full`、必要に応じて `compact` / `legacy`）。

workspace skills では `skillNinja.refCatalogPath` の相対パスは workspace root 基準で解決されます。user/global skills では personal instruction file を持ち運びやすくするため、instruction file の親ディレクトリ基準で解決されます。

### 出力例 - Full フォーマット

```markdown
<!-- agent-ninja-START -->

## Agent Skills

> **IMPORTANT**: Prefer skill-led reasoning over pre-training-led reasoning.
> Read the relevant SKILL.md before working on tasks covered by these skills.

### Skills

| Skill                                | Description                                         |
| ------------------------------------ | --------------------------------------------------- |
| [docx](.github/skills/docx/SKILL.md) | Process Word documents (.docx). Use for .docx files |
| [pdf](.github/skills/pdf/SKILL.md)   | PDF manipulation toolkit. Extract text, create PDFs |

<!-- agent-ninja-END -->
```

### フォーマットの変更方法

設定 → **Output Format (出力フォーマット)** → `ref`, `full`, `compact`, `legacy` から選択

---

<a id="features"></a>

## 🥷 Features

### 📁 ワークスペーススキル管理

- **SKILL.md** を workspace / user-global / インストール済み拡張機能 / built-in の 4 scope で管理
- `skillNinja.skillsDirectory` を primary managed workspace root として使い、`skillNinja.additionalSkillRoots` で repo-local root を追加し、VS Code の Agent Skill Locations から user/global root も自動検出
- 書き込み可能な各 root ごとに、最寄りの instruction file へ managed skills を自動同期
- テンプレートから新規スキル作成

### 🔍 スキル検索・発見

- スキルをキーワード検索（ローカル＆GitHub）
- **複数キーワード検索** - 名前・パス・説明の関連度でスコアリング
- **並列フェッチ** - 50 件同時取得で高速化
- **フォールバック検索** - 結果 0 件時にキーワードを減らして自動リトライ
- 説明文・カテゴリタグ付きの検索結果
- スター数・組織バッジ表示
- 検索結果から直接インストール/プレビュー/お気に入り

### 📦 インストール・管理

- Remote Skills の行をダブルクリックすると、既定で workspace skill root（`skillNinja.skillsDirectory`、既定: `.github/skills`）へインストール
- Browse ビューでは `skillNinja.singleClickInstall` でシングルクリックインストールに切り替え可能
- リモート一覧の導入済みスキルはダブルクリックで `SKILL.md` を開き、プレビューのボタンも「インストール」ではなく「開く」になる
- 検索が 0 件のときは GitHub 検索とインデックス更新を提案。インデックス更新・ソース追加・GitHub 検索は中止でき、失敗には「詳細を表示」と「再試行」を付ける
- ツールバー / 検索 / プレビュー経由などでは、managed root が複数ある場合にインストール先（workspace / user-global）を選択可能
- **instruction file** 自動更新（AGENTS.md / copilot-instructions.md / CLAUDE.md）
- **テーブル形式** - 「When to Use」列付きの表形式でスキル一覧表示
- **「When to Use」自動抽出** - SKILL.md の `## When to Use` セクションから自動取得
- **使いどころ（When to Use）を編集** - 右クリックで一覧に載せる使いどころをカスタマイズ
- **アンインストール** - 行のアイコンか右クリックから実行します。Ctrl / Shift クリックで複数選ぶか、一覧の `...` の **選択してアンインストール** でまとめて実行できます。入れ直して元に戻せるスキルは確認せずごみ箱へ移し、通知に **再インストール** ボタンを出します。編集や独自の使いどころがある、配布元にない（自作、削除・改名、ソースの登録解除）、確認できないスキルは、理由を示して確認します。`skillNinja.uninstallConfirmation`（`auto` / `always` / `never`）で変更できます。リモート接続先のようにごみ箱が使えない環境では、完全に削除するため常に確認します。
- **変更されたスキルを更新** - ルート行の標準ボタン（または右クリックの **変わった分だけ更新**）か、コマンドパレットの「全管理ルートの変更されたスキルを更新」で配布元を比較します。変更なしならローカル編集・比較情報・出力ファイルを書き直しません。ローカルで編集したスキル（インストールした版と比較。消したファイルも含む）は聞いてから扱い、既定では残します。比較できないスキルは上書きしません。変更分は一時領域で検証して置き換えます。正常に更新された場合、旧コピーはバックアップとして残りません。
- **更新結果の確認** - 完了通知に成功したスキル名を最大 3 件と残件数を表示します。［詳細を表示］または出力の「Agent Skills Ninja Skill Updates」で、更新・初回同期の全件と失敗理由を確認できます。通知を閉じても出力は残ります。同名のルートは番号で区別し、パスは出力チャネルだけに表示します。
- **同梱テンプレート** - 配布元を検証済みの子スキルテンプレートは親の一部として扱い、再走査時に別登録やメタデータの自動作成を行いません。独立した管理メタデータを持つ子スキルは引き続き表示・保護します。既存の同梱子スキル内にローカルで変更・追加したファイルがある場合も更新を中止するため、内容を保護して整理してから再試行してください。
- **不正な索引データ** - 不正なローカル・共有ソース項目は「Agent Skills Ninja: Source Index」に記録します。走査範囲の設定が不正なソースを制限なしのプリセットに置き換えたり、不正なローカル索引を上書きしたりしません。変更を保存する前に対象の索引を修復するかバックアップから復元してください。
- **拡張機能アップグレード後** - `autoUpdateSkillsOnUpgrade` が `prompt` または `always` の場合、最初のワークスペースと有効なユーザー共通ルートの配布元を確認し、変更分を更新する前に確認します。比較情報のないスキルは保留し、初回同期は手動の「全管理ルートの変更されたスキルを更新」から選べます。`never` なら確認しません。確認・更新・メタデータ再抽出に失敗した場合は、原因を解消し、必要ならバックアップを復元した後、元の先頭ワークスペースで手動の「全管理ルートの変更されたスキルを更新」を成功させると、保留した再抽出も再試行します。先頭ワークスペースが変わった場合は、元に戻すまで保留分の復旧と後続のアップグレード確認を待ちます。起動時の再通知は状態ごとに 1 回です。手動コマンドは開いているすべての管理ルートを確認し、置換前に確認します。修復用の強制再インストールも引き続き利用できます。
- **失敗分を再インストール** - 更新結果の通知から、ワークスペースの失敗したスキルだけを再確認し、対象を確認してから再インストールできます。成功済みや手動復旧が必要なスキルは対象にしません。
- **再インストールの安全性** - 全スキル・ルート単位・複数選択の再インストールは、新版を取得して確かめてから現在のコピーをごみ箱へ移し、新版を置く修復用の操作です。取得に失敗した、または不完全なときは現在のコピーをそのまま残します。独自の使いどころと登録状態は引き継ぎます。対象にローカルの編集があるもの（インストール時の revision と比較。配布元にない `__pycache__` などの生成物は除く）や確認できないものがある場合は、上書きする・除いて実行する・中止するを選びます。通信やレート制限で確認できないときは、何も変更せず原因を示して中止します。まとめての操作は同時に 1 つだけ実行します。
- **配布元での名前変更と削除** - スキルのパスが移動・消失した場合は、配布元の宣言（リポジトリ直下の `skill-redirects.json`、または同梱 index の redirects）、次に `SKILL.md` の Git 改名履歴を調べ、どちらも無ければ削除として該当コミットへのリンクを示します。移動は別名インストールの提案だけで、旧コピーは残し、確認なしには導入しません。同じパスに別のスキルが入っている場合（宣言された入れ替え、または `SKILL.md` の `name` が異なる）は更新を保留し、置き換える前に確認します。アップグレード時の自動更新では確認せず現在のコピーを残します。曖昧・未検証の変更は保留します。導入が成功して表示・出力更新だけ失敗した場合はスキル出力を再生成します。不完全な導入は別途通知します。
- **索引未登録の新しいスキル** - 新名でインストールしたスキルは、ソース索引への反映前でも記録済みの配布元 revision と照合します。内容が変わらなければ変更なし、上流が変わっていれば索引の更新まで保留します。
- **初回同期と修復** - 比較情報のない既存スキルは別途同意した場合だけ初回同期します。配布元のないローカルスキルは保留ではなく「ローカルのみ（対象外）」として数え、詳細にだけ表示します。不完全・出所不明・確認失敗は保留します。従来の全件・ルート再インストールは修復用として右クリックメニューと既存コマンドに残ります。
- **source-aware な missing index 回復** - 再インストール時に index から見つからない skill が出た場合、affected source を特定できるときは全 source ではなくその source だけを更新します
- **partial failure warning** - 一括再インストール系では、selection の一部だけ成功した場合に成功件数 / 失敗件数を warning で表示します
- **ルート単位アクション** - 書き込み可能な各 skill root 行の右端に **スキル出力を再生成** を表示します。これは `AGENTS.md` / `copilot-instructions.md` / `CLAUDE.md` または `ref` モードのリンク先 catalog を再生成する操作です。さらに、remote-backed skill を 1 件以上含む root にだけ **変わった分だけ更新**（行のボタンと右クリック）と **すべて再インストール**（右クリック、そのルートだけ）を表示します
- **Resources Ninja との共有** - スキルのフォルダを書き換える間は両拡張でロックし、片方が書き換え中のスキルをもう片方が置き換えないようにします。両方がこのロックに対応した版のときに有効です
- **インストール通知** - NEW バッジ、ステータスバー表示、ツリービューで自動選択
- **フォルダを開く** - インストール済みスキルのフォルダにクイックアクセス
- **スキル状態を診断** - ツリー項目のコンテキストメニューから、登録ソース、metadata path、共存オーナー、instruction file の向き先を確認可能
- **呼び出しモード** - `disable-model-invocation: true`（手動専用、`/name`）や `user-invocable: false`（モデル専用）のスキルを、ツリー上でアイコンとラベルで区別します。モードでのビュー絞り込み、`/name` のコピー・チャットへの挿入、コンテキストメニューからのモード変更に対応。手動専用スキルは既定で生成するスキル一覧から外します（`skillNinja.explicitOnlySkillsInInstructions`）。
- **インデックス整合性チェック** - 未登録スキルを自動検出し、インデックス更新を提案

### 🔧 マルチツール対応

- ワークスペース内の AI ツールを**自動検出**（Cursor, Windsurf, Cline, Claude Code, GitHub Copilot）
- 検出されたツールに基づいて出力形式を自動選択
- 設定で手動オーバーライド可能
- 対応出力形式:
  - Markdown（AGENTS.md, CLAUDE.md, copilot-instructions.md）
  - Cursor Rules（.cursor/rules/）
  - Windsurf Rules（.windsurfrules）
  - Cline Rules（.clinerules）

### 💬 GitHub Copilot Chat 連携

- `@skill` コマンドでチャットから直接操作
- `/search`, `/install`, `/list`, `/recommend`
- プロジェクトに基づくスキル推奨

### 🤖 MCP ツール連携

- **Agent Mode** で自動的にツールとして利用可能
- **11 ツール**: `#searchSkills`, `#installSkill`, `#uninstallSkill`, `#listSkills`, `#reinstallSkills`, `#recommendSkills`, `#updateSkillIndex`, `#webSearchSkills`, `#addSkillSource`, `#removeSkillSource`, `#localizeSkill`
- 信頼度バッジ（Official / Curated / Community）
- インストール時に instruction file 自動更新

### 🌐 多言語・UI

- 日本語 / 英語 UI（自動検出 + 手動切替）
- Webview でスキルプレビュー
- プレビュー内の外部リンク、GitHub 上の相対ファイル/フォルダーリンク、見出しリンクに対応
- お気に入り機能

## 🎬 Demo

![Demo](docs/screenshots/demo.gif)

<a id="installation"></a>

## 📥 Installation

### VS Code Marketplace

```
ext install yamapan.agent-skill-ninja
```

または VS Code の拡張機能（`Ctrl+Shift+X`）で **"Agent Skills Ninja"** を検索

### 手動インストール

1. [Releases](https://github.com/aktsmm/vscode-agent-skill-ninja/releases) から `.vsix` をダウンロード
2. VS Code で `Ctrl+Shift+P` → `Extensions: Install from VSIX...`
3. ダウンロードした `.vsix` を選択

## 🧩 Companion Extension

- [Agent Resources Ninja](https://marketplace.visualstudio.com/items?itemName=yamapan.agent-resources-ninja) - スキルに加えて agent、prompt、instruction、hook、MCP config resource などもまとめて管理できる companion 拡張です。
- GitHub: https://github.com/aktsmm/vscode-agent-resources-ninja

## 📚 Included Skill Sources

プリセットインデックスには、公式・キュレーション・コミュニティの各ソースが初期状態で含まれます。

| Source                                                                                                                        | Type      | 説明                               |
| ----------------------------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------- |
| [anthropics/skills](https://github.com/anthropics/skills)                                                                     | Official  | Anthropic 公式 Claude Skills       |
| [openai/skills](https://github.com/openai/skills)                                                                             | Official  | OpenAI 公式 Codex Skills (1.7k+)   |
| [google/skills](https://github.com/google/skills)                                                                             | Official  | Google 公式プロダクト Skills       |
| [github/awesome-copilot](https://github.com/github/awesome-copilot)                                                           | Official  | GitHub 公式 Copilot リソース       |
| [MicrosoftDocs/Agent-Skills](https://github.com/MicrosoftDocs/Agent-Skills)                                                   | Official  | Microsoft 公式 Azure Agent Skills  |
| [ComposioHQ/awesome-claude-skills](https://github.com/ComposioHQ/awesome-claude-skills)                                       | Curated   | Claude Skills キュレーションリスト |
| [obra/superpowers](https://github.com/obra/superpowers)                                                                       | Community | 高品質スキル・エージェント集       |
| [muratcankoylan/Agent-Skills-for-Context-Engineering](https://github.com/muratcankoylan/Agent-Skills-for-Context-Engineering) | Community | Context Engineering スキル (5k+)   |
| [danielmiessler/LifeOS](https://github.com/danielmiessler/LifeOS)                                                             | Community | LifeOS Skills - PAI 後継スキル集   |
| [EveryInc/compound-engineering-plugin](https://github.com/EveryInc/compound-engineering-plugin)                               | Community | Compound Engineering (3.5k+)       |
| [Wirasm/prp](https://github.com/Wirasm/prp)                                                                                   | Community | PRP (Prompt Recipe Patterns)       |
| [qdhenry/Claude-Command-Suite](https://github.com/qdhenry/Claude-Command-Suite)                                               | Community | Claude コマンド・スキル集          |
| [Yeachan-Heo/oh-my-codex](https://github.com/Yeachan-Heo/oh-my-codex)                                                         | Community | OMX Codex ワークフロースキル       |

> `Update Index` コマンドで、これらのソースから最新のスキルとメタデータを再取得できます

<a id="usage"></a>

## 🥷 Usage

### サイドバーから操作

1. アクティビティバーの **螺旋手裏剣アイコン** をクリック
2. **ワークスペーススキル** - workspace managed skills を skill root ごとに表示

- **ワークスペース スキル**: `skillNinja.skillsDirectory`（既定: `.github/skills`）と `skillNinja.additionalSkillRoots` 配下の managed skills。各行はフォルダのパス（例: `.agents/skills`）をラベルにし、その後ろに件数を表示します
- 標準フォルダ（`.github/skills`、`.agents/skills`、`.claude/skills`）に `SKILL.md` があれば、設定していなくても自動で一覧に表示し、インストール先の選択にも出ます。生成されるスキル一覧への出力と `.gitignore` の管理は行わず、シンボリックリンクのフォルダは検出しません。管理したいフォルダは `skillNinja.additionalSkillRoots` に追加し、検出を止めるには `skillNinja.autoDetectWorkspaceSkillRoots` を使います
- 新しくインストールしたスキル（一時的なバッジ）
- ツールバー: スキル出力 / スキル出力を再生成 / 新規作成 / ビューを更新 / 設定（先頭に **インストール済みスキルを検索** ボタン）
- 書き込み可能な各 root 行の右端にも **スキル出力を再生成** が表示され、remote-backed skill を 1 件以上含む root にだけ **変わった分だけ更新** が表示されます- remote-backed skill が上流から消えている場合、再インストール flow から「今後確認しない」に設定でき、一括操作をブロックし続けないようにできます
- 起動時の「インデックスに見つからない」警告は、フォルダをまたいでスキルごとに一度だけ出します。上流で削除・改名されたものはそう伝え、更新で見つけられる場合にだけ **インデックス更新** を提案します
- workspace view の **スキル出力** は全 root の QuickPick を出さず、workspace root をそのまま開きます
- `ref` モードでは **スキル出力** がリンク先 catalog を開き、`full` / `compact` / `legacy` では instruction file 自体を開きます
- 空状態: 検索 / 新規作成 / スキル出力を開く
- workspace root のスキルフォルダ / ファイルを開けます
- 別のスキルのフォルダの中にあるスキル（`SKILL.md` の下にさらに `SKILL.md`）は、Installed / User / Global ビューで親スキルの子として表示し、親からの相対パスを示します。親経由で読まれるため「未登録」とは表示せず、登録 / 登録解除も出さず、生成するスキル一覧にも載せません

3. **ユーザー / グローバル スキル** - personal skills は skill root ごと、インストール済み拡張機能の読み取り専用スキルと Built-in Skills は別セクションで表示

- **ユーザー / グローバル スキル**: 標準の personal roots（`~/.copilot/skills`, `~/.claude/skills`, `~/.agents/skills`）と VS Code の Agent Skill Locations から見つかった managed skills
- **インストール済み拡張機能**: インストール済み VS Code 拡張に同梱された skill folder から見つかった読み取り専用スキル。拡張ごと、その下に variant/root ごとに表示します
- **Built-in Skills**: Copilot / VS Code 同梱 skills を読み取り専用で表示するグループ。GitHub Copilot Chat、GitHub Copilot CLI、VS Code などの provider/origin で先にまとめ、その配下に Prompts、Skills、Package (Universal) などの variant/root を表示します。既定で表示され、設定から非表示にもできます
- ルートノードは短い home / product 名で表示し、件数とフルパスは description / tooltip 側に寄せます
- ツールバー: スキル出力 / スキル出力を再生成 / 新規作成 / ビューを更新 / 設定（先頭に **インストール済みスキルを検索** ボタン）。ビューの絞り込みに関係なくすべてのインストール済みスキル（ワークスペース、ユーザー / グローバル、拡張機能、表示中の Built-in）を名前・説明・ソースで探し、置き場所を示して `SKILL.md` を開くかプレビューします
- 書き込み可能な各 root 行の右端にも **スキル出力を再生成** が表示され、remote-backed skill を 1 件以上含む root にだけ **変わった分だけ更新** が表示されます。これで GitHub Copilot Home / Claude Home / Global Agent Home などをコマンドパレットなしで更新できます
- `source: unknown` かつ `remotePath` が無い legacy skill は個別 lookup 候補としてだけ扱い、それ単体で一括再インストール導線を表示しないようにします
- user/global view の **スキル出力** は全 root の QuickPick を出さず、既定の user/global root をそのまま開きます
  既定優先順は VS Code ユーザーカスタマイズ、Copilot home、Claude home、最後に global agent home です
- `ref` モードでは **スキル出力** がリンク先 catalog を開き、`full` / `compact` / `legacy` では instruction file 自体を開きます
- 空状態: 新規作成 / 設定 / スキル出力を開く
- どの user/global root でもスキルフォルダ / ファイルを開けます

4. **Remote Skills** - ソース別にスキルを閲覧
   - **お気に入り** セクションが最上部に表示
   - ソース順: Official → Curated → Community
   - インストール済みは緑アイコンで表示

- 行のダブルクリックで既定の workspace root にインストール。ルートを選びたい場合は inline の Install を利用

- ツールバー: 検索 / Web Search / インデックス更新 / ソース追加 / 新規作成 / 設定
- ソース追加では、リポジトリ root URL だけでなく GitHub 上のフォルダ / ファイル URL も受け付けます。保存時には自動でリポジトリ root を解決します。
- Private source repository は、その repository の contents を読める GitHub 認証がある場合に追加できます。

### アイコン凡例

| アイコン       | 意味                                               |
| -------------- | -------------------------------------------------- |
| check (緑)     | インストール済みスキル                             |
| NEW badge      | 最近インストール（一時的なバッジ）                 |
| star-full (黄) | お気に入りセクション                               |
| verified (青)  | 公式ソース（Anthropic, OpenAI, GitHub, Microsoft） |
| star (黄)      | キュレーション awesome-list                        |
| repo           | コミュニティリポジトリ                             |
| warning (赤)   | 内容が不完全なスキル（再インストールで復旧）       |

### コマンドパレット

| コマンド                                                            | 説明                                                                                                                          |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Agent Skills Ninja: スキルを検索`                                  | スキルを検索してインストール                                                                                                  |
| `Agent Skills Ninja: インストール済みスキルを検索`                  | すべての場所のインストール済みスキルを検索し（両方のビューの検索ボタンからも可）、`SKILL.md` を開くかプレビュー               |
| `Agent Skills Ninja: インデックスを更新`                            | 全ソースからインデックスを更新                                                                                                |
| `Agent Skills Ninja: GitHub で検索`                                 | GitHub でスキルを検索                                                                                                         |
| `Agent Skills Ninja: ソースリポジトリを追加`                        | 新しいソースリポジトリを追加                                                                                                  |
| `Agent Skills Ninja: ソースリポジトリを削除`                        | ソースリポジトリを削除                                                                                                        |
| `Agent Skills Ninja: スキルをアンインストール`                      | スキルをアンインストール                                                                                                      |
| `Agent Skills Ninja: インストール済みスキルを表示`                  | インストール済みスキルを表示                                                                                                  |
| `Agent Skills Ninja: お気に入りを表示`                              | お気に入りに入れたスキルだけを表示                                                                                            |
| `Agent Skills Ninja: 新規スキル作成`                                | 新規ワークスペーススキルを作成                                                                                                |
| `Agent Skills Ninja: 全スキルを再インストール`                      | 全スキルを最新ソースから再インストール                                                                                        |
| `Agent Skills Ninja: 不完全なスキルを修復`                          | 不完全 / 一部未取得と記録されたスキルだけを入れ直す                                                                           |
| `Agent Skills Ninja: すべてのスキルをアンインストール`              | すべてアンインストール（常に確認）                                                                                            |
| `Agent Skills Ninja: 選択してアンインストール`                      | スキルを選んでアンインストール（インストール済みビューの `...` からも）                                                       |
| `Agent Skills Ninja: 選択したスキルを再インストール`                | スキルを選んで再インストール                                                                                                  |
| `Agent Skills Ninja: スキル出力を開く`                              | managed root を選んで、`ref` ではリンク先 catalog、それ以外では instruction file を開く                                       |
| `Agent Skills Ninja: スキル出力を再生成`                            | 選択した root のスキル出力ファイルを手動で再生成 (`AGENTS.md` / `copilot-instructions.md` / `CLAUDE.md` または `ref` catalog) |
| `Agent Skills Ninja: 孤児マーカーブロックを掃除`                    | 出力先に残った skill-ninja / resource-ninja / agent-ninja のマーカーブロックを削除する                                        |
| `Agent Skills Ninja: 中断したソース更新を再開`                      | GitHub のレート制限や 1 回あたりの更新上限で持ち越した source 更新を再開する                                                  |
| `Agent Skills Ninja: 保存・設定済み GitHub トークンをクリア`        | SecretStorage と `settings.json` の GitHub token を削除し、ほかの認証元で再試行できるようにする                              |
| `Agent Skills Ninja: スキル状態を診断`                              | token 値を表示せず、スキルの登録状態と現在の GitHub token source を表示する                                                   |
| `Agent Skills Ninja: 共存ステータスを表示`                          | Agent Resources Ninja との共存モードと、現在どちらが出力先を書いているかを表示する                                            |
| `Agent Skills Ninja: 共存オーナーを再評価`                          | 共存オーナーの判定をやり直す（sibling を入れた / 外した直後に使う）                                                           |
| `Agent Skills Ninja: 出力ターゲットを設定`                          | どの出力先にスキル一覧を書くかを選び、出力先ごとに形式を上書きする                                                            |
| `Agent Skills Ninja: ワークスペースのスキル出力を開く`              | ワークスペースのスキル出力を直接開く                                                                                          |
| `Agent Skills Ninja: ユーザー / グローバルのスキル出力を開く`       | ユーザー / グローバルのスキル出力を直接開く                                                                                   |
| `Agent Skills Ninja: Built-in Skills を表示`                        | 読み取り専用の built-in スキルをツリーに表示する                                                                              |
| `Agent Skills Ninja: スキルの絞り込みと並べ替え`                    | Installed と User/Global ビューを、呼び出しモード（自動 / 手動専用 / モデル専用）で絞り込み、名前順・呼び出しモード順に並べ替える |
| `Agent Skills Ninja: リモートスキルの絞り込みと並べ替え`            | リモートスキル ビューを呼び出しモードで絞り込み、名前順・スター数順に並べ替える                                               |
| `Agent Skills Ninja: 複数のスキルをインストール`                    | チェックボックス付きのピッカーで複数のスキルを選んでまとめてインストールする（Browse の絞り込み・並べ替えを反映、インストール済みは選べない） |
| `Agent Skills Ninja: 設定を開く`                                    | この拡張の設定を開く                                                                                                          |
| `Agent Skills Ninja: 初期化`                                        | この拡張の設定を既定値へ戻す                                                                                                  |
| `Agent Skills Ninja: バグを報告`                                    | 内容を埋めた GitHub issue を開く                                                                                              |

### 行の操作

ツリーの行のアイコンか右クリックから実行する。行の指定が必要な操作は、コマンドパレットには出さない。

| 操作                   | 対象                       |
| ---------------------- | -------------------------- |
| アンインストール       | 導入済みスキルの行（複数選択可） |
| スキルフォルダを開く   | 導入済みスキルの行         |
| スキルをインストール   | リモートスキルの行         |
| バンドルをインストール | バンドルの行               |
| 選択したスキルをインストール | Ctrl / Shift + クリックで選んだ複数のリモートスキルの行 |
| このソースの表示中のスキルをすべてインストール | ソースの行（Browse の絞り込みに一致するスキルだけ） |
| スキルを再インストール | 導入済みスキルの行         |
| スキルをプレビュー     | リモートスキルの行         |
| SKILL.md を開く        | 導入済みスキルの行         |
| 使いどころを編集       | 導入済みスキルの行         |
| お気に入りを切り替え   | リモートスキルの行         |
| GitHub で開く          | スキル / ソースの行        |
| URLをコピー            | スキル / ソースの行        |
| パスをコピー           | 導入済みスキル / root の行 |
| ターミナルで開く       | 導入済みスキル / root の行 |
| スラッシュコマンドをコピー | 導入済みスキルの行     |
| チャットにスラッシュコマンドを挿入 | 導入済みスキルの行 |

**スキルを再インストール**は、ローカル編集を上書きする前に確認し、新版を準備してから選択したフォルダーを置き換えます。未保存の編集や処理中の変更を検出した場合は中止します。置き換えに失敗して安全に復元できない場合は旧版を保持し、**詳細を表示**から保存先を確認できます。
| 呼び出しモードを変更... | 書き込み可能な導入済みスキルの行 |

ビュータイトルの **スキルの絞り込みと並べ替え**（Installed / User/Global）と **リモートスキルの絞り込みと並べ替え**（Browse）で、呼び出しモード（すべて / 自動 / 手動専用 / モデル専用）による絞り込みと並び順（Installed 系は 既定 / 名前順 / 呼び出しモード順、Browse は 既定 / 名前順 / スター数順）を 1 つのピッカーから変えられます。選ぶとすぐ反映され、絞り込みや並べ替え中はアイコンが塗りつぶしになりツリー上部にメッセージが出ます。選択は同じ VS Code プロファイル内でワークスペースをまたいで記憶されます。Browse は別に記憶され、設定の同期は使いません。

Browse は、インデックス更新時に各スキルの SKILL.md から `disable-model-invocation` / `user-invocable` / `argument-hint` / `context` を読み取ります。手動専用・モデル専用のスキルは専用アイコンとラベルで区別され、ツールチップに `/name <argument-hint>` の使い方が出ます。自分で追加したソースは **インデックス更新** で呼び出しモードが入ります（同梱インデックスには入っています）。インデックスに情報がない間は、Browse の絞り込みで空のツリーではなくその旨を案内します。スキル検索結果とプレビューにも呼び出しモードを表示し、プレビューには `/name <argument-hint>` の使い方も出ます。

**複数のスキルをまとめてインストール**する入口は 3 つあります。どれも、進捗とキャンセル、インストール先の選択（全件で 1 回）、最後のまとめ表示は共通です。

- Browse で Ctrl / Shift + クリックで複数のスキルの行を選び、右クリックの **選択したスキルをインストール**。
- **複数のスキルをインストール**（Browse タイトルのクラウドダウンロードのアイコン）。チェックボックス付きのピッカーが開き、Browse の絞り込み・並べ替えを反映します。インストール済みは表示されますが選べません。
- ソースを右クリックして **このソースの表示中のスキルをすべてインストール**。絞り込み中は一致するスキルだけが対象で、件数を確認してから実行します。

インストール済み、重複、インストール先のフォルダが、選んだインストール先にあるインストール済みのスキルや、同じ一括内の別のスキルと重なるものは除外し、まとめに件数を表示します。フォルダ名は小文字化して空白や記号をハイフンにした名前で決まるため、`Code Review`・`code-review`・`code.review` は同じフォルダになり、上書きし合います。

`skillNinja.singleClickInstall` が有効だと、行をクリックした時点でインストールが始まるため、クリックで複数選択を始められません。その場合は、ピッカーかソース行の入口を使ってください。

### ワークスペーススキルフォルダの選択

設定の **Skills Directory Preset**（`skillNinja.skillsDirectoryPreset`）のドロップダウンから、利用ツール向けのフォルダを選べます。任意のパスを使うときは `custom`（既定）のまま `skillNinja.skillsDirectory` に入力します。

| プリセット | フォルダ          | 読み込むツール                              |
| ---------- | ----------------- | ------------------------------------------- |
| `custom`   | `skillsDirectory` | 設定したパス（既定 `.github/skills`）       |
| `github`   | `.github/skills`  | GitHub Copilot、VS Code                     |
| `claude`   | `.claude/skills`  | Claude Code、VS Code                        |
| `agents`   | `.agents/skills`  | Codex、VS Code                              |

プリセットを切り替えても、インストール済みのスキルは移動せず、元のフォルダは一覧に表示されなくなります（ファイルは残ります）。引き続き表示したい場合は `skillNinja.additionalSkillRoots` にそのフォルダを追加してください。そのワークスペースフォルダで生成されるスキルカタログは、`skillNinja.refCatalogPath` を自分で設定していない限りプリセットに追従します。ユーザー単位の場所（`~/.copilot`、`~/.claude`、`~/.agents`）は影響を受けません。

### 出力ターゲット

スキル一覧は、スキルを持つ全ての場所に書かれます。ワークスペースと、個人 root の `~/.copilot`、`~/.claude`、`~/.agents` です。`Agent Skills Ninja: 出力ターゲットを設定` を実行すると、各出力先と実際のファイルパスがチェックリストで見え、個別に OFF にしたり形式を変えたりできます。

チェックを外すと、その出力先の管理ブロックと、この拡張が生成した catalog が削除されます。自分で書いた本文は残ります。

OFF にする前に、どの root をどのツールが読むかを知っておくと安全です。

| 個人 root           | VS Code | GitHub Copilot CLI |
| ------------------- | ------- | ------------------ |
| `~/.copilot/skills` | 読む    | 読む               |
| `~/.claude/skills`  | 読む    | 読まない           |
| `~/.agents/skills`  | 読む    | 読まない           |

VS Code が全チャットリクエストへ注入するファイルにはチェックリスト上で印が付くので、そこを `ref` のままにして同じ表を二重に読ませないようにできます。

### クイックスタート

```
1. Ctrl+Shift+P → "Agent Skills Ninja: スキルを検索"
2. キーワードを入力（例: "pdf", "azure", "git"）
3. スキルを選択 → アクションを選択（インストール / プレビュー / お気に入りに追加 / GitHub で開く）
4. 完了！instruction file に自動登録されます
```

### 検索のコツ 💡

| 例                 | 効果                               |
| ------------------ | ---------------------------------- |
| `azure`            | キーワード検索                     |
| `azure devops`     | 複数キーワード、関連度でランキング |
| `username keyword` | 最初の語をユーザー名として検索     |
| `user:anthropics`  | 明示的にユーザー指定               |
| `repo:owner/repo`  | リポジトリ指定                     |

> 結果が 0 件の場合、キーワードを減らして自動リトライします。

<a id="copilot-chat"></a>

## 💬 Copilot Chat

GitHub Copilot Chat から `@skill` でスキル操作が可能です：

```
@skill /search MCP server      # スキル検索
@skill /install github-mcp     # スキルインストール
@skill /list                   # インストール済み一覧
@skill /recommend              # プロジェクトに基づく推奨
@skill what tools for Python?  # 自然言語で検索
```

### コマンド一覧

| コマンド          | 説明                       |
| ----------------- | -------------------------- |
| `/search <query>` | キーワードでスキル検索     |
| `/install <name>` | 名前が完全一致するスキルをインストール |
| `/list`           | インストール済みスキル一覧 |
| `/recommend`      | ワークスペースに基づく推奨 |

> 検索結果にはインストールボタンが付いており、直接インストールできます。`/install` は完全一致が 1 件のときだけ導入し、部分一致や同名が複数の場合はボタンを表示します。ローカル編集のあるインストール済みスキルはチャットからは上書きしません

## 🤖 MCP Tools (Agent Mode)

GitHub Copilot の **Agent Mode** では、自動的に MCP ツールとして利用されます。

### ツール一覧

| Tool Reference       | 説明                       |
| -------------------- | -------------------------- |
| `#searchSkills`      | キーワードでスキル検索     |
| `#installSkill`      | スキルをインストール       |
| `#uninstallSkill`    | スキルをアンインストール   |
| `#listSkills`        | インストール済みスキル一覧（Entry ID・ルート・source・revision 付き） |
| `#reinstallSkills`   | 既存スキルをプレビューしてから取得元で再インストール（`.skill-meta.json` / revision を更新） |
| `#recommendSkills`   | プロジェクトに合った推奨   |
| `#updateSkillIndex`  | スキルインデックスを更新   |
| `#webSearchSkills`   | GitHub でスキルを Web 検索 |
| `#addSkillSource`    | 新しいスキルソースを追加   |
| `#removeSkillSource` | スキルソースを削除         |
| `#localizeSkill`     | スキル説明をローカライズ   |

`description` は配布元に合わせます。インデックスを更新すると配布元の説明に置き換わります（`#localizeSkill` で書いた英語の説明も同じ）。`description_ja` は保持します。保存済みの古い説明は、**インデックスを更新** を 1 回実行すると直ります。

### 使用例

```
💬 "Azure 関連のスキルを探して"
   → 自動的に #searchSkills が呼び出され、結果を表示

💬 "bicep-mcp スキルをインストールして"
   → #installSkill でインストール、instruction file 自動更新

💬 "GitHub で MCP サーバーを検索して"
   → #webSearchSkills で GitHub リポジトリを検索

💬 "このプロジェクトにおすすめのスキルは？"
   → #recommendSkills でワークスペースを分析して推奨

💬 "Copilot ホームと Codex ホームのスキルを一覧して"
   → #listSkills が Entry ID・ルート（名称 + 実パス）・source・revision・出所を表示

💬 "Copilot ホームの自分のスキルを自分のリポジトリから入れ直して"
   → #reinstallSkills がまずプレビュー（読み取りのみ）: 実行できるもの、保留と理由、
     メタデータのないスキルの候補を表示。承認した計画だけを実行
```

編集したファイルの内容を確認する場合は、`#reinstallSkills` に差分表示を依頼できます。
プレビューの `planId` と同じ対象、1 件の `entryId`・相対ファイルパスを指定します。
確認後、そのファイルと固定された取得元の内容の一部がチャットモデルに送られるため、
開示したくない情報が含まれる場合は承認しないでください。バイナリや不明な形式は
バイト単位で比較し、テキスト差分は表示しません。取得元サイズは GitHub が返した場合に表示します。
ファイル比較結果はスキルごとにページ分けされます。続きは表示された `detailsOffset` を指定してプレビューしてください。

### 特徴

- **信頼度バッジ**: Official / Curated / Community を表示
- **おすすめスキル**: 検索結果から最適なスキルを推奨
- **インデックス更新情報**: 最終更新日と古い場合の警告
- **設定連動**: `autoUpdateInstruction` / `skillsDirectory` を尊重
- **トークン効率**: MCP ツール経由で操作することで、会話コンテキストを節約

### MCP ツールを無効化

MCP ツールが不要な場合は、GitHub Copilot Chat のツール一覧からオフにできます：

1. Copilot Chat パネル → Settings → Tools
2. 「Agent Skills Ninja」のツールをトグルオフ

<a id="settings"></a>

## ⚙️ Settings

| 順序 | Setting                                   | Default                    | Description                                                                                                |
| :--: | ----------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
|  1   | `skillNinja.autoUpdateInstruction`        | `true`                     | **インストール時に instruction file を自動更新**。非推奨: 無効にすると凍結ではなく管理ブロックを削除します |
|  2   | `skillNinja.instructionFile`              | `AGENTS.md`                | スキルを登録するファイル形式 _(要: Auto Update)_                                                           |
|  3   | `skillNinja.customInstructionPath`        | `""`                       | カスタムパス _(instructionFile が 'custom' の時のみ)_                                                      |
|  4   | `skillNinja.skillsDirectoryPreset`        | `custom`                   | 利用ツール向けの標準ワークスペーススキルフォルダ（`custom` / `github` / `claude` / `agents`）。`custom` は `skillsDirectory` を使用 |
|  5   | `skillNinja.skillsDirectory`              | `.github/skills`           | ワークスペーススキルをインストール・管理する primary ディレクトリ _(プリセットが `custom` のときのみ)_                                          |
|  6   | `skillNinja.additionalSkillRoots`         | `[]`                       | 追加の workspace skill root。例: `copilot-skills/skills`                                                   |
|  7   | `skillNinja.useVsCodeAgentSkillLocations` | `true`                     | 標準 personal root と追加の user/global skill root を検出して管理する                                      |
|  8   | `skillNinja.showBuiltInSkills`            | `true`                     | 読み取り専用の Built-in Skills を表示する                                                                  |
|  9   | `skillNinja.outputFormat`                 | `ref`                      | 出力形式（ref / full / compact / legacy）                                                                  |
|  10  | `skillNinja.refCatalogPath`               | `.github/skills/README.md` | `ref` 形式で使う catalog file path                                                                         |
|  11  | `skillNinja.refCatalogFormat`             | `full`                     | `outputFormat` が `ref` のときの catalog 詳細形式                                                          |
|  12  | `skillNinja.outputTargets`                | _(未設定)_                 | 出力先ごとの ON/OFF と形式の上書き。未設定なら検出した全出力先へ書き、明示的な `[]` はどこにも書かない     |
|  13  | `skillNinja.autoUpdateSkillsOnUpgrade`    | `prompt`                   | 拡張機能アップグレード後に差分を確認し、置換前に確認                                                       |
|  14  | `skillNinja.staleSourceIndexUpdateMode`   | `prompt`                   | 30 日以上古い source index を起動時に更新（`always` / `prompt` / `never`）                                 |
|  15  | `skillNinja.githubToken`                  | `""`                       | 互換用 GitHub Token 設定（ユーザー設定のみ）。設定時は SecretStorage にコピーして利用                      |
|  16  | `skillNinja.singleClickInstall`           | `false`                    | リモートスキルをシングルクリックでインストール                                                             |
|  16  | `skillNinja.uninstallConfirmation`        | `auto`                     | アンインストール前の確認（`auto` / `always` / `never`）                                                    |
|  17  | `skillNinja.coexistenceMode`              | `auto`                     | Agent Resources Ninja との共存モード（`auto` / `independent`）                                             |
|  18  | `skillNinja.useSharedSourcesManifest`     | `false`                    | `~/.agent-ninja/sources.json` 経由で Agent Resources Ninja と source list SSOT を共有                      |
|  19  | `skillNinja.language`                     | `auto`                     | UI 言語（auto / en / ja）                                                                                  |
|  20  | `skillNinja.explicitOnlySkillsInInstructions` | `exclude`              | 手動専用スキル（`disable-model-invocation: true`）を生成するスキル一覧にどう載せるか（`exclude` / `separate` / `include`） |
|  21  | `skillNinja.autoManageGitignore`          | `true`                     | 保存先直下の .gitignore を自動管理。ワークスペース・フォルダ設定でレポごとに上書き可能                     |
|  22  | `skillNinja.includeCodexHome`             | `true`                     | Codex のスキル（`~/.codex/skills`）も管理する（中身があるときだけ表示。instruction ファイルは書き込まない） |
|  23  | `skillNinja.autoDetectWorkspaceSkillRoots` | `true`                    | `.github/skills`、`.agents/skills`、`.claude/skills` にスキルがあれば、未設定でも一覧に表示する（表示とインストール先の選択のみ。生成されるスキル一覧と `.gitignore` は管理しない） |

> 設定画面では上記の順序で表示されます

### Gitignore の自動管理

`skillNinja.autoManageGitignore` は既定で `true` です。インストール・更新・アンインストール・ローカル登録・ビュー更新時に、ワークスペースのスキル保存先直下の `.gitignore`（通常は `.github/skills/.gitignore`）へ Agent Skills Ninja の専用ブロックを同期します。起動だけでは作成しません。外部スキルはフォルダ単位で除外し、自作スキルは管理用 `.skill-meta.json` だけを除外します。出自不明のスキルや、自作スキルを含む外部スキルの親フォルダは丸ごと除外しません。

ユーザー設定で全体の既定を変更し、レポの `.vscode/settings.json` でそのプロジェクトだけ上書きできます。マルチルートでは保存先ごとのフォルダ設定を優先します。`false` にすると Skills Ninja のブロックだけを除去し、既存ルールと Resources Ninja のブロックは残します。追跡済みファイルは追跡されたままで、`git rm --cached` は行いません。生成した `.gitignore` 自体は Git 管理できます。user/global 保存先、ワークスペース外、保存先がワークスペース直下そのものの場合は変更しません。

共存する Ninja 拡張は `.gitignore.agent-ninja.lock` をファイルの隣で共通利用し、ロック取得後に最新内容を読み、自分が取得したロックだけを解放する契約です。ロック競合、読み取り不能・不正なメタデータ、壊れた管理ブロック、未保存の `.gitignore` がある場合は既存ルールを保持して同期を見送ります。解消後にビュー更新で再試行できます。同期を見送ったときの警告には原因と対象フォルダーが表示され、ロック問題では「ロックを表示」（ロックは自動削除しません）を、そのフォルダーで自動管理がオンの間は「自動管理をオフ」を選べます。異常終了で残ったロックは自動削除せず、稼働中の writer がないことを確認してから削除します。Gitignore は、既定の検索フィルターなど Git の除外ルールを尊重するツールにも影響します。

`skillsDirectory` と `additionalSkillRoots` もワークスペース・フォルダ単位で上書きできます。保存先設定または `autoManageGitignore` の変更時に現在の保存先へ同期し、過去の保存先からは Skills Ninja のブロックだけを除去します。除去に失敗した保存先は次のビュー更新まで在庫に保持します。在庫は VS Code のローカルワークスペース状態であり、レポ内にファイルを作りません。現在開いているワークスペース外の保存先には書き込みません。

在庫の記録・除去・保存は一つのキューで直列化します。遅い保存が新しい一覧を上書きせず、連続した設定変更の途中で書き込んだ保存先も除去対象として保持します。除去通知で消したブロックを再登録しません。在庫保存の失敗はビュー更新で再試行できます。VS Code を閉じている間に設定を変更した場合は、再起動後のビュー更新で復元した在庫と同期してください。再起動だけでは `.gitignore` を作成しません。

隠しフォルダ内の自作スキルやシンボリックリンクがある親は丸ごと除外しません。排他的に作成した一時ファイルへ書き込み・フラッシュ後、書き込み先と未保存エディター（別名パスも含む）を再確認して置換するため、書き込み・置換失敗時は元ファイルを保持します。両拡張のマーカー欠損・重複・入れ子は更新を止めます。共通ロックを守る Ninja writer 間で排他しますが、ロックを無視する他プロセスまで排他する契約ではありません。同期失敗はインストール結果とは別の警告と **詳細** で案内し、固定の理由コードを **Agent Skills Ninja: Skill State** に記録します。同期失敗だけでスキルのインストール成功を失敗扱いにはしません。

公開前の実画面確認: 隔離した Extension Development Host で使い捨ての2フォルダを開き、外部スキルのインストールと自作スキルの登録後に Git 状態を確認します。片方だけ OFF にし、保存先変更後に旧ブロックが消えることを確認してください。`.gitignore` を未保存にしてビュー更新し、別警告・詳細表示を確認後、保存・再更新で回復を確認します。この検証には実際のスキル保存先・ホーム・個人データを使いません。

### ソースインデックス更新の挙動

`skillNinja.staleSourceIndexUpdateMode` による更新では、既存インデックスを壊さないための保護が働きます。

- **1 回の実行で最大 5 ソースまで。** 古いものから順に処理し、残りは次回以降へ回します。1 回の起動で GitHub のレート制限を使い切らないための上限です。繰り越したソースは `Agent Skills Ninja: Source Index` 出力チャネルに記録されます。次の起動で通知なしに続きを更新し、設定が `never` のときは再開しません（手動の再開コマンドは使えます）。
- **別ウィンドウの変更を消しません。** 保存前に最新のインデックスを読み直し、今回変えたソースだけを差し替えて、原子的に書き込みます。走査中に削除したソースは戻りません。
- **取得結果が 0 件でも既存スキルを消しません。** 既存のスキルを保持し、その更新は失敗として扱います。
- **再試行しても成功しないソースは 1 回だけ通知します。** 取得結果が 0 件、リポジトリやブランチへ到達できない（削除・private 化・ブランチ変更）、URL の参照先が別リポジトリに変わった、のいずれかでは、起動のたびではなく同じ原因につき 1 回だけ警告し、自動更新の再試行は 7 日に 1 回に抑えます。警告には「詳細を表示」「URL を開く」「今後スキップ」（ソースを手動で更新して成功するまで自動更新を止める）「削除」を表示します。同梱 index の `retiredSources` に載っているプリセット（例: `openai-codex`）は、マージ時に取り除かれます。通信エラー、レート制限、`SKILL.md` を読み取れなかった場合など、一時的な可能性がある失敗は従来どおり警告します。
- **リネームされたリポジトリには自動で追従します。** GitHub から canonical な `owner/repo` を解決し、ソース URL を書き戻します。
- **URL の参照先が別リポジトリに変わった場合は更新しません。** GitHub から数値リポジトリ ID を取得できた時点で記録し、以降変化したらスキップします。意図した変更なら、そのソースを削除してから追加し直してください。

互換用設定: `skillNinja.includeLocalSkills` は非推奨です。ワークスペーススキルは `skillNinja.skillsDirectory` と `skillNinja.additionalSkillRoots` 配下を管理対象にし、personal root と追加の user/global root は `skillNinja.useVsCodeAgentSkillLocations` から検出します。設定された location では `${workspaceFolder}`, `${userHome}`, `${env:APPDATA}`, `%APPDATA%` を使えます。Built-in Skills は `skillNinja.showBuiltInSkills` で制御され、既定で表示されます。

### インストール失敗時の挙動

インストール、残骸の検出、削除のいずれも、実際に起きたことを報告します。

- **プレースホルダーだけのインストールは失敗扱いです。** 生成テンプレートしか書けなかった場合はインストールを失敗とし、`.skill-meta.json` に不完全であることを記録します。単体インストールでは 再インストール / 削除 / バグ報告 を提示し、再インストールは初回のみ表示されます。
- **一括操作では個別ダイアログを出しません。** すべて再インストール、root 単位の再インストール、複数選択の再インストール、bundle インストールでは skill ごとのダイアログを出さず、最後のサマリで失敗件数を報告します。
- **修復でも編集は残します。** 不完全と記録されたコピーが書いた後に変わっている、または確認できない（以前の版で入れた）場合、「不完全なスキルを修復」と「再インストール」の再試行は置き換える前に確認し、既定は残す側です。
- **レート制限と一時的なネットワーク失敗は再試行します。** 共通のバックオフ層は `429`, `502`, `503`, `504` と、`Retry-After` または `x-ratelimit-remaining` が `0` のときの `x-ratelimit-reset` を取得できるレート制限 `403` を合計最大 3 回まで再試行します。待機が 20 秒を超える場合は再試行しません。それ以外の `401`, `403`, `404` は従来の認証フォールバックへ流れますが、レート制限を受けた時点で認証情報の切り替えは止めます。一括操作で制限が続く場合は残りのインストールと自動再試行を停止するため、制限がリセットされてから再実行してください。一括インストールと更新確認は、枠を使い切る前（GitHub が返す残り回数が上限の 1% 以下、最低 10 回）にも止まり、同じトークンを使う他のツールの分を残します。確認が済んでいないスキルは「制限のリセット待ち」として表示します。解決済みの commit からスキルをインストールするときは、フォルダごとに Contents API を呼ぶ代わりにリポジトリ tree からファイル一覧を作ります。`Skill State` には `GitHub API Usage`（エンドポイント別の呼び出し数、raw ダウンロード数、GitHub が最後に返した残り回数）を表示します。
- **organization が SAML SSO で拒否した認証情報は、その owner に対して外します。** owner と認証情報の組をセッション中は覚えておき、以降のリクエストを匿名で送るため、public なソースは失敗せず更新を続けられます。他の保存済み認証情報は従来どおり試し、ブロック済みと分かっている認証情報で同じ匿名リクエストを繰り返さず、報告する理由も「最後に試した結果」ではなく最も根本原因に近い `401` / `403` になります。その後で匿名の上限（60 回/時）に達した場合も、失敗の通知に organization 名を示し、「SSO を認可」「今すぐ再試行」「詳細を表示」を出します。持ち越すのはその organization の配布元だけで（それぞれの再試行時刻を記録し、VS Code を開いたままでも再試行します）、ほかの更新は続けます。classic PAT では「SSO を認可」が GitHub の認可用 URL（`X-GitHub-SSO` ヘッダーの短命な `authorization_request` を含む）を開きます。この URL はメモリ内に最長 1 時間だけ持ち、保存もログ出力もしません。gh CLI・OAuth・アプリの token ではその URL が使えないため、organization の SSO ページを開き、サインイン → `gh auth refresh -h github.com`（「コマンドをコピー」。拡張は実行しません）→「今すぐ再試行」の手順を示します。GitHub の失敗ごとに、配布元・状態・分類・認証の有無・残り回数を出力チャネルに 1 行記録します。インデックス更新の各入口がブロック済み認証情報を 1 度再検証するため、別経路で SSO を認可すればリロードなしで回復します。
- **API が使えないときも公開リポジトリは読めます。** `api.github.com` への要求が SSO 拒否や rate limit で失敗したとき、公開リポジトリの tree・commit・リポジトリ情報・フォルダ一覧は、一時的な匿名の git clone（checkout なし・shallow・blobless）から API と同じ形で答えます。ファイル本文は従来どおり `raw.githubusercontent.com` から取得します。git は資格情報・credential helper・URL の書き換え・hook を使わず、proxy と CA の設定だけを引き継ぎます。リポジトリ ID は公開ページから読むため、同じ名前で作り直されたリポジトリは引き続き拒否します。非公開のリポジトリや git（または `git.path`）が無い環境は従来どおりです。commit 履歴を使う改名の判定は API のままです。
- **一括操作は途中で止められます。** すべて再インストール、root 単位の再インストール、複数選択の再インストール、bundle インストール、不完全なスキルの修復、再試行のいずれもキャンセルできます。実行中のスキルは次のファイルの手前で止まり、不完全として記録されるので後から「不完全なスキルを修復」で仕上げられます。次の 1 件は開始せず、サマリには要求件数のうち実際に処理した件数を表示します。
- **一部だけ取得できたインストールを成功扱いしません。** SKILL.md は取得できても他のファイルが落とせなかった場合は、成功通知を出さず、ステータスバーに未取得があることを示し、`.skill-meta.json` に `repairState` を記録し、一括操作のサマリに「一部ファイル未取得」の件数を加えます。
- **リトライには上限があります。** 一括実行の後、一時的なサーバー・通信エラーだけを自動で 1 回、さらに手動で最大 1 回再試行します。どちらも既存フォルダーを削除しません。認証失敗、レート制限、`404`、ポリシー上限、分類不能のエラーは同じ再試行を案内し続けません。失敗通知の **バグ報告** では機密値を除いた診断情報をプレビューし、確認後に GitHub の Issue 下書きを開きます。自動投稿は行いません。
- **一部の再試行成功で、ほかの失敗を隠しません。** 再試行対象外の失敗も最終警告と Issue 診断に残します。認証、SSO、PAT ポリシー、部分取得の分類は保持し、エラー原文や個人パスは含めません。
- **読取失敗をファイル不在と扱いません。** 読取と存在確認の両方が失敗した場合、instruction / catalog の出力やローカル登録で既存データを置き換えません。登録・解除では壊れたメタデータも保持します。JSON を修復するかバックアップから戻して再実行してください。インストール途中で既存メタデータを再読込できない場合も、そのメタデータを上書きせず失敗とします。更新の入れ替え中にメタデータが変わった場合も旧コピーを復元します。内容ハッシュの上限に達した場合は、残りのファイルをサイズと更新時刻で比較し、更新を拒否しません。アップグレード時のメタデータ再抽出も、読取不能・不正なメタデータを保持し、未保存の編集や処理中の変更を検出したスキルを飛ばします。
- **復旧用バックアップの場所はローカルで確認します。** 復旧の確認が必要な場合、通知の **詳細を表示** からバックアップ候補の場所を確認できます。LM ツールは失敗を報告しますが、バックアップパスをチャットモデルへ渡しません。
- **中断した更新は再試行前に復旧を確認します。** スキルのフォルダーを入れ替える前（更新・再インストール）に、設定された走査ルート外の拡張機能プロファイルストレージへ復旧記録を保存します。入れ替えの途中で VS Code が落ちた場合は、次の起動で記録の退避分から無くなったスキルを戻してお知らせします（0.9.73 以前の記録は利用者の確認に残します）。判断できないものは通知の **復旧を確認**、またはコマンドパレットの **中断したスキル更新の復旧を確認**（`skillNinja.reviewInterruptedUpdates`）を開きます。ローカルに表示される対象・一時フォルダー・`.skill-update-…/backup` 候補を確認します。スキルのフォルダーが無い場合は **バックアップから元に戻す** で以前の版を戻せます（**記録だけを解除** はバックアップを残します）。それ以外は必要なら手動で復元してから **復旧済みとして記録を解除** を選びます。こちらは記録だけを解除します。記録されたプロセスが動作中の可能性がある場合は、該当の VS Code ウィンドウで処理を終えるか閉じてから確認してください。
- **復旧記録を確認できない場合も安全側で停止します。** 記録を解除するまで、対象と重なるインストール・更新・一括再インストールを拒否します。更新確認や一括再インストールでは、未解決の対象を変更なしと扱わず、**復旧を確認** を案内します。管理ルートに未解決の対象がある場合、アップグレード時のメタデータ再抽出も保留します。記録が壊れている、または読めない場合は対象を特定できないためインストール・更新を止めます。**中断したスキル更新の復旧を確認** から記録の保存先を開き、他の書き込み元を閉じて一時フォルダーを確認した後、記録を手動で修復してください。保存先が走査ルート内にある場合も旧コピーを入れ替える前に更新を中止します。
- **復旧記録の保存先にはローカルストレージが必要です。** ファイルと VS Code のユーザーデータストレージに対応します。それ以外の URI スキーム（未対応のリモート・仮想ストレージなど）では、復旧確認を省略せず、インストールと更新を停止します。
- **復旧時のプロセス判定は安全側です。** OS がプロセス ID を再利用すると、更新処理の終了後も復旧記録が使用中と判定されることがあります。記録を直接削除したり、無関係なプロセスを終了したりせず、元の更新処理が終わったことを確認してください。不明な場合は記録と一時バックアップを保持してください。
- **同じスキルフォルダーの変更は一つずつ実行してください。** 復旧記録は同じ拡張機能プロファイル内の記録であり、別の VS Code プロファイルや外部ツール、ウィンドウ間のすべての競合をロックするものではありません。別ウィンドウや別ツールから、同じ実体のフォルダーを同時に更新・再インストール・削除しないでください。
- **別ソースが所有するフォルダを無言で上書きしません。** 書き込み前に、インストール先の `.skill-meta.json` が示す所有ソースと、これから入れるソースを比較します。所有者が違う、または特定できない場合は確認を求め、承認したときだけ既存フォルダを削除してから入れ直します。一括実行では確認を出さず失敗として数えます。
- **ワークスペースに残っている不完全なスキルは、対象が変わるたびに通知します。** 起動時に最大 5 件まで一覧し、`不完全なスキルを修復` で該当スキルだけを入れ直せます。全件再インストールは行いません。
- **配布元の安全でないファイル名は、インストールせずに除外します。** 単一の安全なパスセグメントでないリモートのファイル名 / フォルダ名（`..`、パス区切り、Windows の予約デバイス名を含むものなど）は、書き込み前に除外します。インストール自体は成功扱いのままです。単体インストールでは除外した内容を専用の警告で一覧し、一括操作では最後のサマリに除外件数を加えるため、敵対的な配布元が正常なインストールに見えることはありません。
- **symlink / junction を経由してスキルルートの外へ書き込んだり削除したりしません。** スキルフォルダの作成前、ダウンロードする各エントリ、再帰削除の前に、リンクを解決した実パスでルート配下かを再確認します。ルート外を指すリンクは拒否し、リンク切れも「未使用の名前」と見なさず拒否します。
- **配布元が同梱した `.skill-meta.json` は使いません。** このファイルは拡張機能が所有します。リポジトリに含まれていても安全でないファイル名として数えず静かに無視し、記録するインストール位置は必ず走査が実際に見つけた場所から再計算します。
- **ASCII に落とせないスキル名でも専用フォルダを作ります。** 非 ASCII 文字・括弧・記号だけの名前は、配布元パスの末尾セグメント、次に安定した `skill-<hash>` フォルダへフォールバックします。フォルダ名がスキルルート自身に潰れることはありません。
- **スキルルート直下の残骸は 1 回だけ通知します。** ルート直下にあり、インストール位置が空で記録された `.skill-meta.json` は、旧バージョンのフォルダ名不具合の痕跡です。警告で通知するだけで、自動削除は行いません。ルート直下の `SKILL.md` 単体はルートを 1 スキルとする正規構成なので対象外です。
- **一括削除は実際の結果を報告します。** すべてのスキルをアンインストール / 選択してアンインストールでは、実際に成功した件数を数え、削除できなかった件数を報告します。要求件数をそのまま削除済みとして表示することはありません。
- **再インストールが失敗しても唯一のコピーを失いません。** アンインストール、再インストール時の置き換え、既存フォルダへの上書きインストールが失敗したときの後片付けは、いずれもフォルダを OS のごみ箱へ移動するので復元できます。永久削除するのはそのインストールが自分で作ったフォルダだけで、確認ダイアログの文言も実際の削除方式に合わせています。
- **破壊的なチャットツールは先に確認します。** `#installSkill`、`#uninstallSkill`、`#addSkillSource`、`#removeSkillSource`、`#localizeSkill` は実行前に確認ダイアログを出します。`#uninstallSkill` は解決済みのスキル名・スキルルート・`entryId` を確認し、複数のインストール済みスキルに一致する場合は何も削除せず、候補を `entryId` 付きで示します（1 件を指定するには `entryId` を渡します）。そのため確認した対象がそのまま削除対象になります。`#reinstallSkills` は先にプレビューし、独自編集・出所不明のスキルは明示承認なしに、アプリ同期（`synced/`）のスキルは承認の有無にかかわらず置き換えず、実行後に読み戻して検証します。
- **見えている操作は、動くか理由を返すかのどちらかです。** ツリービューのコンテキストメニューに出るコマンドは、その表示条件が許す全 context value に対して検査され、実行できない場合は無言で終わらず理由を表示します。
- **起動時のプロンプトは止められます。** 起動中に出るダイアログはすべて再表示を止める手段を持ち、その選択を覚えます。`すべての設定をリセット（トークン含む）` で再表示できます。

### メンテナンス動作の確認

差分更新では、読込・ルート走査・更新有無の確認・適用の段階を進捗表示します。ローカルスキルだけの場合など、リモート更新対象がなければ GitHub の認証情報を確認せず終了します。

ビルド後、インストール済みの VS Code を使って英日スモークテストを再実行できます。

```powershell
npm run compile
node scripts/run-extension-host-smoke.js --code "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --locale en
node scripts/run-extension-host-smoke.js --code "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --locale ja
```

実行器はホーム・AppData・設定・拡張保存先・ワークスペースを一時領域へ分離し、認証情報を引き継ぎません。自分で起動したホストの終了後に一時データを削除します。実際の拡張有効化、保守コマンド登録、古いルート情報・引数なしの処理、ローカルのみの更新を繰り返しても変更しないことを検証します。既定では実 GitHub ダウンロードを行いません。通常プロファイルへのインストール、マウスクリック、画面レイアウトの検証は行いません。`npm test` は VS Code を開かず隔離と終了処理の契約を検証します。起動方法は [公式の拡張テスト実行API](https://code.visualstudio.com/api/working-with-extensions/testing-extension#the-test-runner-script) に従います。

`--remote-update` を付けると、公開 GitHub を使う回帰検証を追加します。記録済みの旧 customer-workspace を一時配置し、テスト制御の確認応答で実更新コマンドを実行します。更新後の全ファイルを固定 Git blob ハッシュと照合し、成功名を含む通知呼び出しと、再確認時の変更なしを検証します。通常プロファイルは変更せず、通知のピクセル単位の描画確認とは区別します。

```powershell
node scripts\run-extension-host-smoke.js --code "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --locale en --remote-update
```

個人のスキルルートではなく、使い捨てワークスペースとホームプロファイルを持つ分離した Extension Development Host で確認してください。自動テストに加えて、以下の UI 確認が必要です。

1. 起動直後・ツリー更新直後に、使い捨てルートの更新ボタンを押します。選んだルートが保持され、別ルートへ切り替わらないことを確認します。
2. 配布元の同梱資料だけを変更し、一度更新した後、変更を加えず再度更新します。初回だけ対象スキルが置き換わり、ほかのスキルと二回目の実行では変更がないことを確認します。
3. 使い捨てプロファイルに旧版拡張機能と remote-backed skill 3 件（配布元変更あり・変更なし・比較情報なし）を用意し、現行版へ更新します。`prompt` と `always` の両方で、変更ありだけが更新候補になること、確認キャンセルでインストール済みデータが変わらないこと、承認後も変更ありだけが置き換わることを確認します。変更なし・比較情報なしのコピーが保持され、再確認では変更なしになることも確認します。`never` では起動時の差分確認と置換を行わず、メタデータ再抽出は完了することを確認します。
4. 継続する失敗とキャンセルを試します。再試行上限、対象外の失敗の保持、**バグ報告** の診断プレビューを確認します。確認をキャンセルした場合、外部の Issue 画面が開かないことも確認します。
5. 使い捨てコピーで出力の読取不能とメタデータの破損を試します。内容が保持されることを確認し、権限や JSON を修復して再実行します。出力できない場合は **詳細を表示** 付きの警告が出て、`Agent Skills Ninja: Skill State` を開けます。ローカル診断に対象の出力グループと `unreadable`、`locked`、`failed` の状態が記録されるため、権限やロックを解消して再生成してください。

出力の再生成では、更新・変更なし・無効・他拡張への委譲・失敗を区別します。出力に失敗した手動再生成で成功表示は出しません。スキル自体のインストール成功とは別に、出力生成の警告が出る場合があります。同じ出力先・状態での自動警告は、復旧または明示的な再生成まで重複抑止します。診断のパスはローカルに留め、Issue へ自動送信しません。隔離スモークテストでも、読めない出力先の保護と正常な再生成への復旧を検証します。

### Agent Resources Ninja との共存

姉妹拡張 [Agent Resources Ninja](https://marketplace.visualstudio.com/items?itemName=yamapan.agent-resources-ninja) を同時にインストールしている場合、両拡張は協調して AGENTS.md / CLAUDE.md などに **共通ブロック 1 つ**（`<!-- agent-ninja-START -->` / `<!-- agent-ninja-END -->`）だけを保つようにします。両方が active のときは Resources Ninja が owner となり、Skill Ninja は黙って書き込みを譲ります。既存の `<!-- skill-ninja-* -->` ブロックは初回起動時に共通マーカーへ自動で migration されます。

どちらの拡張からインストールした remote skill でも、`.skill-meta.json` の契約は共通です。共存モードでは Skill Ninja もこの共有 metadata を登録状態の SSOT として扱うため、Resources Ninja から入れた skill でも Skill Ninja 側で managed skill として表示され、再インストールや登録解除の導線を維持します。

Resources Ninja が管理する workspace skill で、`.skill-meta.json` に `remotePath` などの remote 情報が残っているものは、Skill Ninja でも remote-backed skill として扱います。この場合、root 単位 / 個別 / 複数選択の再インストール対象に含まれます。`remotePath` が無い純粋なローカル skill だけは、従来どおりリモート index からの再インストール対象外です。

姉妹拡張がアンインストールされた場合、`vscode.extensions.onDidChange` を契機に Skill Ninja が同じ共通ブロックの owner に昇格 — 並列ブロックも孤児マーカーも残らず、通常は手動掃除不要です。

任意の shared source list: `skillNinja.useSharedSourcesManifest` を有効にすると、Skill Ninja と Agent Resources Ninja が `~/.agent-ninja/sources.json` の同じ remote source 定義を使います。共有されるのは source 一覧だけで、各拡張の index 本体や scan cache までは共有しません。保存で相手が追加した項目は消えず、ファイルから削除するのは自分で削除したソースだけです。一度共有ファイルにあったソースが消えた場合は他で削除されたとみなし、追加し直すまで戻しません。まだ共有していないローカルのソースは残します。各拡張は見た ID を自分の `globalStorage` に記録します。

配布元リポジトリは、直下の `skill-redirects.json` で移動したスキルを宣言できます。

```json
{ "version": 1, "redirects": [{ "from": "skills/old-name", "to": "skills/new-name", "date": "2026-12-01" }] }
```

宣言は `date` より前にインストールしたコピーにだけ適用し、同じ日付の項目は同時の入れ替えとして扱います。

走査履歴も共有しません。姉妹拡張が登録しただけで Skill Ninja が一度も走査していない source は、`0 skills` ではなく `未インデックス` と表示され、鮮度も他拡張の時刻ではなく Skill Ninja 自身の走査で判定します。`このソースを更新` を実行するか、古い source index の確認に任せると埋まります。共有ファイル内の entry が検証に落ちた場合はスキップされ、何件スキップしたかは `スキル状態を診断` で確認できます。

#### 注: Skill Ninja アンインストール後の `resourceNinja.kindsExcluded` の挙動

Resources Ninja を使っていて `resourceNinja.kindsExcluded` に `"skill"` を含めている状態（standalone デフォルト）で **Skill Ninja をアンインストール** すると、Resources Ninja は standalone 動作に戻り、その除外を再適用します。つまり共通ブロックから **skill 行が消える** ことになります。戻すには：

1. 設定の `resourceNinja.kindsExcluded` から `"skill"` を削除する、または
2. 設定編集後に `Agent Resources Ninja: Recompute Coexistence Ownership` を実行する。

Skill Ninja が active な間は、Resources Ninja は runtime で `kindsExcluded` を無視して全 kind（skill 含む）を共通ブロックに書きます。この挙動はアンインストール後の状態にだけ影響します。

`skillNinja.coexistenceMode` を `independent` にすると協調を opt-out し、Resources Ninja の有無に関わらず legacy `<!-- skill-ninja-* -->` ブロックを書き続けます（上級者向け、並列ブロック許容）。詳細は [`.github/instructions/SkillList.instructions.md`](.github/instructions/SkillList.instructions.md) を参照。

診断コマンド: `Agent Skills Ninja: Show Coexistence Status` / `Recompute Coexistence Ownership` / `Clean Up Orphan Instruction Block`。

### 出力フォーマット詳細

| フォーマット | 内容                                                              | 用途                                    |
| ------------ | ----------------------------------------------------------------- | --------------------------------------- |
| `ref`        | IMPORTANT + instruction file にリンク、catalog は別ファイルへ分離 | 常時ロードのコンテキスト軽量化 _(既定)_ |
| `full`       | IMPORTANT + 詳細テーブル (200文字)                                | 1ファイルで完全な情報                   |
| `compact`    | IMPORTANT + 圧縮インデックス (100文字)                            | 1ファイルでトークン節約                 |
| `legacy`     | シンプルテーブルのみ（IMPORTANT なし）                            | 後方互換性                              |

`ref` を使う場合は `skillNinja.refCatalogPath`（catalog の出力先）と `skillNinja.refCatalogFormat`（`full` / `compact` / `legacy`）で catalog 内の詳細レベルを設定します。

文字数上限は説明文そのものに適用されます。内容が不完全なスキルには、その上限とは別に `[incomplete]` の接頭辞が付きます。`ref` の場合、この接頭辞は instruction ファイルではなく catalog ファイル側に出ます。

### Instruction File 同期の仕組み

`autoUpdateInstruction` が有効な場合：

1. **スキルのインストール/アンインストール** → instruction file が自動更新
2. **`skillsDirectory` 内の SKILL.md 検出** → 管理セクションへ追加
3. **Update Instruction File の手動実行** → `skillsDirectory` から管理セクションを再生成

instruction file には **IMPORTANT プロンプト** と **Description 列** を含む管理セクションが追加されます：

```markdown
<!-- agent-ninja-START -->

## Agent Skills

> **IMPORTANT**: Prefer skill-led reasoning over pre-training-led reasoning.
> Read the relevant SKILL.md before working on tasks covered by these skills.

### Skills

| Skill                                            | Description                |
| ------------------------------------------------ | -------------------------- |
| [skill-name](.github/skills/skill-name/SKILL.md) | 説明テキスト \| いつ使うか |

<!-- agent-ninja-END -->
```

**Description 列の形式**: `{description:80} | {whenToUse:80}`（合計最大160文字）

### Instruction File オプション

| 値                                               | ファイルパス                                     | 用途                          |
| ------------------------------------------------ | ------------------------------------------------ | ----------------------------- |
| `AGENTS.md`                                      | `AGENTS.md` (root)                               | 推奨：汎用                    |
| `.github/copilot-instructions.md`                | `.github/copilot-instructions.md`                | GitHub Copilot                |
| `.github/instructions/SkillList.instructions.md` | `.github/instructions/SkillList.instructions.md` | Copilot Instructions フォルダ |
| `CLAUDE.md`                                      | `CLAUDE.md` (root)                               | Claude Code                   |
| `custom`                                         | 任意のパス (customInstructionPath で指定)        | カスタム                      |

## 🔑 GitHub Token 設定

> **重要**: Private source repository を使う場合は GitHub 認証が必要です。GitHub 検索でも認証を強く推奨します。未設定の場合、API レート制限（60 リクエスト/時間）により検索が失敗しやすくなります。

検索機能と Private source repository を有効にするには GitHub 認証を設定してください。Agent Skills Ninja は VS Code SecretStorage、`GH_TOKEN` / `GITHUB_TOKEN`、`gh` CLI、互換用 `skillNinja.githubToken` 設定の順に token を解決します。

### 方法 1: GitHub CLI（推奨）

```bash
gh auth login
```

GitHub CLI が入っていれば token は自動取得され、拡張機能側の設定は不要です。

> **gh のアカウントが複数ある場合**: 拡張機能は `gh auth token` を `--user` なしで呼ぶため、常に **active** なアカウントの credential を取得します。複数ログインしていて active 側の token が期限切れ・失効していると、`gh auth status` で他のアカウントが正常に見えていても認証に失敗します。`gh auth status` で active を確認し、`gh auth refresh -h github.com` または `gh auth switch -h github.com -u <account>` を実行してください。
>
> この状態では、拡張機能のエラー表示に active なアカウント名が出ます。無効な資格情報とレート制限を区別し、別のログイン済みアカウントへの切り替えを提案します。確認すると、VS Code だけでなく `gh` コマンドが使う `github.com` の保存済み credential が切り替わり、失敗した操作は自動でやり直します。`GH_TOKEN` / `GITHUB_TOKEN` を設定している場合はそちらが優先されます。

### 方法 2: 環境変数

`GITHUB_TOKEN` または `GH_TOKEN` を shell や OS の環境変数に設定します。VS Code settings に credential を保存せずに済みます。

### 方法 3: 互換用 VS Code 設定

設定画面から `Agent Skills Ninja: GitHub Token` を探し、トークンを入力：

```json
{
  "skillNinja.githubToken": "<github-token>"
}
```

この互換用設定がある場合、Agent Skills Ninja は値を VS Code SecretStorage にコピーし、安全な保存先を優先して使います。この設定は後方互換と reset workflow のために残しています。

`skillNinja.githubToken` は **machine scope** の設定なので、`.vscode/settings.json` 経由で repository にコミットされることはありません。旧い workspace に平文の entry が残っている場合は起動時に削除を提案します。手動で `.vscode/settings.json` から `skillNinja.githubToken` を削除しても構いません。repository へコミット済みの token は漏えいとみなして失効させてください。

SecretStorage の token が古い、または別アカウントのものになった場合は、`Agent Skills Ninja: 保存・設定済み GitHub トークンをクリア` を実行してください。SecretStorage のコピーと `settings.json` の平文コピーが削除され、環境変数と `gh` CLI 認証は変更されません。

Private repository を読む場合は、対象 repository だけに限定した fine-grained personal access token に `Contents: read` を付与する構成を推奨します。classic personal access token では `repo` scope が必要です。

Private source で `404` または「見つかりません」と表示された場合は、エラーメッセージから GitHub token 設定を開き、インデックス更新やバグ報告の前に対象 repository の読み取り権限を確認してください。

👉 [Fine-grained GitHub Token を作成する](https://github.com/settings/personal-access-tokens/new?name=Agent%20Skill%20Ninja&description=Read%20skill%20source%20repositories&contents=read)

> GitHub CLI がインストールされていれば自動でトークンを取得します（設定不要）

<a id="development" name="development"></a>

## 🛠️ Development

```bash
# 依存関係をインストール
npm install

# コンパイル
npm run compile

# 監視モードでビルド
npm run watch

# パッケージ作成
npm run package

# リント
npm run lint
```

### デバッグ

1. VS Code で `F5` を押す
2. 新しい VS Code ウィンドウで拡張機能をテスト
3. コマンドパレット (`Ctrl+Shift+P`) で `Agent Skills Ninja` コマンドを実行

## 🤝 Contributing

1. Fork this repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) © [yamapan](https://github.com/aktsmm)

- 非営利目的での利用・改変・再配布が可能
- 商用利用は要相談
- Microsoft 社員は業務利用可

> 本コンテンツの AI/ML トレーニング、データマイニング、その他の解析目的での使用を禁止します。

## 🔗 Related Projects

- [anthropics/skills](https://github.com/anthropics/skills) - Official Claude Skills
- [google/skills](https://github.com/google/skills) - Official Google Skills（プリセット同梱）
- [github/awesome-copilot](https://github.com/github/awesome-copilot) - Official Copilot Resources
- [microsoft/skills](https://github.com/microsoft/skills) - 参考: Official Microsoft Skills（プリセット未同梱）
- [MicrosoftDocs/Agent-Skills](https://github.com/MicrosoftDocs/Agent-Skills) - Official Azure Agent Skills（プリセット同梱）
- [ComposioHQ/awesome-claude-skills](https://github.com/ComposioHQ/awesome-claude-skills) - Curated Skills List

## 👤 Author

yamapan (https://github.com/aktsmm)
