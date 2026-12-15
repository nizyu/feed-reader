# 読む棚

React + TypeScriptの個人用RSS / Atomリーダーです。通常フィードは1時間ごとに収集し、AIダイジェストは12時間ごとに生成します。リーダーはCloudFront経由で生成済みのファイルを読みます。

## ローカル起動

Node.js 24で以下を実行します。購読先を変更する場合は `feeds.example.json` を `.reader/feeds.json` にコピーして編集します。公開配信で使う購読先には、公開してよい記事と原文リンクを含むフィードを指定してください。

```sh
npm ci
npm run feeds:refresh
npm run dev
```

収集に成功したフィードの一覧を `.reader/cache/feeds/` に保存します。取得に失敗したフィードは前回のファイルで表示します。画面の「更新」で生成済みファイルを読み直せます。 `npm run build && npm run preview` でPWAも確認できます。オンラインで初回読み込みとService Workerのインストールを済ませると、端末に保存済みの記事一覧をオフラインでも開けます。

### AIダイジェストの確認

ローカルでAIダイジェストを生成する場合は、`.reader/recommendations.json` に設定を書きます。

```json
{
  "region": "us-east-1",
  "modelId": "us.openai.gpt-6-luna",
  "preferencePrompt": "AWS上の小規模アプリに役立つ記事を優先してください。"
}
```

```sh
npm run feeds:refresh
npm run recommend
```

各設定項目とモデルIDは `reader.example.yaml` のコメントを参照してください。 `AWS_PROFILE` などでモデルを呼び出せる認証情報を指定します。 `npm run dev:recommend` は購読先を収集し、ダイジェストを生成してから開発サーバーを起動します。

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

別リポジトリでAWSプロバイダー、認証情報、Terraform stateを管理します。アプリをデプロイ用リポジトリの `artifacts/feed-reader/` にチェックアウトし、モジュールと同じコミットで `npm ci && npm run build` を実行します。購読先とAIの好みは `reader.example.yaml` をデプロイ用リポジトリにコピーした `reader.yaml` で管理します。AIダイジェストを有効にするときは `npm run build:recommend` も実行します。

```hcl
provider "aws" {
  alias  = "edge"
  region = "us-east-1"
}

locals {
  reader = yamldecode(file("${path.module}/reader.yaml"))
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

`<commit-sha>` をビルドしたコミットに置き換えます。 `terraform init` の後にZIP出力先を作成し、planとapplyを実行します。別ジョブで適用する場合は同じビルド成果物とZIPを渡してください。購読先・モデル・好みを変更した場合は、YAMLを編集してTerraformを適用します。LambdaのコードZIPは設定を含まないため、設定変更だけなら再ビルドは不要です。元のフィードURLと好みはS3の `private/config/` だけに配置し、公開する購読一覧には表示名と生成済みファイルのパスだけを含めます。YAML・Terraformのstateと保存したplanには設定値が含まれ得るため、非公開で保管してください。

### 更新時刻と権限

- 通常フィードは毎時00分に収集します。初回のスケジュールを待たずに表示したい場合は、フィード収集Lambdaをテスト実行できます。購読先を削除すると、次の収集ジョブが対応する公開RSSを削除します。有効な購読先の取得が失敗した場合は前回分を保持します。
- AIダイジェストは日本時間の **07:05 / 19:05** に実行し、成功時に `/summaries/daily.xml` を差し替えます。最初に収集Lambdaを実行してから生成Lambdaをテスト実行できます。
- 収集Lambdaは公開RSSと非公開の集約ファイルに書き込みます。生成Lambdaは集約ファイルを読み、選択したBedrockモデルを呼び出し、ダイジェスト1件を書き込みます。CloudFrontのOACは非公開S3を読み取りますが、 `private/` 以下への読み取りはバケットポリシーで拒否します。
- クロスリージョン推論を使う場合はTerraformの実行ロールに `bedrock:GetInferenceProfile` が必要です。AWS Marketplace経由のモデルを使う場合は、初回利用の手続きをAWSアカウント側で済ませます。[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

### CloudFrontと既存環境の移行

`viewer_request_lambda_arn` の既定値は未指定で、CloudFrontの配信物は公開されます。認証を継続する環境では、同一アカウントの `us-east-1` にあるLambda@Edgeの**発行済みバージョンARN**を渡してください。ACM証明書も `us-east-1` で発行済みのものを渡し、呼び出し側で `cloudfront_domain_name` と `cloudfront_hosted_zone_id` を使ってDNSレコードを管理できます。

既存環境のモジュール入力から `api_directory` と `auth_sha256` を外し、 `feed_collector_directory` と `feeds` を指定します。既存の内蔵認証Lambdaを引き継ぐ場合は、関数と実行ロールを呼び出し元の管理に移してから、バージョンARNを渡してください。破棄する場合は、CloudFrontからの関連付け解除後にLambda@Edgeのレプリカ削除を待ってからTerraformを再適用する必要がある場合があります。planで配信・認証の変更を確認してから適用してください。
