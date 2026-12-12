# 読む棚
React + TypeScript の個人用 RSS / Atom リーダー。購読先は public/feeds.json の name と url で指定します。外部フィードはブラウザからのCORSアクセスを許可している必要があります。同一オリジンの相対URLも指定できます。サンプル購読先は削除できます。

## ローカル起動
Node.js 24 で npm ci、その後 npm run dev。PWA は npm run build と npm run preview で確認できます。オンラインで初回の読み込みとService Workerのインストールが完了すると、端末に保存した一覧をオフラインでも開けます。

## AWS
npm run build 後、infra ディレクトリで terraform init と terraform plan を実行します。適用は terraform apply。AWS認証情報は実行環境から渡します。専用のAWSアカウントまたは既存リソースと名前が衝突しない環境を使用してください。Lambda@Edge とS3は us-east-1 に配置します。

Basic認証には長いランダムなパスワードを使い、次のようにBashでダイジェストを渡します。
```bash
read -rsp 'username:password > ' reader_credentials
export TF_VAR_auth_sha256="$(printf '%s' "$reader_credentials" | sha256sum | cut -d' ' -f1)"
unset reader_credentials
```
Terraform state と生成された auth.zip は非公開で保管してください。デプロイ後のURLは terraform output -raw url で取得できます。設定やアプリの更新も、再ビルド後にTerraformで反映します。CloudFrontの認証は端末内に保存した記事には適用されません。

## フィード取得API
外部フィードに一意の `id`（例 `zenn`）を設定すると、Reactは同一オリジンの `GET /api/feeds/zenn` からXMLを読みます。idなしの既存設定と相対URLは従来どおり直接取得します。任意URLを渡すAPIは公開していません。

`npm run dev` でUIとReact Routerのサーバー側loaderが同時に起動します。別端末から `curl -i http://localhost:5173/api/feeds/zenn` で検証できます。`npm run build && npm run preview` でも同じAPIが使えます。Lambda用成果物単体は `(cd api-dist && ./run.sh)` で起動し、ポート8080で確認できます。

本番ではCloudFrontの /api/* がBasic認証後にOAC署名付きでLambda Function URLへ接続し、Lambda Web AdapterがHTTPサーバーへ転送します。購読設定はビルド時にLambdaにも同梱されるため、変更時には再ビルドとTerraform適用が必要です。AI生成権限は付与しません。
