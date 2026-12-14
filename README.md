# 読む棚
React + TypeScript の個人用 RSS / Atom リーダー。購読先は public/feeds.json の name と url で指定します。外部フィードはブラウザからのCORSアクセスを許可している必要があります。同一オリジンの相対URLも指定できます。サンプル購読先は削除できます。

## ローカル起動
Node.js 24 で npm ci、その後 npm run dev。PWA は npm run build と npm run preview で確認できます。オンラインで初回の読み込みとService Workerのインストールが完了すると、端末に保存した一覧をオフラインでも開けます。

## AWSへのデプロイ

デプロイ用リポジトリで、AWSプロバイダー、Terraformのstateとバックエンド、認証情報を管理します。このリポジトリの `infra` が呼び出し用モジュールです。アプリをデプロイ用リポジトリの `artifacts/feed-reader` にチェックアウトし、モジュールと同じコミットで `npm ci && npm run build` を実行します。購読先を変更するときはビルド前に `public/feeds.json` を更新します。

デプロイ用リポジトリのルートに次のように記述します。`<commit-sha>` はビルドに使うコミットSHAに置き換えてください。非公開リポジトリを参照する場合は、CIのGit認証からそのリポジトリを読み取れるようにします。

```hcl
provider "aws" {
  alias  = "edge"
  region = "us-east-1"
}

variable "reader_auth_sha256" {
  type      = string
  sensitive = true
}

module "feed_reader" {
  source    = "git::https://github.com/nizyu/feed-reader.git//infra?ref=<commit-sha>"
  providers = { aws = aws.edge }

  site_directory           = "${path.root}/artifacts/feed-reader/dist"
  api_directory            = "${path.root}/artifacts/feed-reader/api-dist"
  archive_output_directory = "${path.root}/.terraform/feed-reader"
  auth_sha256              = var.reader_auth_sha256
}

output "feed_reader_url" {
  value = module.feed_reader.url
}
```

`terraform init` の後、ZIP出力先に指定したディレクトリを作成します（例 `mkdir -p .terraform/feed-reader`）。Basic認証には長いランダムなパスワードを使い、Bashでは次のように認証ダイジェストを渡せます。

```bash
read -rsp 'username:password > ' reader_credentials
export TF_VAR_reader_auth_sha256="$(printf '%s' "$reader_credentials" | sha256sum | cut -d' ' -f1)"
unset reader_credentials
```

デプロイ用リポジトリで `terraform plan` と `terraform apply` を実行します。別のCIジョブで適用する場合は、plan時と同じビルド成果物とZIPを引き渡してください。URLは `terraform output -raw feed_reader_url` で取得できます。Terraform stateと生成された認証用ZIPは非公開で保管してください。同じAWSアカウントに複数デプロイする場合は、モジュールの `name_prefix` とZIP出力先をデプロイごとに指定します。

構築済みの環境を移行する場合は、既存のstateを引き継ぎ、各リソースを `moved` ブロックでルートから `module.feed_reader` 配下へ移してください。たとえば `aws_s3_bucket.site` は `module.feed_reader.aws_s3_bucket.site` に移します。`terraform state list` でほかの移行対象を確認し、適用前にplanで意図しない再作成がないことを確認します。モジュールの既定の `name_prefix` は旧構成と同じです。

## フィード取得API
外部フィードに一意の `id`（例 `zenn`）を設定すると、Reactは同一オリジンの `GET /api/feeds/zenn` からXMLを読みます。idなしの既存設定と相対URLは従来どおり直接取得します。任意URLを渡すAPIは公開していません。

`npm run dev` でUIとReact Routerのサーバー側loaderが同時に起動します。別端末から `curl -i http://localhost:5173/api/feeds/zenn` で検証できます。`npm run build && npm run preview` でも同じAPIが使えます。Lambda用成果物単体は `(cd api-dist && ./run.sh)` で起動し、ポート8080で確認できます。

本番ではCloudFrontの /api/* がBasic認証後にOAC署名付きでLambda Function URLへ接続し、Lambda Web AdapterがHTTPサーバーへ転送します。購読設定はビルド時にLambdaにも同梱されるため、変更時には再ビルドとTerraform適用が必要です。AI生成権限は付与しません。

## 今日のおすすめをローカルで試す

```sh
mkdir -p .reader
cp recommendations.example.toml .reader/recommendations.toml
```

`.reader/recommendations.toml` の `preferencePrompt` に重視したい技術や話題を複数行で記入します。各項目の意味と `modelId` に指定できる値は、設定サンプル内のコメントを参照してください。以前のJSON設定を使っていた場合は、値をTOMLに移してください。

対象モデルを呼び出せるAWS認証情報（例 `AWS_PROFILE`）を設定し、`npm run recommend` を実行すると、公開日時が直近24時間以内の記事から最大3件を選び、`.reader/daily.xml` に書き出します。Viteの開発サーバーを起動すると、生成済みファイルがあるときに「今日のおすすめ」が購読先に追加されます。サーバーを起動したまま再生成した場合は、リーダーの「更新」で読み直せます。

`npm run dev:recommend` はRSS生成に成功してから開発サーバーを起動します。通常の `npm run dev` は既存の結果で起動でき、画面の表示や更新に伴うBedrock呼び出しはありません。生成に失敗した場合は前回の結果を保持します。`.reader/` はGitと本番ビルドの対象外です。

## AWSで今日のおすすめを配信する

ローカルで使った `.reader/recommendations.toml` を用意し、通常の `npm run build` に加えて `npm run build:recommend` を実行します。デプロイ用リポジトリのモジュール呼び出しに次の引数を追加すると、毎朝7時（日本時間）に生成用Lambdaが起動します。

```hcl
recommendations_directory = "${path.root}/artifacts/feed-reader/.reader/deploy"
```

通常のサイトと同じCloudFront経由で `/summaries/daily.xml` を配信し、購読先に「今日のおすすめ」を追加します。初回起動を待たずに試す場合は、AWS Lambdaコンソールから生成用関数をテスト実行できます。生成に失敗した場合は前回のRSSが残ります。モデルや好みを変更した後は、生成用成果物を作り直してTerraformを適用します。好みのプロンプトを含む成果物とZIPは非公開で保管してください。

生成用ロールには、設定モデルの `bedrock:InvokeModel`、サマリ1ファイルへの `s3:PutObject`、専用ロググループへのログ出力を付与します。クロスリージョン推論では、Terraformの実行ロールに `bedrock:GetInferenceProfile` が必要です。生成用ロールは、取得した推論プロファイルと、そのプロファイル経由で使われる送信元・送信先のモデルだけを呼び出せます。組織のSCPを使っている場合は、推論プロファイルに含まれる送信先での実行も許可してください。

AWS Marketplace経由のモデルを初めて使う場合は、モデルの利用開始に必要な手続きをアカウント側で済ませます。生成Lambdaには購読管理の権限を付与しません。詳しくは [Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html) を参照してください。
