# トラブルシュート

## フィードの収集に失敗する場合

ローカルでは `npm run feeds:refresh` の出力、AWSでは収集LambdaのCloudWatch Logsで、対象のフィードIDと `stage`、`reason`、`page` を確認します。ページ番号は1から始まります。

- `request` の `http-status` は配信元のHTTPステータスを示します。`pagination-redirect` は2ページ目以降でリダイレクト応答が返ったことを示します。
- `timeout` には `timeoutMs`、`response-body` の `size-limit` には読み取ったバイト数と `maxResponseBytes` が付きます。
- `xml` の `invalid-xml` では行と列を確認できます。`extractor` はAIダイジェスト用の専用抽出で起きたエラーです。

購読元URL、レスポンス本文、元の例外メッセージはログに含めません。

## Bedrockがアクセスを拒否する場合

ローカルで `AccessDeniedException` が出た場合は、まず `aws sts get-caller-identity` を同じ `AWS_PROFILE` で実行し、想定したAWSアカウントとロールか確認します。ローカルではその認証主体に `bedrock:InvokeModel` が必要です。既定の `us.openai.gpt-6-luna` には、米国内クロスリージョン推論プロファイルと、送信元・送信先リージョンの基盤モデルに対する権限が必要です。AWS OrganizationsのSCPや権限境界で拒否されていないかも確認してください。初回利用時はアカウント側のモデル利用開始手続きも確認します。[クロスリージョン推論のIAM要件](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html)・[Bedrockのモデルアクセス](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)

`npm run recommend` は失敗した処理とAWSのリクエストIDを表示します。アクセス拒否の場合はAWSのエラーメッセージも表示します。エラーが `read configuration` で起きる場合は、S3から設定を読む主体にその設定ファイルへの `s3:GetObject` があるか確認してください。

## Bedrockの応答形式に関するエラー

gpt-oss-20b/120bおよびGemma 4 31Bでは、記事選定をまずJSONで要求し、アプリ側で検証します。形式や記事IDが不正な場合は候補IDの一覧に切り替えます。説明生成では記事タイトル、本文またはRSS抜粋、根拠の種類をモデルに渡します。Gemma 4ではMantleのデフォルトプロジェクトに対するモデル限定の `bedrock-mantle:CreateInference` 権限が必要です。

Bedrockの出力が途中で切れた場合や、指定した形式に合わない場合、記事の選定または説明生成を出力上限を増やして1回だけ再試行します。再試行も失敗した場合は、失敗した段階と停止理由を表示し、前回のダイジェストを保持します。

## ローカル生成を強制終了した場合

ローカルの生成処理を強制終了して `work/data/daily.xml.lock` が残った場合は、ほかに生成処理が動いていないことを確認してから、その空ディレクトリを取り除いて再実行してください。

## 旧構成からの移行

ローカルの収集結果を引き継ぐ場合は、旧 `.reader/cache/` の中身を `work/data/` に移し、旧 `.reader/daily.xml` を `work/data/daily.xml` に移します。旧 `.reader/feeds.json` と `.reader/recommendations.json` の設定値を使っている場合は、ルートの `config.yaml` にまとめてください。デプロイ側のTerraformには、再ビルドした `work/artifact/` 配下のディレクトリを渡します。

旧構成の `api_directory` や `auth_sha256` を使っている環境は、`feed_collector_directory` と `feeds` を指定します。内蔵の認証Lambdaを引き継ぐ場合は、呼び出し元のTerraformで管理して、バージョンARNを渡してください。

既存の設定を移行する場合は、旧 `preferencePrompt` と `selectionInstructions` の内容を `selectionPrompt` にまとめてから、旧2項目を削除してください。AWSでは、ダイジェストLambdaを再ビルドし、移行済みの設定と一緒にTerraformで反映します。
