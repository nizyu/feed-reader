# feed-reader

RSSリーダーをしばらく開かないと未読が溜まり、読みたい記事を見つけにくくなります。セルフホストでは、データベースの管理にも手間がかかります。

feed-readerは、関心に合う記事をAIで選び、短い紹介とともにダイジェストにまとめるフィードリーダーです。Lambda・S3・CloudFrontを使うサーバーレス構成で、データベースの管理が省けます。

## ローカルで起動

前提は Node.js 24 と npm です。フィード閲覧だけなら AWS のアカウントや認証情報は不要です。クローンしたリポジトリのルートで次を実行します。既存の `config.yaml` がある場合はコピーの行を省略してください。

```sh
npm ci
npm run work:init
cp config.example.yaml config.yaml
npm run feeds:refresh
npm run dev
```

Viteが表示したURL（通常は `http://localhost:5173`）を開きます。設定サンプルには Zenn と同梱の確認用フィードが入っています。

### AIダイジェストを試す

Bedrockを呼び出せるAWS認証情報を設定し、`config.yaml` の `recommendations.selectionPrompt` を編集します。別のターミナルで `npm run recommend` を実行し、ブラウザーを再読み込みして「今日のおすすめ」を開きます。

## フィードの追加・削除

`config.yaml` の `feeds` を編集し、`npm run feeds:refresh` を実行します。 [設定例とAWSでの反映手順](docs/configuration.md#フィードの追加削除)

## ドキュメント

- [設定項目とフィード別の抽出](docs/configuration.md)
- [AWSへデプロイ](docs/deployment.md)
- [トラブルシュートと旧構成からの移行](docs/troubleshooting.md)
- [開発とテスト](docs/development.md)
