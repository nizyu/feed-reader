# 読む棚

ReactのRSS / Atomリーダーです。フィードを定期収集して静的なRSSに変換し、任意でBedrockを使っておすすめ記事を選びます。AWSではCloudFrontから生成済みのファイルを配信します。

## 作業ディレクトリ

`npm run work:init` でリポジトリ直下に次のディレクトリを作成します。既存のファイルは上書きしません。`work/` 全体がGitの管理対象外です。

| ディレクトリ | 内容 |
| --- | --- |
| `work/data/` | ローカルで取得したRSS、選定用の集約データ、ダイジェスト |
| `work/artifact/` | ビルド済みのPWAとLambda、Terraformが生成するZIP |
| `work/infra/` | このリポジトリ内でテストデプロイする際のTerraformルート、設定、state |

## ローカルで起動

Node.js 24を使い、リポジトリのルートで実行します。設定済みの場合は `config.yaml` をそのまま使います。

```sh
npm ci
npm run work:init
cp config.example.yaml config.yaml
npm run feeds:refresh
npm run dev
```

`config.yaml` の `feeds` に購読先を指定します。収集済みのRSSは `work/data/feeds/` に置かれ、取得に失敗したフィードは前回分を表示します。生成後に画面を再読み込みすると、保存済みRSSを取得できます。PWAの動作は `npm run build:web && npm run preview` で確認できます。

AIダイジェストも試す場合は `recommendations.preferencePrompt` を編集し、Bedrockを呼び出せるAWS認証情報で `npm run recommend` を実行します。ダイジェストは `work/data/daily.xml` に保存されます。`npm run dev:recommend` で収集、生成、開発サーバーの起動をまとめて実行できます。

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
| `recommendations` | 省略可。AWSでは省略するとダイジェスト生成を無効化 |
| `recommendations.region` | `us-east-1` |
| `recommendations.modelId` | `us.openai.gpt-6-luna` |
| `recommendations.preferencePrompt` | ダイジェストを有効にする場合に必須。既定値なし |
| `recommendations.maxCandidates` | 省略可。既定値は `50`。直近24時間の重複を除いた記事から、新しい順にAIへ渡す候補数の上限 |
| `recommendations.maxRecommendations` | 省略可。既定値は `3`。ダイジェストで選ぶ記事数の上限 |
| `recommendations.selectionInstructions` | 省略可。既定値は空。記事選定に使う追加の優先順位や判断基準 |
| `recommendations.descriptionInstructions` | 省略可。既定値は空。公開用の紹介文の文体や着眼点 |

追加指示はYAMLの `|-` で複数行にできます。選定時には好みと選定基準を、紹介文の生成時には記事タイトル・概要と紹介文向けの指示を使います。紹介文は公開RSSに含まれるため、`descriptionInstructions` には公開可能な内容を書いてください。件数の上限、候補ID、応答形式はアプリ側で検証します。

件数の上限は正の整数で指定します。選定に渡す候補が `maxRecommendations` より少ない場合は、その候補数が選出の上限になります。候補数や選出数を増やすと、Bedrockに渡す入力や生成する紹介文が増えます。
| `outputBucket` | ローカルでは不要。TerraformがLambda用の非公開設定に配信用バケット名を設定 |

## テスト

`npm test` で、推薦のJSON検証と代替出力、設定ファイルの読み込み、フィード収集と失敗時の保持を確認できます。テストはAWSや外部フィードに接続しません。

## AWSへデプロイ

このリポジトリでテストする場合は `work/infra/` をTerraformルートにします。本番などで別リポジトリからデプロイする場合も、同じモジュールを利用できます。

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
- ダイジェストは日本時間の07:05と19:05に、直近24時間の記事から既定で最大50件を候補とし、最大3件を選びます。公開用の説明は、選ばれた記事の情報だけを使って生成します。
- 通常フィードが2時間、ダイジェストが14時間更新されなければ、画面に「前回分」と表示します。初回のスケジュールを待たずに確認する場合は、収集Lambda、ダイジェストLambdaの順にテスト実行できます。
- Terraformは各Lambdaに必要な設定を非公開S3へ書き出し、配信用バケットをAWS用設定の `outputBucket` に入れます。アプリ独自のLambda環境変数は `READER_CONFIG_URI` だけです。公開する購読一覧には表示名と生成済みRSSのパスを載せます。CloudFrontから `private/` は読み取れません。
- クロスリージョン推論を使う場合、Terraformを実行するロールには `bedrock:GetInferenceProfile` が必要です。AWS Marketplace経由のモデルはアカウント側で初回利用を済ませます。[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

### 旧ディレクトリからの移行

ローカルの収集結果を引き継ぐ場合は、旧 `.reader/cache/` の中身を `work/data/` に移し、旧 `.reader/daily.xml` を `work/data/daily.xml` に移します。旧 `.reader/feeds.json` と `.reader/recommendations.json` の設定値を使っている場合は、ルートの `config.yaml` にまとめてください。デプロイ側のTerraformには、再ビルドした `work/artifact/` 配下のディレクトリを渡します。

旧構成の `api_directory` や `auth_sha256` を使っている環境は、`feed_collector_directory` と `feeds` を指定します。内蔵の認証Lambdaを引き継ぐ場合は、呼び出し元のTerraformで管理して、バージョンARNを渡してください。
