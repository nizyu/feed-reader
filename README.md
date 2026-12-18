# feed-reader

RSS・Atomの購読先をまとめて読める、セルフホスト向けのフィードリーダーです。ブラウザーで使えるほか、対応ブラウザーではPWAとしてインストールできます。Amazon Bedrockを使うと、自分の関心に合った記事をダイジェストにできます。

まずは [ローカルで起動](#ローカルで起動)できます。AWSに設置する場合は [デプロイ手順](#awsへデプロイ)を参照してください。

## ローカルで起動

前提は Node.js 24 と npm です。フィード閲覧だけなら AWS のアカウントや認証情報は不要です。クローンしたリポジトリのルートで次を実行します。既存の `config.yaml` がある場合はコピーの行を省略してください。

```sh
npm ci
npm run work:init
cp config.example.yaml config.yaml
npm run feeds:refresh
npm run dev
```

Viteが表示したURL（通常は `http://localhost:5173`）を開きます。設定サンプルには Zenn と同梱の確認用フィードが入っています。購読先を変える場合は [フィードの追加・削除](#フィードの追加削除)を参照してください。

収集済みのRSSは `work/data/feeds/` に置かれます。収集が失敗したフィードは、前回分があれば表示されます。PWAの動作は `npm run build:web && npm run preview` で確認できます。

PWAは起動に必要なファイルをブラウザーにキャッシュします。購読一覧や記事の読み込みには接続が必要です。

### AIダイジェストを試す

`recommendations.selectionPrompt` を編集し、Bedrockを呼び出せるAWS認証情報で `npm run recommend` を実行します。ダイジェストは `work/data/daily.xml` に保存されます。`npm run dev:recommend` で収集、生成、開発サーバーの起動をまとめて実行できます。

「今日のおすすめ」を開くと、過去のダイジェストが日本時間の日付ごとに新しい順で並びます。「すべての記事」には最新回だけが入ります。既定の保持期間は7日間です。設定を変更すると、次に生成が成功したときに期限を過ぎた項目が取り除かれます。

ローカルの生成処理を強制終了して `work/data/daily.xml.lock` が残った場合は、ほかに生成処理が動いていないことを確認してから、その空ディレクトリを取り除いて再実行してください。

### Bedrockがアクセスを拒否する場合

ローカルで `AccessDeniedException` が出た場合は、まず `aws sts get-caller-identity` を同じ `AWS_PROFILE` で実行し、想定したAWSアカウントとロールか確認します。ローカルではその認証主体に `bedrock:InvokeModel` が必要です。既定の `us.openai.gpt-6-luna` には、米国内クロスリージョン推論プロファイルと、送信元・送信先リージョンの基盤モデルに対する権限が必要です。AWS OrganizationsのSCPや権限境界で拒否されていないかも確認してください。初回利用時はアカウント側のモデル利用開始手続きも確認します。[クロスリージョン推論のIAM要件](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html)・[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

`npm run recommend` は失敗した処理とAWSのリクエストIDを表示します。アクセス拒否の場合はAWSのエラーメッセージも表示します。エラーが `read configuration` で起きる場合は、S3から設定を読む主体にその設定ファイルへの `s3:GetObject` があるか確認してください。

gpt-oss-20bでは、選定と説明生成の最終回答をまずJSONで要求し、アプリ側で検証します。形式や記事IDが不正な場合は、その段階だけ候補IDの一覧または記事ごとの短文に切り替えます。説明の入力は記事タイトルと概要だけです。

Bedrockの出力が途中で切れた場合や、指定した形式に合わない場合、記事の選定または説明生成を出力上限を増やして1回だけ再試行します。再試行も失敗した場合は、失敗した段階と停止理由を表示し、前回のダイジェストを保持します。

### 環境変数

| 環境変数 | 既定値・省略時の動作 | 用途 |
| --- | --- | --- |
| `READER_CONFIG_URI` | カレントディレクトリの `config.yaml` | ファイルパスまたは `s3://bucket/key` を指定します。YAMLとJSONを読み込めます。AWS上のLambdaではTerraformが非公開S3のURIを設定します。 |
| `AWS_PROFILE` | アプリ側では未指定。AWS SDKの標準の認証情報探索を使用 | ローカルからBedrockやS3を呼び出すときの認証プロファイル。Lambdaでは実行ロールを使用します。 |
| `AWS_REGION` | アプリ側では未指定。AWS SDKが共有設定などから解決 | ローカルからS3の設定を読むときのリージョン。Bedrockは `recommendations.region` を使います。 |
| `FEED_EXTRACTORS_DIR` | `work/extractors/`。既定のディレクトリがなければ全フィードで標準の抽出処理を使用 | ローカルの `npm run feeds:refresh` と `npm run build:collector` が、フィード別の抽出コードを探すパス。Lambdaではビルド済みのコードを使用します。 |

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

### YAMLの設定項目と既定値

`config.example.yaml` はローカル用、`config.aws.example.yaml` はTerraform用です。モデルの選択肢は両サンプルにコメントで記載しています。

| 設定 | 既定値・省略時の動作 |
| --- | --- |
| `feeds` | 必須のリスト。購読先がなければ `[]` を指定 |
| `feeds[].id` | ローカルの外部フィードではURLから生成。AWSでは明示指定が必須 |
| `feeds[].name` / `url` | 必須。表示名は公開されます。AWSの購読元URLには絶対HTTP(S) URLを指定 |
| `feeds[].digestFilterDescription` | 省略可。既定値は空。ダイジェストの選出条件を説明する公開用の文章 |
| `recommendations` | 省略可。AWSでは省略するとダイジェスト生成を無効化 |
| `recommendations.region` | `us-east-1` |
| `recommendations.modelId` | `us.openai.gpt-6-luna` |
| `recommendations.selectionPrompt` | ダイジェストを有効にする場合に必須。既定値なし。関心のある話題と記事の選定基準 |
| `recommendations.maxCandidates` | 省略可。既定値は `100`。直近24時間の重複を除いた記事から、新しい順にAIへ渡す候補数の上限 |
| `recommendations.maxRecommendations` | 省略可。既定値は `3`。ダイジェストで選ぶ記事数の上限 |
| `recommendations.historyDays` | 省略可。既定値は `7`。ダイジェストの保持期間を日数（正の整数）で指定 |
| `recommendations.descriptionInstructions` | 省略可。既定値は空。公開用の紹介文の文体や着眼点 |
| `outputBucket` | ローカルでは不要。TerraformがLambda用の非公開設定に配信用バケット名を設定 |

プロンプトはYAMLの `|-` で複数行にできます。選定時には `selectionPrompt` を、紹介文の生成時には記事タイトル・概要と `descriptionInstructions` を使います。紹介文は公開RSSに含まれるため、`descriptionInstructions` には公開可能な内容を書いてください。件数の上限、候補ID、応答形式はアプリ側で検証します。

既存の設定を移行する場合は、旧 `preferencePrompt` と `selectionInstructions` の内容を `selectionPrompt` にまとめてから、旧2項目を削除してください。AWSでは、ダイジェストLambdaを再ビルドし、移行済みの設定と一緒にTerraformで反映します。

件数の上限は正の整数で指定します。選定に渡す候補が `maxRecommendations` より少ない場合は、その候補数が選出の上限になります。候補数や選出数を増やすと、Bedrockに渡す入力や生成する紹介文が増えます。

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

専用抽出コードも追加・変更・削除する場合は、[フィード別の抽出](#フィード別の抽出)を参照してください。AWSへ反映する際は、Terraformを適用する前に `npm run build:collector` で収集Lambdaを再ビルドします。

## フィード別の抽出

通常の一覧にはRSS・Atomの項目が表示されます。AIダイジェストには各項目のタイトルと概要が渡り、フィードIDに対応する専用コードがあれば、その抽出結果を候補に使います。例えば、日付単位のAtomを更新内容ごとに分けられます。

フィード追加の調査と実装は [`$add-feed` Skill](.agents/skills/add-feed/SKILL.md) で依頼できます。試作はGit管理外の `work/extractors/<feed-id>/` に置けます。本番で使うコード、テスト、フィクスチャはデプロイ側のリポジトリで管理します。

専用の抽出条件は `feeds[].digestFilterDescription` に日本語で記録できます。設定すると、各フィードの一覧上部に「ダイジェストの選出条件」として表示されます。実際の絞り込みは抽出コードが行います。説明は `feeds.json` で配信されるため、公開可能な内容を書いてください。

専用コードは `<feed-id>/extract.mjs` の名前で置き、`extract({ entries, url })` を名前付きでエクスポートします。入力の `entries` はRSS・Atomの解析済み項目で、名前空間プレフィックスを除去しています。`link` は配列、属性は `@_` 付き、属性のある要素のテキストは `#text` で参照できます。`url` はリダイレクト先を含む取得後のフィードURLです。非同期の抽出関数も使えます。

戻り値は候補の配列です。各候補にはリンクの `url`、`title`、`excerpt`、公開日時の `published`（UNIX時刻のミリ秒、または不明なら `null`）を含めます。日付不明の候補はダイジェストの対象外です。同じリンクを持つ複数の更新を残す場合は、それぞれにフィード内で安定した `entryKey` を付けます。省略するとリンクで重複排除します。フィード名は購読設定から入ります。専用コードが未登録なら標準の抽出処理を使います。専用コードでの抽出だけが失敗した場合、通常一覧は更新し、AI候補はそのフィードの前回分を保持します。

```sh
export FEED_EXTRACTORS_DIR=/path/to/deploy-repository/extractors
npm run feeds:refresh
npm run build:collector
```

ビルドは各抽出モジュールを収集Lambdaの `work/artifact/feed-collector/handler.mjs` に組み込みます。ローカル実行とビルドには同じ抽出コードを指定し、依存パッケージがある場合はデプロイ側でビルド前にインストールしてください。AWSではTerraformがこの成果物を既存の収集Lambdaに配備します。

## テスト

GitHub Actionsは、PRの作成時とPRブランチへのコミット追加時に、Node.jsのテスト、サイトとLambdaのビルド、Terraformの検証とモックテストを実行します。

`npm test` で、推薦のJSON検証と代替出力、設定ファイルの読み込み、フィード収集と失敗時の保持を確認できます。テストはAWSや外部フィードに接続しません。

公開用の `feeds.json` は、ローカルとTerraformで同じ [テストデータ](test/fixtures/public-feeds.json) を使って検証します。AWS側のテストにはモックプロバイダーを使います。

```sh
npm run work:init
npm run build
terraform -chdir=infra init -backend=false
terraform -chdir=infra test
```

## 作業ディレクトリ

`npm run work:init` で、Git管理外の `work/` に次のディレクトリを作成します。

| ディレクトリ | 内容 |
| --- | --- |
| `work/data/` | ローカルで取得したRSS、選定用の集約データ、ダイジェスト |
| `work/artifact/` | ビルド済みのPWAとLambda、Terraformが生成するZIP |
| `work/infra/` | このリポジトリ内でテストデプロイする際のTerraformルート、設定、state |
| `work/extractors/` | ローカルで試作・検証するフィード別の抽出コードとテスト |

## AWSへデプロイ

Terraformと、リソースを作成できるAWS認証情報が必要です。AWS上ではLambdaがフィードを定期収集し、CloudFrontがS3から生成済みファイルを配信します。このリポジトリで試す場合は `work/infra/` をTerraformルートにします。別のデプロイ用リポジトリからも同じモジュールを利用できます。

既定では、CloudFrontのURLを知っている人が購読一覧、記事リンク、生成済みのダイジェストを閲覧できます。アクセスを制限する場合は、初回デプロイ時から `viewer_request_lambda_arn` を設定してください。認証を設定せずに配信する場合は、公開できる購読先と記事リンクを使ってください。

### 成果物をビルド

```sh
npm ci
npm run work:init
npm run build
# AIダイジェストを使う場合のみ
npm run build:recommend
cp config.aws.example.yaml work/infra/config.yaml
```

| コマンド | 成果物 |
| --- | --- |
| `npm run build` | `build:web` と `build:collector` を順に実行 |
| `npm run build:web` | 型チェックとPWAのビルド。出力先は `work/artifact/site/` |
| `npm run build:collector` | 収集Lambdaをビルド。出力先は `work/artifact/feed-collector/` |
| `npm run build:recommend` | ダイジェストLambdaをビルド。出力先は `work/artifact/recommendations/` |
| `npm run typecheck` | TypeScriptの型チェック |

### Terraformルートを作成

`work/infra/config.yaml` を編集します。AIダイジェストを使わない場合は `recommendations` セクションを削除します。次の内容を `work/infra/main.tf` に保存してください。

```hcl
provider "aws" {
  region = "us-east-1"
}

locals {
  reader    = yamldecode(file("${path.module}/config.yaml"))
  artifacts = abspath("${path.root}/../artifact")
  digest    = try(local.reader.recommendations, null)
}

module "feed_reader" {
  source = "../../infra"

  site_directory            = "${local.artifacts}/site"
  feed_collector_directory  = "${local.artifacts}/feed-collector"
  archive_output_directory  = "${local.artifacts}/archives"
  feeds                     = local.reader.feeds
  recommendations           = local.digest
  recommendations_directory = local.digest == null ? null : "${local.artifacts}/recommendations"

  # 閲覧時の認証などを使う場合は、発行済みLambda@EdgeバージョンのARNを設定します。
  # viewer_request_lambda_arn = aws_lambda_function.viewer_auth.qualified_arn

  # 独自ドメインを使う場合は両方を指定します。
  # cloudfront_aliases  = ["reader.example.com"]
  # acm_certificate_arn = aws_acm_certificate_validation.reader.certificate_arn
}

output "url" {
  value = module.feed_reader.url
}
```

別のデプロイ用リポジトリから使う場合は、`source` を `git::https://github.com/nizyu/feed-reader.git//infra?ref=<commit-sha>` に変更します。モジュールと同じリビジョンで成果物をビルドし、`local.artifacts` をその成果物があるディレクトリに変更してください。

TerraformはZIPを `work/artifact/archives/` に作成します。別ジョブで適用する場合は同じビルド成果物とZIPを引き渡してください。

```sh
terraform -chdir=work/infra init
terraform -chdir=work/infra plan
terraform -chdir=work/infra apply
terraform -chdir=work/infra output -raw url
```

`work/infra/` の設定とstateはGit管理外です。既にデプロイした環境を移す場合は、既存のstateとバックエンドを引き継いでください。YAML、state、保存したplanは非公開で管理します。

### Terraformモジュールのリファレンス

作成するリソース、プロバイダー要件、入力の既定値、出力は[モジュールREADME](infra/README.md)を参照してください。

Lambda@Edgeを使う場合は、CloudFrontと同一アカウントの `us-east-1` にある発行済みバージョンARNを指定します。独自ドメインには `us-east-1` の発行済みACM証明書を使い、モジュールの `cloudfront_domain_name` と `cloudfront_hosted_zone_id` をDNSレコードの設定に使えます。

### 更新と公開範囲

- 通常フィードは日本時間の毎時00分に収集します。設定から削除した購読先のRSSは次回の収集時に削除されます。
- ダイジェストは日本時間の07:05と19:05に、直近24時間の記事から既定で最大100件を候補とし、最大3件を選びます。公開用の説明は、選ばれた記事の情報だけを使って生成します。既存の `/summaries/daily.xml` に直近 `historyDays` 日分を保持します。
- 通常フィードが2時間、ダイジェストが14時間更新されなければ、画面に「前回分」と表示します。初回のスケジュールを待たずに確認する場合は、収集Lambda、ダイジェストLambdaの順にテスト実行できます。
- Terraformは各Lambdaに必要な設定を非公開S3へ書き出し、配信用バケットをAWS用設定の `outputBucket` に入れます。アプリ独自のLambda環境変数は `READER_CONFIG_URI` だけです。公開する購読一覧には表示名、生成済みRSSのパス、設定されていればダイジェストの選出条件の説明を載せます。CloudFrontから `private/` は読み取れません。
- クロスリージョン推論を使う場合、Terraformを実行するロールには `bedrock:GetInferenceProfile` が必要です。AWS Marketplace経由のモデルはアカウント側で初回利用を済ませます。[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

### 旧ディレクトリからの移行

ローカルの収集結果を引き継ぐ場合は、旧 `.reader/cache/` の中身を `work/data/` に移し、旧 `.reader/daily.xml` を `work/data/daily.xml` に移します。旧 `.reader/feeds.json` と `.reader/recommendations.json` の設定値を使っている場合は、ルートの `config.yaml` にまとめてください。デプロイ側のTerraformには、再ビルドした `work/artifact/` 配下のディレクトリを渡します。

旧構成の `api_directory` や `auth_sha256` を使っている環境は、`feed_collector_directory` と `feeds` を指定します。内蔵の認証Lambdaを引き継ぐ場合は、呼び出し元のTerraformで管理して、バージョンARNを渡してください。
