---
name: add-feed
description: Manage RSS and Atom subscriptions for feed-reader in a separate deployment repository or a local checkout. Inspect feed data, add or update YAML entries, and create or remove feed-specific AI digest extractors, optional selected-article body loaders, and their tests.
---

# フィードを管理する

## 作業先

- デプロイ側では、Terraform の `reader_config_yaml = file(...)` に渡す YAML を探す。既存の抽出コードの配置を優先し、無ければデプロイ側の `extractors/<feed-id>/` を使う。
- feed-reader 本体で試す場合は、`READER_CONFIG_URI` またはルートの `config.yaml` を確認し、抽出コードは `work/extractors/<feed-id>/` に置く。
- 設定ファイルの候補が複数ある場合は、Terraform の呼び出し元や対象環境から特定する。購読URLや個人用プロンプトを含む場合があるため、設定全体をログや成果物にコピーしない。

## 追加・更新

1. `feeds` に `id`、`name`、`url` を設定する。IDは一意で正規表現 `^[a-z0-9][a-z0-9-]{0,63}$` に従う。同じ購読先の更新ではIDを維持する。AWS用のURLは絶対HTTP(S) URLにする。
2. 実際のRSS・Atomでタイトル、日時、リンクと、抜粋に使う `description`、`summary`、`content` を確認する。標準の抽出では抜粋の上限は500文字。選定に十分なら標準抽出を使う。説明生成にも十分ならYAMLの変更で完了する。
3. 専用抽出が必要なら、下記の契約に沿って `extract.mjs` を作る。同じフィードの `digestFilterDescription` に、対象サービスや除外条件など実装した条件を日本語で書く。この説明は公開されるため、認証情報や個人の好みを含めない。
4. `extract.test.mjs` と最小限のフィクスチャを抽出コードの隣に置く。対象と除外条件を確認し、同一リンクを複数候補に分ける場合は `entryKey` の重複と安定性を確認する。形式変更で抽出できない場合はエラーにし、正常に解析して対象がゼロなら空配列を返す。

### 1件のエントリを複数の更新に分ける場合

- 実フィードで、製品・サービス名、更新種別、本文がそれぞれどの要素にあるか確認する。分割後の候補を単独で読み、対象を特定できるタイトルにする。例えば製品名が親見出し、子見出しが `Feature` なら `製品名 / Feature` とする。タイトルだけで対象が分かるフィードはその表記を保つ。
- 親見出しの適用範囲は同階層または上位の次の見出しまでとする。抜粋には該当更新の本文を使い、設定名・既定値・提供段階など判断に必要な記載を残す。
- テストには実フィードの階層を再現した最小例を使う。例えば同じ更新種別を持つ2製品を並べ、各候補のタイトルと抜粋を期待値と照合する。製品名の欠落、直前の製品名の持ち越し、隣の更新の本文混入を検出できるようにする。

## 抽出コードの契約

- `extract.mjs` は `extract({ entries, url })` を名前付きエクスポートする。同期・非同期のどちらでもよい。収集処理が渡す解析済みフィードを使う。仕様は本体ドキュメントの [フィード別の抽出](https://github.com/nizyu/feed-reader/blob/main/docs/configuration.md#フィード別の抽出) でも確認できる。
- `entries` は取得したフィード文書内の項目配列。`url` は文書の最終URL。XMLの名前空間プレフィックスは除去済みで、`link` は配列、属性は `@_` 付き、属性のある要素のテキストは `#text` で参照できる。
- 戻り値は `{ url, title, excerpt, published, entryKey? }` の配列。日時はUNIX時刻のミリ秒、または `null`。同じリンクを異なる候補として残す場合は、フィード内で安定した別々の `entryKey` を付ける。専用抽出はダイジェストの候補に使われ、通常一覧は標準の抽出で生成される。

## 選定後の本文取得

- 共通ローダーで記事ページから本文Markdownを取得する。共通ローダーで本文や技術的な構造を保持できない場合に専用ローダーを検討する。本文取得は選定後の説明生成にだけ使え、標準抽出とも併用できる。同じURLに複数の更新がある場合、ローダーに渡る識別情報は記事URLだけなので、更新を特定できなければフィード内で抽出した抜粋を使う。
- デプロイ側の `body-loaders/<feed-id>/body.mjs` に `export async function readBody(articleUrl, fetchText)` を定義する。通信前にURLのオリジンと記事パスを検証し、信頼する固定配信元から `fetchText(url)` で取得する。該当記事の本文だけを文字列で返し、取得・解析失敗は例外にしてRSS抜粋への切り替えを本体に任せる。説明に使う本文は24,000文字まで。長文は冒頭と末尾が使われる。
- 隣に `body.test.mjs` を置き、`fetchText` を固定応答に差し替えて、期待する本文、対象外URLで通信しないこと、本文欠落時の失敗を確認する。`node --test body-loaders/<feed-id>/body.test.mjs` で実行する。
- ローカルでは `work/body-loaders/` または `FEED_BODY_LOADERS_DIR` で指定した親ディレクトリを使い、`npm run recommend` で確認する。AWSでは推薦Lambdaの `handler.mjs` と同階層に `body-loaders/<feed-id>/body.mjs` を同梱する。デプロイ側の成果物作成手順が実行用モジュールをコピーすることを確認する。

## 削除と検証

- 削除時はYAMLの該当項目を取り除き、同じIDの専用抽出・本文取得モジュールとテストを整理する。収集Lambdaと推薦Lambdaの次の成果物に削除済みのコードが残らないことを確認する。
- 専用抽出はデプロイ側だけで `node --test extractors/<feed-id>/extract.test.mjs` を実行できる。feed-reader 本体のチェックアウトがある場合は、デプロイ先を指さないローカル実行として、`READER_CONFIG_URI` と `FEED_EXTRACTORS_DIR` に設定ファイルと `extractors/` 自体の絶対パスを指定し、本体から `npm run feeds:refresh` で確認できる。
- AWS用の成果物には `handler.mjs` と同じ階層の `extractors/<feed-id>/extract.mjs` に実行用コードを配置する。外部依存は事前にバンドルし、設定・テスト・フィクスチャは収集Lambdaのディレクトリ外に置く。
