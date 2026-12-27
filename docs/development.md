# 開発とテスト

## テスト

GitHub Actionsは、PRの作成時とPRブランチへのコミット追加時に、Node.jsのテスト、サイトとLambdaのビルド、Terraformの検証とモックテストを実行します。

`npm test` で、推薦のJSON検証と代替出力、設定ファイルの読み込み、フィード収集と失敗時の保持、外部アクションのURL生成・共有・コピーのフォールバックを確認できます。テストはAWSや外部フィードに接続しません。

公開用の `feeds.json` は、ローカルとTerraformで同じ [テストデータ](../test/fixtures/public-feeds.json) を使って検証します。公開用の `external-actions.json` も、既定値と指定順序を[共有テストデータ](../test/fixtures/external-actions.json)で検証します。AWS側のテストにはモックプロバイダーを使います。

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
