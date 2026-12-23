---
description: "Release workflow rules for package metadata, changelog, and VSIX artifacts"
applyTo: "**/package.json,**/CHANGELOG.md,**/*.vsix"
---

# VS Code 拡張リリース手順

## ⚠️ 重要: テストファーストの原則

**コードを変更したら、ビルド・リリース前に必ずテストを実行すること！**

### Release Sequence Guardrail

- `release` 明示時は、品質 gate → VSIX 作成/検査 → push → CI 成功 → tag → GitHub Release → Marketplace publish → 公開状態確認まで進める。commit/push だけで release 完了扱いにしない。
- tag / GitHub Release / publish は、push した release commit の SHA で `ci.yml` が成功してから行う（`gh run watch <id> --exit-status`）。ローカルの成功は、Git に無い fixture や CI の短い形式の TEMP パスを再現しない（v0.9.71 は tag 後に CI が失敗し、下書きのまま）。
- **最初の外部ゲートとして、版上げ・index再生成・audit fix・VSIX作成より前に** `pwsh -NoProfile -File scripts/Test-ReleaseCredentials.ps1` を実行する（Trusted Publishing で公開するときは `-TrustedPublishing` を付ける。版の重複だけを調べ、認証は確認しない）。候補版が決まっている場合は `-ExpectedVersion X.Y.Z` も渡す。版一覧の `vsce show --json` だけでは公開直後の stale metadata を見逃すため、preflight は版指定 Marketplace VSIX も GET する。200 と非空 artifact は公開済み、404 だけを未公開とみなし、それ以外の応答や空 artifact は確認不能として停止する。期限切れ・権限不足・同版公開済みなら、この時点で停止し、tracked release metadataを変更しない。
- preflight は User スコープの `VSCE_PAT` を Process へ読み直し、PAT をCLI引数やログへ出さない。PAT はチャットやrepoへ保存せず、Azure DevOpsで `Marketplace > Manage` と将来の有効期限を設定する。
- `vsce publish --azure-credential` の `already exists` は認証の証明にならない（2026-12-14 実測: 重複チェックが権限チェックより先に走り、同じ `az login` で未公開版を publish すると `Access Denied ... needs the following permission(s) on the resource /yamapan/agent-skill-ninja` で失敗した）。Entra で公開するには、その ID を publisher のメンバーに追加する必要がある。既公開の版への publish を認証の確認に使わず、`vsce verify-pat yamapan`（PAT）か、publisher へ追加済みの ID で判定する。認証を確認できないまま push や版上げをしない。
- `vsce package` 後、publish前に `pwsh -NoProfile -File scripts/Test-ReleaseArtifact.ps1 -VsixPath <path> -ExpectedVersion X.Y.Z` を通す。収録物の有無だけでなく、パッケージ内Changelogの版とコードフェンス外の端末・秘密入力 transcript 汚染を検査する。
- version bump 後に publish へ進めない blocker が出たら、`Version / VSIX / Publish / GitHub Release / Tag` の状態を分けて報告し、同じ version を再利用してよい状態か確認する。
- blocker 後の再開では `git status`、候補版のMarketplace不在、remote HEAD、VSIXのSHA256を再確認する。source/metadataがcheckpoint作成後に変わっていれば、古いVSIXを公開せず品質gateとpackageをやり直す。PAT 経路では Marketplace publish成功前に「公開済み」を示すtag/GitHub Releaseを作らない（OIDC 経路は Release が先で、失敗したら下書きへ戻す）。
- `npm audit fix` で `package-lock.json` が変わった場合は、`npm test` と package metadata 同期を再確認し、dirty tree のまま tag / publish へ進まない。

### テスト実行（必須）

```bash
# 1. TypeScript コンパイル & Lint（型エラー・構文エラーの検出）
npm run compile

# 2. 回帰テスト一式
npm test
```

### テストが必要なケース

| 変更内容                 | 必須テスト                                                     |
| ------------------------ | -------------------------------------------------------------- |
| `instructionManager.ts`  | `npm run compile` + 手動で Update Instruction File 確認        |
| `skillInstaller.ts`      | `npm run compile` + 手動でスキルインストール確認               |
| `skillIndex.ts`          | `npm run compile` + インデックス読み込み確認                   |
| `indexUpdater.ts`        | `npm run compile` + ソース更新・追加確認                       |
| `treeProvider.ts`        | `npm run compile` + TreeView 表示確認                          |
| `i18n.ts`                | `npm run compile` + 日英両方で UI 確認                         |
| `skillSearch.ts`         | `npm run compile` + `node scripts/test-search-logic.js`        |
| スキルスキャン範囲       | `npm run compile` + `node scripts/test-skill-scan-paths.js`    |
| 登録状態 / 共存マーカー  | `npm run compile` + `node scripts/test-local-skill-scanner.js` |
| When to Use 抽出ロジック | `node scripts/test-whenToUse.js`                               |

### 結合テスト（手動）

新機能やバグ修正後、以下を手動確認：

1. **スキルインストール** - リモートスキルをダブルクリックでインストール
2. **スキルアンインストール** - インストール済みスキルを右クリック → アンインストール
3. **AGENTS.md 更新** - Update Instruction File コマンドで正しく更新されるか
4. **設定変更** - instructionFile を変更して古いファイルがクリーンアップされるか
5. **ソース更新** - リモートスキルのソースを右クリック → Update Source

## クイックリリース（ドキュメント修正など軽微な変更）

⚠️ **コード変更がある場合は必ずテストを実行すること！**

変更をコミット済みの場合、以下のコマンドで一括リリース：

```bash
New-Item -ItemType Directory -Force artifacts/vsix | Out-Null
npx vsce package --out artifacts/vsix/agent-skill-ninja-X.X.X.vsix && npx vsce ls && npx vsce publish --packagePath artifacts/vsix/agent-skill-ninja-X.X.X.vsix && gh release create vX.X.X artifacts/vsix/agent-skill-ninja-X.X.X.vsix --title "vX.X.X - タイトル" --notes "リリースノート"
```

軽微な変更でも、`npx vsce ls` による VSIX 収録物確認は省略しないこと。
リリース後は `artifacts/vsix/` 配下の VSIX を **最新 10 件だけ残す**。

## フルリリース手順

### 1. テスト実行（必須）

コード変更がある場合は、必ずテストを実行すること：

```bash
# TypeScript コンパイル & Lint
npm run compile

# 回帰テスト一式
npm test

# プリセット skill index の installability 監査
node scripts/audit-skill-installability.js --raw-only
```

**テストが全て PASS していることを確認してからリリースに進む。**

プリセット source の内容を更新した場合は、監査の前に `node scripts/update-preset-index.js` で `resources/skill-index.json` を再生成する（特定 source だけなら `$env:SKILL_NINJA_SOURCES = "<source-id>"` を付ける。匿名だと 403 になりやすいので、`GH_TOKEN` の扱いと、版・日付・件数を手で揃える手順は `skill-index.instructions.md` を見る）。再生成後は `node scripts/test-update-preset-index.js` の完全性ゲート（bundle 参照の実在、source ごとの 0 件検知、skill 名重複、truncated tree 拒否）が PASS することと、`package.nls.json` / `package.nls.ja.json` のバージョン情報ブロックが index の `version` / `lastUpdated` / 件数と一致することを確認する。

`audit-skill-installability.js --raw-only` は source ごとの件数差が大きく、`composio-awesome` のような大規模 source では silent に数分かかることがある。3 分以上無出力で不安定なら、`--sources=<source-id>` で分割実行し、ログを `artifacts/` に逃がして PASS/FAIL を source 単位で判定する。

新しい回帰テスト script は `scripts/test-<name>.js` に置く。`npm test` は `scripts/run-skill-tests.js` が `scripts/test-*.js` を自動検出して全件実行するため、`package.json` への追記は不要になった。命名が違うと検出されないので、追加後は `npm test` の `DISCOVERED` 件数が増えたことを確認する（2026-05-11 追記 / 2026-08-13 自動検出へ更新）。

各 script は mkdtemp 配下でしか書き込まない前提で並列実行する。新規 script で repo 内の固定パスへ書くと並列時に衝突するので、一時ファイルは必ず `fs.mkdtempSync` 配下に置く。`SKILL_NINJA_TEST_CONCURRENCY=1` で直列実行に戻せるが、成功した script の出力はどちらでも抑制されるので、全ログが要るときは `node scripts/test-<name>.js` を単体で実行する。2026-08-13 時点で並列 4.8 秒 / 直列 14.2 秒。

### 2. バージョン更新（必須）

リリース時は以下の **5 ファイルを同時に** 更新すること：

| ファイル              | 更新箇所                                                      |
| --------------------- | ------------------------------------------------------------- |
| `package.json`        | `version` フィールド                                          |
| `package-lock.json`   | ルートの `version`（`package.json` と一致必須。テストが検査） |
| `package.nls.json`    | `config.versionInfo.markdownDescription` 内のバージョン・日付 |
| `package.nls.ja.json` | 同上（日本語版）                                              |
| `CHANGELOG.md`        | リリースノート追加（日付・変更内容）                          |

`package.json` と `package-lock.json` は `npm version X.Y.Z --no-git-tag-version --ignore-scripts` で同時に上げる（依存関係は変わらない）。`CHANGELOG.md` は `## [Unreleased]` の中身を新しい `## [X.Y.Z] - 日付` 見出しへ移し、空の `## [Unreleased]` を先頭に残す。先頭の数値見出しが `package.json` の version と一致することをテストが検査する。見出し行を置換するときは、直後の `### Added` などの行を消していないか読み戻す。

### 3. CHANGELOG の書き方

- **英日併記形式**（`English / 日本語`）
- 絵文字 + **太字タイトル** + 英語説明 / 日本語説明

例:

```markdown
### Fixed

- 🐛 **Skill Install Fix** - Fixed issue / 問題を修正
```

### 4. コミット（必要時のみ push）

```bash
git add .
git commit -m "[Release] vX.X.X - 変更内容の要約"
# 公開同期が明示的に必要な場合だけ push する
git push origin master  # ⚠️ main ではなく master
```

push や tag push は、ユーザーがリモート同期まで依頼した場合だけ実行する。ローカル release 準備だけなら commit までで止める。

### 5. パッケージ作成 & VSIX 収録物確認

```bash
npm run compile          # ビルド確認
New-Item -ItemType Directory -Force artifacts/vsix | Out-Null
npx vsce package --out artifacts/vsix/agent-skill-ninja-X.X.X.vsix  # VSIX パッケージ作成
npx vsce ls              # VSIX 収録物確認
```

`npx vsce ls` の出力に、runtime と Marketplace 表示に必要なファイル以外が入っていないことを確認する。

`npx vsce ls` が prepublish ログだけを返す、または出力確認が不安定な場合は、生成済み `.vsix` を zip として直接列挙して収録物を確認すること（例: PowerShell で `System.IO.Compression.ZipFile` を使う）。この場合も、以下の不要物チェックは省略しない（2026-05-11 / GitHub Copilot）。

特に以下が含まれていたら、`.vscodeignore` を修正してから `npx vsce package` と `npx vsce ls` をやり直すこと：

- `.github/**`
- `.vscode/**`
- `.vscode-test/**`
- `scripts/**`
- `src/**`
- `node_modules/**`
- `output_*`
- `AGENTS.md.backup`
- `compile-output.txt`
- `DASHBOARD.md`
- `robots.txt`
- README で参照している画像 / GIF / 動画（`docs/**` 等） — Marketplace は `repository.url` を base にして `raw.githubusercontent.com` から自動解決するため VSIX 同梱不要（2026-05-12 / GitHub Copilot）
- その他 runtime に不要なローカル作業成果物、ログ、バックアップ

`vsce package` の完了出力が見えないケース（terminal 出力タイミングのバグ）でも、`Get-ChildItem artifacts/vsix/<file>.vsix` で生成サイズを見て完了を判定する。期待サイズより著しく小さければビルド中断、著しく大きければ不要ファイル混入の準拠とする（2026-05-12 / GitHub Copilot）。

`npm run package` / `vsce package` が prepublish ログ途中で戻る場合は、同じコマンドを繰り返さず、`tsc --noEmit`、`eslint src` 相当、`node esbuild.js --production` を構成要素ごとに確認し、VSIX の存在・サイズ・zip 展開結果を正本にする。

`vsce package` が prepublish / lint 付近で止まり VSIX が出ないが、`npm run compile`、`npm test`、audit、`node esbuild.js --production` が通る場合は、通常 CLI の反復をやめ、VSIX 作成だけを隔離する。一時 `%TEMP%` 配下に `@vscode/vsce` を置き、品質 gate 通過後に VSCE の `pack` API で `artifacts/vsix/` へ出す fallback を使ってよい。ただし fallback で作った VSIX も、サイズ、zip 収録物、`code --install-extension` を必ず確認し、fallback 用 script / task / 一時 install は公開完了前に削除する（2026-06-21 / GitHub Copilot）。

### 5.1 VSIX install 検証（publish 前に必須）

`vsce ls` だけでは zip 破損や古いインストール実体を検出できない。生成後は候補 VSIX を次のゲートで検証する。通常プロファイルやグローバル拡張へ上書きインストールしない。

```pwsh
node scripts\verify-vsix-install.js artifacts\vsix\agent-skill-ninja-X.X.X.vsix
# CLI の場所を明示する場合だけ --code を付ける
# node scripts\verify-vsix-install.js <candidate.vsix> --code <code.cmd>
```

ゲートは候補内の manifest から版・entrypoint を読み、所有する専用 `user-data-dir` / `extensions-dir` にインストールする。CLI 一覧と installed manifest の版・識別子・entrypoint、および entrypoint・`dist/`・`resources/`・日英 manifest 翻訳の実バイトを VSIX と照合する。欠落・不一致・CLI 失敗は非ゼロ終了とし、所有する一時ディレクトリは失敗時も `finally` で削除する。回帰テストは `node scripts\test-verify-vsix-install.js`（`npm test` でも自動検出）。

バイト一致は activation や画面動作の証明ではない。`Developer: Reload Window` は既存の配布版を再読込する場合があるため、実挙動は下記の隔離インストール実体の smoke または Extension Development Host (`F5`) で別途確認する。

`vsce ls` が prepublish ログだけを返す・出力不安定な場合は、生成済み `.vsix` を zip として直接列挙して収録物を確認する（例：PowerShell で `tar -xf <vsix> -C <tmpdir>` または `System.IO.Compression.ZipFile`）。この場合も、上記の不要物チェックは省略しない（2026-05-11 / GitHub Copilot）。

通常の VS Code プロファイルを汚さず install と実挙動を確認するには、一時ディレクトリへ隔離して入れ、そのインストール済み実体でスモークを走らせる。VSIX の収録物とサイズだけでなく、`extension` が公開予定の version で、`checks` が通ることを確認する。確認後は一時ディレクトリを削除する。

```pwsh
$tmp = Join-Path $PWD ".skill-vsix-smoke-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Force "$tmp\extensions", "$tmp\user-data" | Out-Null
$cli = "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd"
$exe = "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe"
try {
    & $cli --install-extension artifacts\vsix\agent-skill-ninja-X.X.X.vsix --force --extensions-dir "$tmp\extensions" --user-data-dir "$tmp\user-data"
    if ($LASTEXITCODE -ne 0) { throw "Isolated VSIX installation failed" }
    $ext = (Get-ChildItem "$tmp\extensions" -Directory -Filter "yamapan.agent-skill-ninja-*").FullName
    foreach ($lang in "ja", "en") {
        node scripts\run-extension-host-smoke.js --code $exe --locale $lang --extension-path $ext
        if ($LASTEXITCODE -ne 0) { throw "Extension host smoke failed: $lang" }
    }
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}
```

### 6. Marketplace 公開

```bash
npx vsce publish --packagePath artifacts/vsix/agent-skill-ninja-X.X.X.vsix  # Marketplace に公開（PAT）
```

#### Trusted Publishing（OIDC、PAT 不要）

グローバル Azure DevOps PAT は 2027-01-27 に使えなくなるので、通常はこちらで公開する。Marketplace の publisher `yamapan` に、`aktsmm/vscode-agent-skill-ninja` の `publish.yml` を対象にしたポリシー（`agent-skill-ninja release`）を作成済みで、2026-12-14 に `Last used` が更新されて有効になった。ワークフロー名を変えるとポリシーが外れる。

1. ローカルで品質 gate、VSIX の作成・検査・install 検証を済ませる。
2. `gh release create vX.Y.Z <vsix> ...` で VSIX を Release asset に載せる（ワークフローは Release asset を取得して公開するため、この経路では Release が先になる）。
3. `gh workflow run publish.yml -R aktsmm/vscode-agent-skill-ninja --ref master -f tag=vX.Y.Z` を実行し、`gh run watch` で成功を確認する。ワークフローは公開前にタグの同梱 index の全 path が上流に存在するかを `audit-skill-installability.js` で確認し、欠けていれば公開せずに失敗する。
4. 失敗して Marketplace に載らなかった場合は、`gh release edit vX.Y.Z --draft` で Release を非公開へ戻してから原因を直す。
5. 公開完了は、下の「成果物のハッシュで行う」3 経路照合で判定する。

認証の証明は、公開済みの版を指定した実行では不十分（2026-12-14 は `already exists` で失敗しつつポリシーが有効化されただけ）。2026-12-23 の v0.9.72 で未公開版の公開に成功した。残る `VSCE_PAT`（2027-01-13 失効）は PAT 経路の予備で、失効・削除は本人が行う。削除後の preflight は `-TrustedPublishing` が必要。

対象バージョンの publish が `already exists` を返した場合、そのバージョンは Marketplace 側で公開済みと扱ってよい。ただし Marketplace metadata は反映遅延することがあるため、GitHub Release、VSIX asset、必要なら後続の `vsce show` で別経路確認を続ける（2026-05-11 / GitHub Copilot）。

Marketplace の public HTML ページ（`items?itemName=...`）も publish 直後は stale な version 表示のまま残ることがある。HTML が旧版を出していても、`vsce publish` 成功出力、`gh release view vX.Y.Z`、`git ls-remote --tags origin vX.Y.Z` が揃っていれば、即座に version bump や再 publish を行わず、反映待ちとして扱う（2026-05-17 / GitHub Copilot）。

`vsce show --json` も publish 直後は旧版を返すことがある。publish 成功出力と GitHub Release / remote tag が揃っている場合は stale として記録し、再 publish ではなく時間を置いて再確認する。

v0.9.28 では `vsce show --json` が 0.9.28 publish 成功直後に古い version 一覧を返した。`DONE Published ... v0.9.28`、GitHub Release asset、remote tag が揃っていれば Marketplace 側は反映遅延として扱い、追加 version bump しない（2026-06-21 / GitHub Copilot）。

#### 公開完了の判定は成果物のハッシュで行う

`vsce show` と Marketplace の HTML は反映遅延で旧版を返すので、**公開完了の正本にしない**。version を固定して成果物を実際に取得し、ローカル VSIX とサイズ + SHA256 が一致することを確認する。

```pwsh
$version = "X.Y.Z"
$local = "artifacts/vsix/agent-skill-ninja-$version.vsix"
$marketplace = "$env:TEMP/mp-$version.vsix"
$release = "$env:TEMP/gh-$version.vsix"

$url = "https://marketplace.visualstudio.com/_apis/public/gallery/publishers/yamapan/vsextensions/agent-skill-ninja/$version/vspackage"
Invoke-WebRequest -Uri $url -OutFile $marketplace -Headers @{ "Accept-Encoding" = "gzip" }
gh release download "v$version" --pattern "*.vsix" --output $release --clobber

Get-FileHash $local, $marketplace, $release -Algorithm SHA256 |
	Select-Object Hash, Path
Get-Item $local, $marketplace, $release | Select-Object Length, Name
```

3 つの Hash が一致し、Length も揃っていれば公開完了とする。一致しない場合は再 publish の前に、どの経路が古いのかを切り分ける。取得した一時 VSIX は確認後に削除する。

### 7. GitHub Release 作成

```bash
gh release create vX.X.X artifacts/vsix/agent-skill-ninja-X.X.X.vsix --title "vX.X.X - タイトル" --notes "リリースノート"
```

PowerShell で release の JSON を確認するときは、`--json` の field list を 1 引数としてクォートすること。クォートしないと `accepts at most 1 arg(s)` で失敗する。

```pwsh
gh release view vX.X.X --json "tagName,name,url,isDraft,isPrerelease,publishedAt"
```

`gh` を複数アカウントで使っている環境では、release 作成前に `gh auth status` で **active account** を確認すること。対象 repo の owner ではない account が active だと、`gh release create` が `workflow scope may be required` などの誤解しやすい権限エラーで失敗することがある。必要なら release 前に正しい account へ切り替え、完了後に元へ戻す（2026-05-23 / GitHub Copilot）。

tag が指す commit を PowerShell で確認するときは、`git rev-parse vX.Y.Z^{}` を裸で実行しないこと。`^{}` が ScriptBlock として解釈され、別の revision を見ているような結果になる。`git rev-list -n 1 vX.Y.Z` を使うか、revision 全体をシングルクォートで囲む。

### 8. ローカル VSIX の整理

```bash
$vsixDir = "artifacts/vsix"
Get-ChildItem $vsixDir -Filter "agent-skill-ninja-*.vsix" |
	Sort-Object { [version]($_.BaseName -replace '^agent-skill-ninja-', '') } -Descending |
	Select-Object -Skip 10 |
	Remove-Item -Force
```

ルート直下には `.vsix` を置かず、`artifacts/vsix/` に集約すること。

## ワンライナー（コミット済み & テスト済みの場合）

```bash
New-Item -ItemType Directory -Force artifacts/vsix | Out-Null; npx vsce package --out artifacts/vsix/agent-skill-ninja-X.X.X.vsix; npx vsce ls; npx vsce publish --packagePath artifacts/vsix/agent-skill-ninja-X.X.X.vsix; gh release create vX.X.X artifacts/vsix/agent-skill-ninja-X.X.X.vsix --title "vX.X.X - Title" --notes "Notes"
```

`npx vsce ls` の内容を確認してから publish に進むこと。不要物が見つかった場合は、ワンライナーを中断して `.vscodeignore` を修正する。

## テストファイル一覧

| ファイル                                            | 内容                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| `scripts/test-whenToUse.js`                         | When to Use 抽出ロジックのテスト                                                 |
| `scripts/test-search-logic.js`                      | 検索ロジックのテスト（存在する場合）                                             |
| `scripts/test-skill-scan-paths.js`                  | skillsDirectory 配下だけをスキャンする境界テスト                                 |
| `scripts/test-skill-locations.js`                   | workspace / user/global skill root 解決の境界テスト                              |
| `scripts/test-local-skill-scanner.js`               | shared / legacy marker の登録状態判定回帰テスト                                  |
| `scripts/test-skill-installer-metadata-fallback.js` | metadata-less skill を local 扱いに寄せる fallback / metadata 再生成の回帰テスト |
| `scripts/test-workspace-skill-groups.js`            | TreeView の root grouping 回帰テスト                                             |
| `scripts/test-view-welcome-ux.js`                   | viewsWelcome の empty-state 導線と文量制約の回帰テスト                           |
| `scripts/test-package-manifest.js`                  | Settings 表示順・Command Palette・README 導線の整合性テスト                      |
| `scripts/test-audit-skill-installability.js`        | installability 監査スクリプトのローカル単体テスト                                |

## 注意事項

- ⚠️ **同じバージョン番号で再公開不可** - エラーになったらバージョン番号を上げて再実行
- ⚠️ **ブランチ名は `master`** - push が必要な場合は `git push origin master` を使う
- ✅ **コード変更時は必ずテストを実行**
- ✅ リリース前に `git status` で未コミットファイルがないことを確認
- ✅ `npm run compile` が成功することを確認してから公開
- ✅ `node scripts/audit-skill-installability.js --raw-only` で、プリセット index の全 skill が install 到達可能であることを確認してから公開
- ✅ `npx vsce ls` で不要な開発用ファイルが VSIX に入っていないことを確認してから公開
- publish 前に `node scripts\verify-vsix-install.js <candidate.vsix>` で隔離 install と実バイト一致を確認する（activation / UI は別の smoke で確認）
- ✅ 一時的な VS Code task を使った場合は、公開完了前に `.vscode/tasks.json` から release / verify 用 task を削除し、watch task だけの状態に戻す
- ✅ 一時 script（例: publish / release / verify / VSCE fallback）や `%TEMP%` 配下の一時 VSCE install は、公開完了前に削除する
- ✅ `git status --short` と `git rev-parse HEAD` / `git rev-parse origin/master` で、作業ツリーと push 状態を最後に確認

## 公開後の確認

- 🛒 Marketplace: https://marketplace.visualstudio.com/items?itemName=yamapan.agent-skill-ninja
- 📦 GitHub Releases: https://github.com/aktsmm/vscode-agent-skill-ninja/releases
- **公開完了の判定は「成果物のハッシュ照合」で行う**（上記「公開完了の判定は成果物のハッシュで行う」）。`vsce show` / Marketplace HTML は補助シグナルとして扱う
- PowerShell / CLI 裏取り例: `npx vsce show yamapan.agent-skill-ninja --json`, `gh release view vX.X.X --json "tagName,name,url,isDraft,isPrerelease,publishedAt"`, `git ls-remote --tags origin vX.X.X`, `git rev-list -n 1 vX.X.X`
