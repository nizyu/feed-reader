# AWSへデプロイ

Terraformと、リソースを作成できるAWS認証情報が必要です。AWS上ではLambdaがフィードを定期収集し、CloudFrontがS3から生成済みファイルを配信します。このリポジトリで試す場合は `work/infra/` をTerraformルートにします。別のデプロイ用リポジトリからも同じモジュールを利用できます。

既定では、CloudFrontのURLを知っている人が購読一覧、記事リンク、生成済みのダイジェストを閲覧できます。アクセスを制限する場合は、初回デプロイ時から `viewer_request_lambda_arn` を設定してください。認証を設定せずに配信する場合は、公開できる購読先と記事リンクを使ってください。

## 成果物をビルド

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

## Terraformルートを作成

`work/infra/config.yaml` を編集します。AIダイジェストを使わない場合は `recommendations` セクションを削除します。次の内容を `work/infra/main.tf` に保存してください。

```hcl
provider "aws" {
  region = "us-east-1"
}

locals {
  artifacts = abspath("${path.root}/../artifact")
}

module "feed_reader" {
  source = "../../infra"

  site_directory            = "${local.artifacts}/site"
  feed_collector_directory  = "${local.artifacts}/feed-collector"
  archive_output_directory  = "${local.artifacts}/archives"
  reader_config_yaml        = file("${path.module}/config.yaml")
  recommendations_directory = "${local.artifacts}/recommendations"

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

既存の呼び出しでは、個別の `feeds`・`feed_collection`・`recommendations` を `reader_config_yaml` に置き換えます。

別のデプロイ用リポジトリから使う場合は、`source` を `git::https://github.com/nizyu/feed-reader.git//infra?ref=<commit-sha>` に変更します。モジュールと同じリビジョンで成果物をビルドし、`local.artifacts` をその成果物があるディレクトリに変更してください。

TerraformはZIPを `work/artifact/archives/` に作成します。別ジョブで適用する場合は同じビルド成果物とZIPを引き渡してください。

```sh
terraform -chdir=work/infra init
terraform -chdir=work/infra plan
terraform -chdir=work/infra apply
terraform -chdir=work/infra output -raw url
```

`work/infra/` の設定とstateはGit管理外です。既にデプロイした環境を移す場合は、既存のstateとバックエンドを引き継いでください。YAML、state、保存したplanは非公開で管理します。

## Terraformモジュールのリファレンス

作成するリソース、プロバイダー要件、入力の既定値、出力は[モジュールREADME](../infra/README.md)を参照してください。

Lambda@Edgeを使う場合は、CloudFrontと同一アカウントの `us-east-1` にある発行済みバージョンARNを指定します。独自ドメインには `us-east-1` の発行済みACM証明書を使い、モジュールの `cloudfront_domain_name` と `cloudfront_hosted_zone_id` をDNSレコードの設定に使えます。

## CloudFrontのキャッシュ

CloudFrontの最小TTLと既定TTLは0秒、最大TTLは1年です。生成したフィードXMLは `s-maxage=300`、ダイジェストXMLは `s-maxage=600` を返すため、CloudFrontはそれぞれ5分・10分キャッシュできます。ブラウザー向けは `max-age=0` です。既存のXMLには、対応するLambdaが次に書き込んだときに新しいヘッダーが付きます。

`index.html`、`sw.js`、`feeds.json`、`external-actions.json` は再検証し、`assets/` 配下のビルド成果物は1年間キャッシュできます。

## 更新と公開範囲

- 通常フィードは日本時間の毎時00分に収集します。設定から削除した購読先のRSSは次回の収集時に削除されます。
- ダイジェストは日本時間の07:05と19:05に、直近24時間の記事から既定で最大100件を候補とし、最大3件を選びます。公開用の説明は、選ばれた記事の情報だけを使って生成します。既存の `/summaries/daily.xml` に直近 `historyDays` 日分を保持します。
- 通常フィードが2時間、ダイジェストが14時間更新されなければ、画面に「前回分」と表示します。初回のスケジュールを待たずに確認する場合は、収集Lambda、ダイジェストLambdaの順にテスト実行できます。
- Terraformは各Lambdaに必要な設定を非公開S3へ書き出し、配信用バケットをAWS用設定の `outputBucket` に入れます。アプリ独自のLambda環境変数は `READER_CONFIG_URI` だけです。公開する購読一覧には表示名、生成済みRSSのパス、設定されていればダイジェストの選出条件の説明を載せます。CloudFrontから `private/` は読み取れません。
- クロスリージョン推論を使う場合、Terraformを実行するロールには `bedrock:GetInferenceProfile` が必要です。AWS Marketplace経由のモデルはアカウント側で初回利用を済ませます。[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

設定項目と旧構成の移行手順は、[設定とフィード管理](configuration.md)と[トラブルシュート](troubleshooting.md#旧構成からの移行)を参照してください。

## GitHub Release からデプロイする

各バージョンの Release には `feed-reader.tar.gz` と SHA-256 チェックサムが含まれます。同じタグの Terraform モジュールを使用し、チェックサムを検証して展開した `site/`、`feed-collector/`、`recommendations/` を渡してください。フィード固有の抽出コードは `feed-collector/extractors/<feed-id>/extract.mjs` に追加します。収集 Lambda のディレクトリ全体が配備されるので、設定やフィクスチャは別の場所に保管してください。
