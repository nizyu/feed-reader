# feed-reader

気軽に最新の情報を収拾しながらAIを利用したサポートを得られることを目指したリーダーです。

- DBMSを利用せず最新の更新情報のみを収拾・提示。
  - 久しぶりに開いて未読数に絶望することはありません
  - サーバーレスで気軽にホスト可能
- AIによる支援。
  - 収集した記事から注目記事をピックアップ
  - 気になる記事の要約リンク提供（ChatGPTにメッセージ付きでリンク）
- 記事の保存は外部ブックマークサービスに委譲。共有・URLコピーにも対応し、保存状態は保持しません。

## ローカルで起動

Node.js 26 LTS を用意してください。フィード閲覧だけなら AWS のアカウントや認証情報は不要。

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
