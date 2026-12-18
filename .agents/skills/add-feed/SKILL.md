---
name: add-feed
description: Add an RSS or Atom feed to feed-reader, inspect its suitability for the AI digest, and generate a feed-specific extractor and fixture tests when the standard extraction loses useful information.
---

# フィードを追加する

1. 対象のURL、表示名、既存の購読設定を確認する。フィードIDには小文字の英数字とハイフンを使い、先頭は英数字、長さは最大64文字にする。設定を編集する場合はデプロイ側またはローカルの `config.yaml` を使う。
2. RSS・Atomの実データで、タイトル、公開日、リンクと、標準処理が使う `description`、`summary`、`content` の先頭500文字を調べる。ダイジェストの選定に十分なら、購読設定の追加で完了する。
3. 情報が欠ける場合は、[フィード別の抽出の仕様](../../../docs/configuration.md#フィード別の抽出)に沿って `extractors/<feed-id>/extract.mjs` を実装する。デプロイ側リポジトリが作業対象に含まれない場合は、本体の `work/extractors/<feed-id>/` に作る。抽出の入力は共通処理が取得・解析したフィードに限定する。
4. 同じフィードの設定に `digestFilterDescription` を日本語で追加または更新する。実装した対象サービス、変更種別、除外条件、例外などのうち該当する条件を書く。公開される説明文なので、購読元の認証情報や個人の好みは書かない。設定ファイルを編集できない場合は対応するYAMLの追記例を提示する。
5. 最小限のフィクスチャと `extract.test.mjs` を同じディレクトリに置く。同じリンクに複数の更新があるフィードでは、安定した別々の `entryKey` が得られることを確かめる。上流データの形式が変わって抽出できなくなった場合は、空の更新として扱わずにエラーを返す。
6. `node --test /path/to/extractors/<feed-id>/extract.test.mjs` で単体テストを実行し、extractors/ の親ではなく extractors/ 自体を `FEED_EXTRACTORS_DIR` に指定してローカル収集を確認する。デプロイ時には各 extract.mjs を収集Lambdaの handler.mjs と同階層の extractors/<feed-id>/ に配置する。成果物に設定ファイル、テスト用データ、購読元の認証情報が入らないことを確認する。
