# 読む棚

React + TypeScriptの個人用RSS / Atomリーダーです。通常フィードは1時間ごとに収集し、AIダイジェストは12時間ごとに生成します。リーダーはCloudFront経由で生成済みのファイルを読みます。

## ローカル起動

Node.js 24で、リポジトリ直下の `config.yaml` に購読先とAIダイジェストの設定を書きます。

```sh
cp config.example.yaml config.yaml
npm ci
npm run feeds:refresh
npm run dev
```

収集したフィードは `.reader/cache/feeds/` に保存します。個別の取得に失敗した場合は前回分を表示します。画面の「更新」で生成済みファイルを読み直せます。`npm run build && npm run preview` でPWAも確認できます。

AIダイジェストを試す場合は、同じファイルの `recommendations` を設定し、`npm run recommend` を実行します。`npm run dev:recommend` は収集、ダイジェスト生成、開発サーバー起動を順に行います。

`config.example.yaml` はローカル用、`config.aws.example.yaml` はデプロイ用リポジトリのTerraform入力用です。

### 環境変数

| 変数 | 用途 |
| --- | --- |
| `READER_CONFIG_URI` | 設定の参照先。未指定時は作業ディレクトリの `config.yaml`。ファイルパスはローカルから、`s3://バケット名/オブジェクトキー` はS3から読み込みます。YAMLとJSONを読み込めます。AWS上のLambdaにはTerraformがS3 URIを設定します。 |
| `AWS_PROFILE` | ローカルからS3またはBedrockを呼ぶ際に使うAWS認証プロファイル。Lambdaでは実行ロールを使います。 |
| `AWS_REGION` | ローカルからS3の設定を読む際のAWSリージョン。Bedrockには `recommendations.region` を使います。 |

```sh
export READER_CONFIG_URI=/path/to/config.yaml
npm run feeds:refresh
npm run dev

# S3上にある同じ形式の設定を使う場合
export READER_CONFIG_URI=s3://private-bucket/path/config.yaml
export AWS_PROFILE=my-profile
export AWS_REGION=us-east-1
npm run feeds:refresh
```

設定の参照先を変えるときは、収集と表示で同じ値を使ってください。ローカル実行では設定をS3から読んだ場合も、収集結果は `.reader/cache/`、ダイジェストは `.reader/daily.xml` に書き出します。ローカル実行用の設定に `outputBucket` は不要です。ローカルの設定ファイルは `public/` や `dist/` の外に置きます。旧ローカル設定の `.reader/feeds.json` と `.reader/recommendations.json` を使っていた場合は、値をそれぞれ `config.yaml` の `feeds` と `recommendations` に移してください。

選定は保存済みの直近24時間分の記事と好みを使います。公開する記事の説明は、選定した記事のタイトルと概要から別のリクエストで作成します。公開ファイルには購読元のURLや好みの設定を入れず、記事タイトル、公開日時、原文リンク、生成した記事の説明を載せます。 `.reader/` はGitと公開用の `dist/` の対象外です。

## npmスクリプト

| コマンド | 用途 |
| --- | --- |
| `npm run dev` | 開発サーバーを起動し、収集済みのRSSを表示 |
| `npm run preview` | ビルド済みのPWAをローカルで確認 |
| `npm run feeds:refresh` | 通常フィードをローカルで収集 |
| `npm run recommend` | 収集済みの記事からAIダイジェストをローカルで生成 |
| `npm run dev:recommend` | 収集、ダイジェスト生成、開発サーバー起動を順に実行 |
| `npm run typecheck` | TypeScriptの型を検査 |
| `npm run build` | PWAとフィード収集Lambdaをまとめてビルド |
| `npm run build:web` | PWAのみビルド（`dist/`） |
| `npm run build:collector` | フィード収集Lambdaのみビルド（`.reader/feed-deploy/`） |
| `npm run build:recommend` | AIダイジェスト生成Lambdaをビルド（`.reader/deploy/`） |

## AWSへのデプロイ

別リポジトリでAWSプロバイダー、認証情報、Terraform stateを管理します。アプリをデプロイ用リポジトリの `artifacts/feed-reader/` にチェックアウトし、モジュールと同じコミットで `npm ci && npm run build` を実行します。購読先とAIの好みは、AWS用サンプル `config.aws.example.yaml` をデプロイ用リポジトリにコピーした `config.yaml` で管理します。AIダイジェストを有効にするときは `npm run build:recommend` も実行します。

```hcl
provider "aws" {
  alias  = "edge"
  region = "us-east-1"
}

locals {
  reader = yamldecode(file("${path.module}/config.yaml"))
}

module "feed_reader" {
  source    = "git::https://github.com/nizyu/feed-reader.git//infra?ref=<commit-sha>"
  providers = { aws = aws.edge }

  site_directory           = "${path.root}/artifacts/feed-reader/dist"
  feed_collector_directory = "${path.root}/artifacts/feed-reader/.reader/feed-deploy"
  archive_output_directory = "${path.root}/.terraform/feed-reader"
  feeds                    = local.reader.feeds
  recommendations          = try(local.reader.recommendations, null)

  # AIダイジェストを有効にする場合に指定します。
  # recommendations_directory = "${path.root}/artifacts/feed-reader/.reader/deploy"

  # 認証などのviewer-request処理が必要なら呼び出し元でLambda@Edgeを用意します。
  # viewer_request_lambda_arn = aws_lambda_function.viewer_auth.qualified_arn

  # 独自ドメインを使う場合は両方を指定します。
  # cloudfront_aliases  = ["reader.example.com"]
  # acm_certificate_arn = aws_acm_certificate_validation.reader.certificate_arn
}
```

`<commit-sha>` をビルドしたコミットに置き換えます。 `terraform init` の後にZIP出力先を作成し、planとapplyを実行します。別ジョブで適用する場合は同じビルド成果物とZIPを渡してください。購読先・モデル・好みを変更した場合は、YAMLを編集してTerraformを適用します。LambdaのコードZIPは設定を含まないため、設定変更だけなら再ビルドは不要です。 Terraformは1つのYAMLから各Lambdaに必要な設定だけをJSONとして書き出し、対応するS3 URIを各Lambdaの `READER_CONFIG_URI` に設定します。各Lambdaの設定読み取り権限は、自分が使うS3オブジェクトに限定します。 Terraformは生成するAWS用設定に `outputBucket` として配信用S3バケット名を追加します。各Lambdaに渡すアプリ独自の環境変数は設定の参照先を示す `READER_CONFIG_URI` だけです。ダイジェストは `outputBucket` の `summaries/daily.xml` に保存します。元のフィードURLと好みはS3の `private/config/` だけに配置し、公開する購読一覧には表示名と生成済みファイルのパスだけを含めます。YAML・Terraformのstateと保存したplanには設定値が含まれ得るため、非公開で保管してください。

### 更新時刻と権限

- 通常フィードは毎時00分に収集します。初回のスケジュールを待たずに表示したい場合は、フィード収集Lambdaをテスト実行できます。購読先を削除すると、次の収集ジョブが対応する公開RSSを削除します。有効な購読先の取得が失敗した場合は前回分を保持します。
- AIダイジェストは日本時間の **07:05 / 19:05** に実行し、成功時に `/summaries/daily.xml` を差し替えます。最初に収集Lambdaを実行してから生成Lambdaをテスト実行できます。
- 収集Lambdaは公開RSSと非公開の集約ファイルに書き込みます。生成Lambdaは集約ファイルを読み、選択したBedrockモデルを呼び出し、ダイジェスト1件を書き込みます。CloudFrontのOACは非公開S3を読み取りますが、 `private/` 以下への読み取りはバケットポリシーで拒否します。
- クロスリージョン推論を使う場合はTerraformの実行ロールに `bedrock:GetInferenceProfile` が必要です。AWS Marketplace経由のモデルを使う場合は、初回利用の手続きをAWSアカウント側で済ませます。[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

### CloudFrontと既存環境の移行

`viewer_request_lambda_arn` の既定値は未指定で、CloudFrontの配信物は公開されます。認証を継続する環境では、同一アカウントの `us-east-1` にあるLambda@Edgeの**発行済みバージョンARN**を渡してください。ACM証明書も `us-east-1` で発行済みのものを渡し、呼び出し側で `cloudfront_domain_name` と `cloudfront_hosted_zone_id` を使ってDNSレコードを管理できます。

既存環境のモジュール入力から `api_directory` と `auth_sha256` を外し、 `feed_collector_directory` と `feeds` を指定します。既存の内蔵認証Lambdaを引き継ぐ場合は、関数と実行ロールを呼び出し元の管理に移してから、バージョンARNを渡してください。破棄する場合は、CloudFrontからの関連付け解除後にLambda@Edgeのレプリカ削除を待ってからTerraformを再適用する必要がある場合があります。planで配信・認証の変更を確認してから適用してください。
