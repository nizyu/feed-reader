# 設定とフィード管理

## フィードの追加・削除

追加するときは `config.yaml` の `feeds` に項目を追記します。

```yaml
feeds:
  - id: google-cloud-updates
    name: Google Cloud Release Notes
    url: https://cloud.google.com/feeds/gcp-release-notes.xml
    # 専用抽出コードの条件を記録する例
    digestFilterDescription: |-
      Google Kubernetes Engine と Cloud Run の更新を候補にします。
      対象サービスの更新は変更種別を問わず含めます。
```

`url` にはRSS・AtomのURLを、`name` には購読一覧に表示する名前を指定します。`id` は先頭が小文字の英字または数字で、小文字の英数字とハイフンを使った64文字以内の一意な値にします。公開RSSのパスと専用抽出コードの選択に使うため、同じ購読先の名前やURLを変更するときも `id` は引き継いでください。削除するときは該当する項目を消し、購読先がなくなったら `feeds: []` にします。

- **ローカル**では、ルートの `config.yaml`（または `READER_CONFIG_URI` で指定した設定）を編集し、`npm run feeds:refresh` を実行してブラウザーを再読み込みします。ダイジェストにも反映する場合は、収集後に `npm run recommend` を実行します。
- **AWS**では、デプロイ側の `config.yaml`（このリポジトリで試す場合は `work/infra/config.yaml`）を編集し、Terraformを適用します。次回の収集で追加分のRSSが生成され、削除分の保存済みRSSが取り除かれます。すぐに反映する場合は収集Lambdaを手動実行し、ダイジェストも更新する場合は続けてダイジェストLambdaを実行します。

専用抽出コードも追加・変更・削除する場合は、[フィード別の抽出](#フィード別の抽出)を参照してください。AWSへ反映する際は、配布済みの収集Lambdaに抽出コードを同梱してTerraformを適用します。

## 記事の外部アクション

`config.yaml` のトップレベルの `externalActions` を指定すると、通常の記事とダイジェストの各記事に表示する外部サービスと順序を変更できます。

```yaml
externalActions:
  - chatgpt
  - raindrop
  - hatena
```

省略時（または `null`）は上記の順序です。不要な項目を取り除くか、`externalActions: []` で外部サービスへのリンクをすべて非表示にできます（共有・URLコピーは残ります）。同じIDの重複、未対応のIDは設定エラーになります。

| ID | 操作と渡す情報 |
| --- | --- |
| `chatgpt` | 既存の要約用プロンプトと元記事URLをChatGPTに渡す |
| `raindrop` | Raindrop.ioの追加画面に元記事URLとタイトルを渡す |
| `hatena` | はてなブックマークの追加画面に元記事URLとタイトルを渡す |

共有・URLコピーは `externalActions` の設定とは独立しており、各記事にアイコンを1つ表示します。Web Share APIが使える場合は共有アイコンを表示し、クリックするとOS/ブラウザーの共有先に元記事URL、タイトル、表示中の紹介文（あれば）を渡します。非対応の場合はURLコピーアイコンを表示し、共有が失敗した場合もURLコピーにフォールバックします。共有をキャンセルした場合は何もしません。クリップボードも利用できなければ記事URLを選択して手動コピーできます。

外部サービスに移動した先でログイン・保存を行います。feed-readerはブックマークや保存済み状態を保持せず、APIやOAuthも使用しません。紹介文はWeb Shareで渡しますが、Raindrop.io・はてなブックマークのリンクでは渡しません（追加画面が対応するパラメーターのみ使用）。共有先によって受け取る項目は異なります。

ローカルでは設定変更後にブラウザーを再読み込み、AWSではTerraformを適用します。公開の `external-actions.json` には選択したIDの配列のみが配信されます。既存の `feeds.json` や非公開の収集・ダイジェスト設定は変更しません。任意のURLやプロンプトを設定する機能は設けず、新しいサービスはコード側のアクションとして追加します。

## フィード別の抽出

通常の一覧にはRSS・Atomの項目が表示されます。AIダイジェストには各項目のタイトルと概要が渡り、フィードIDに対応する専用コードがあれば、その抽出結果を候補に使います。例えば、日付単位のAtomを更新内容ごとに分けられます。

フィード追加の調査と実装は [`$add-feed` Skill](../.agents/skills/add-feed/SKILL.md) で依頼できます。試作はGit管理外の `work/extractors/<feed-id>/` に置けます。本番で使うコード、テスト、フィクスチャはデプロイ側のリポジトリで管理します。

デプロイ用リポジトリで使うには、本体から `.agents/skills/add-feed/` をデプロイ側の同じパスへコピーします。デプロイ側を作業ディレクトリにしてCodexを開き、`$add-feed` でフィードの追加・更新・削除を依頼できます。スキルはTerraformが参照する設定ファイルを探し、必要に応じてデプロイ側の抽出コードも更新します。

専用の抽出条件は `feeds[].digestFilterDescription` に日本語で記録できます。設定すると、各フィードの一覧上部に「ダイジェストの選出条件」として表示されます。実際の絞り込みは抽出コードが行います。説明は `feeds.json` で配信されるため、公開可能な内容を書いてください。

専用コードは `<feed-id>/extract.mjs` の名前で置き、`extract({ entries, url })` を名前付きでエクスポートします。入力の `entries` はRSS・Atomの解析済み項目で、名前空間プレフィックスを除去しています。`link` は配列、属性は `@_` 付き、属性のある要素のテキストは `#text` で参照できます。`url` はリダイレクト先を含む取得後のフィードURLです。非同期の抽出関数も使えます。

戻り値は候補の配列です。各候補にはリンクの `url`、`title`、`excerpt`、公開日時の `published`（UNIX時刻のミリ秒、または不明なら `null`）を含めます。日付不明の候補はダイジェストの対象外です。同じリンクを持つ複数の更新を残す場合は、それぞれにフィード内で安定した `entryKey` を付けます。省略するとリンクで重複排除します。フィード名は購読設定から入ります。専用コードが未登録なら標準の抽出処理を使います。専用コードでの抽出だけが失敗した場合、通常一覧は更新し、AI候補はそのフィードの前回分を保持します。

```sh
export FEED_EXTRACTORS_DIR=/path/to/deploy-repository/extractors
npm run feeds:refresh
```

AWS では収集 Lambda の `handler.mjs` の隣に `extractors/<feed-id>/extract.mjs` を配置してください。Terraform がディレクトリ全体を ZIP 化します。抽出コードは実行時に読み込まれます。外部依存がある場合は各 extract.mjs にバンドルしてください。

## 環境変数

| 環境変数 | 既定値・省略時の動作 | 用途 |
| --- | --- | --- |
| `READER_CONFIG_URI` | カレントディレクトリの `config.yaml` | ファイルパスまたは `s3://bucket/key` を指定します。YAMLとJSONを読み込めます。AWS上のLambdaではTerraformが非公開S3のURIを設定します。 |
| `AWS_PROFILE` | アプリ側では未指定。AWS SDKの標準の認証情報探索を使用 | ローカルからBedrockやS3を呼び出すときの認証プロファイル。Lambdaでは実行ロールを使用します。 |
| `AWS_REGION` | アプリ側では未指定。AWS SDKが共有設定などから解決 | ローカルからS3の設定を読むときのリージョン。Bedrockは `recommendations.region` を使います。 |
| `FEED_EXTRACTORS_DIR` | `work/extractors/`。既定のディレクトリがなければ全フィードで標準の抽出処理を使用 | ローカルの `npm run feeds:refresh` が、フィード別の抽出コードを探すパス。Lambda は ZIP 内の extractors/ を参照します。 |

```sh
export READER_CONFIG_URI=/path/to/config.yaml
npm run feeds:refresh
npm run dev

# 非公開S3に置いた設定をローカルから使う場合
export READER_CONFIG_URI=s3://private-bucket/path/config.yaml
export AWS_PROFILE=my-profile
export AWS_REGION=us-east-1
npm run feeds:refresh
```

収集、生成、表示には同じ設定URIを使います。ローカル実行ではS3から設定を読んだ場合も、成果物は `work/data/` に書き出します。実際の設定を `public/` や `work/artifact/site/` に置かないでください。

## YAMLの設定項目と既定値

[config.example.yaml](../config.example.yaml) はローカル用、[config.aws.example.yaml](../config.aws.example.yaml) はTerraform用です。モデルの選択肢は両サンプルにコメントで記載しています。

| 設定 | 既定値・省略時の動作 |
| --- | --- |
| `feeds` | 必須のリスト。購読先がなければ `[]` を指定 |
| `feeds[].id` | ローカルの外部フィードではURLから生成。AWSでは明示指定が必須 |
| `feeds[].name` / `url` | 必須。表示名は公開されます。AWSの購読元URLには絶対HTTP(S) URLを指定 |
| `feeds[].digestFilterDescription` | 省略可。既定値は空。ダイジェストの選出条件を説明する公開用の文章 |
| `externalActions` | 省略可。既定値は `[chatgpt, raindrop, hatena]`。公開用の外部サービスIDと順序 |
| `recommendations` | 省略可。AWSでは省略するとダイジェスト生成を無効化 |
| `recommendations.region` | `us-east-1` |
| `recommendations.modelId` | `us.openai.gpt-6-luna` |
| `recommendations.selectionPrompt` | ダイジェストを有効にする場合に必須。既定値なし。関心のある話題と記事の選定基準 |
| `recommendations.maxCandidates` | 省略可。既定値は `100`。直近24時間の重複と保持期間内の選出済み記事を除き、新しい順にAIへ渡す候補数の上限 |
| `recommendations.maxRecommendations` | 省略可。既定値は `3`。ダイジェストで選ぶ記事数の上限 |
| `recommendations.historyDays` | 省略可。既定値は `7`。ダイジェストの保持期間を日数（正の整数）で指定 |
| `recommendations.descriptionInstructions` | 省略可。既定値は空。公開用の紹介文の文体・着眼点・改行を含む構成 |
| `outputBucket` | ローカルでは不要。TerraformがLambda用の非公開設定に配信用バケット名を設定 |

`modelId: google.gemma-4-31b` を指定すると、Gemma 4 31BをBedrock MantleのChat Completions APIで呼び出します。
既存のモデルは引き続きConverse APIを利用します。MantleでもAWS SDKの認証情報（Lambda実行ロールやローカルのAWS_PROFILE）でSigV4署名するため、APIキーは不要です。
AWSの推薦ロールはデフォルトプロジェクトの `bedrock-mantle:CreateInference` を指定モデルに限って許可します。
Gemmaから戻す場合は以前のmodelIdに戻してTerraformを適用してください。

プロンプトはYAMLの `|-` で複数行にできます。選定時には `selectionPrompt` を、紹介文の生成時には記事タイトル・概要と `descriptionInstructions` を使います。`descriptionInstructions` が空の場合は短い一文で生成します。おすすめ理由に使いたい関心事は、公開できる範囲で `descriptionInstructions` に書いてください。紹介文は公開RSSに含まれるため、`descriptionInstructions` には公開可能な内容を書いてください。件数の上限、候補ID、応答形式はアプリ側で検証します。

ダイジェストの紹介文はMarkdownで表示できます。例えば `### 背景・課題` の見出し、`**重要な変更**` の太字、`- 項目` の箇条書き、数字付きリスト、インラインコードを利用できます。記事タイトルとリンクは別途表示されるため、紹介文には不要です。生成文中のHTMLは実行せず、リンクや画像も表示用の要素に変換しません。過去のテキスト形式の紹介文も引き続き読めます。通常の購読フィードの概要は従来通りプレーンテキストです。

件数の上限は正の整数で指定します。選定に渡す候補が `maxRecommendations` より少ない場合は、その候補数が選出の上限になります。候補数や選出数を増やすと、Bedrockに渡す入力や生成する紹介文が増えます。

## ローカル表示とダイジェスト履歴

ダイジェストは `work/data/daily.xml` に保存されます。`npm run dev:recommend` で収集、生成、開発サーバーの起動をまとめて実行できます。

収集済みのRSSは `work/data/feeds/` に置かれます。収集が失敗したフィードは、前回分があれば表示されます。PWAの動作は `npm run build:web && npm run preview` で確認できます。

PWAは起動に必要なファイルをブラウザーにキャッシュします。購読一覧や記事の読み込みには接続が必要です。

「今日のおすすめ」を開くと、過去のダイジェストが日本時間の日付ごとに新しい順で並びます。既定の保持期間は7日間です。設定を変更すると、次に生成が成功したときに期限を過ぎた項目が取り除かれます。
保持期間内に選出・公開済みの記事は次回のAI選定前に除外し、並行実行などで同じ記事が選ばれた場合も履歴統合時に新しい項目を1件だけ残します。
同一URLを複数の更新に分けた候補は専用抽出の `entryKey` を区別します。通常の候補は記事URLを使います。
公開RSSの `fr:articleId` は候補の識別子のSHA-256で、元の専用キーは公開しません。
旧版のダイジェストにはこの識別子がないため、URLとタイトルの一致で照合します（タイトルやURLが変わった旧項目・異なるURLの関連記事は統合されません）。

Bedrockの呼び出しは `recommendations.timeoutMs`（既定150000ミリ秒）で打ち切ります。
出力トークン上限は `maxTokens`（既定2048）とJSON再試行用の `retryMaxTokens`（既定4096）で調整できます。
AWSでは選出・紹介文生成・再試行を合わせてLambdaの実行時間に収める必要があります。

## 外部フィードの収集

`feedCollection` は省略できます。正の整数で `maxPages`（初回を含め既定5ページ）、
`timeoutMs`（ページごとに既定8000ミリ秒）、`maxResponseBytes`（ページごとに既定2000000バイト）を指定できます。
収集時はRSSまたはAtomの `rel="next"` を初回応答と同じオリジン内でたどります。
取得できたページから記事をまとめ、重複する記事は先に取得したものを使います。
途中で取得やXML解析に失敗したときは、次の収集に成功するまで前回のスナップショットを使います。

`maxArticleAgeDays` を設定すると、収集時点から指定日数より古い日付付き記事を一覧とダイジェスト候補から除外します。
省略時は日付で絞りません。日付のない記事は一覧に残り、ダイジェストの候補には別途直近24時間の条件が適用されます。
収集が成功したときは、取得先から消えた記事も一覧から消えます。

### 選定記事の本文を説明生成に使う

選定した記事は、原則として記事ページの本文を抽出し、Markdownに変換します。
フィード専用の本文取得処理が必要な場合は、ローカルは `work/body-loaders/<feed-id>/body.mjs`（親ディレクトリを
`FEED_BODY_LOADERS_DIR` で変更可）、AWSは推薦Lambdaの `handler.mjs` と同階層の
`body-loaders/<feed-id>/body.mjs` にデプロイ側のモジュールを配置します。
`export async function readBody(articleUrl, fetchText)` から説明用のテキストを返します。
信頼する配信元のホストと記事パスをモジュール側で限定し、通信には
`fetchText(url)` を使います（公開アドレスのHTTP(S)、リダイレクト禁止、1,000,000バイトまで）。
本文取得のタイムアウトは `recommendations.articleFetchTimeoutMs`（既定10,000ミリ秒）です。
ローダー未配置時は共通の本文抽出を使います。同じリンクを複数の更新に分けた候補や
更新箇所を示すフラグメント付きの専用抽出候補には、該当更新のRSS抜粋を使います。
本文取得に失敗した記事もRSS抜粋で説明します。生成時に取得した本文とRSS抜粋を区別してモデルに渡し、
RSS抜粋だけの場合は、入力にない数値・手順・運用上の示唆などを推測せず、確認できた事実に限定するよう指示します。
この制約は `descriptionInstructions` の構成指定より優先されます。
本文は24,000文字まで使い、上限を超えるときは
冒頭と末尾を残します。本文取得と説明生成は記事ごとに行い、同時に最大4件処理します。

推薦Lambdaの `RSS published` ログは、`candidateFeeds` にフィードごとの保存件数・直近24時間の件数・
重複排除後の件数・選出済みとして除外した件数（`alreadyRecommended`）・モデルに渡した件数を出力します。`bedrock` には選定・説明生成ごとの呼び出し回数、
トークン使用量、終了理由、リクエストエラー数とリクエスト所要時間の合計を記録します。
説明生成は並列なので、リクエスト時間の合計とは別に、実行全体の経過時間も出力します。
