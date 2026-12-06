# ドキュメント案内

## 利用ガイド

- [はじめての一言を作る](first-steps.md)：UTAUやHANASUを初めて使う方向けの短い導入ガイド。
- [制作者向けワークフロー](for-creator.md)：OpenUtauや動画制作環境を使っている方向けの制作手順。
- [セリフ付きZIP・動画連携ガイド](zip-and-video-workflow.md)：TXT・LABを含むZIPの使い方と、Wavとの対応方法。

## 参考資料

利用手順そのものではありません。仕組みや制約を確認したい場合に参照します。

- [音高生成アルゴリズム](pitch-generation-algorithm.md)
- [話者マッピング設計](singer-mapping-design.md)
- [ファイル命名規則](file-naming-rules.md)

## 開発・検証文書

実装や公開前確認のための文書です。通常の利用に読む必要はありません。

- [口パク用LAB出力仕様](lab-export-specification.md)
- [LABラベル判定規則](lab-labeling-rules.md)：通常モードとUSTX整頓モードに共通する母音・`sil`の判定規則。
- [変換ログ設計](logging-design.md)
- [USTX整頓モード仕様](ustx-organization-mode-specification.md)
- [動画制作ツールとの連携状況](video-integration-status.md)：確認済み・未検証の環境に関する記録。
- [外部ツール互換性テスト方針](external-tool-compatibility-policy.md)：USTXを直接扱う外部変換ツールへの対応範囲と、努力目標としての確認手順。
- [通常変換テストデータ仕様](normal-conversion-test-fixtures.md)
- [公開前テスト計画](pre-release-test-plan.md)
- [フレーズ境界しきい値方式：実装・評価記録](phrase-boundary-threshold-evaluation-plan.md)
- [リファクタリング計画・実施記録](refactoring-plan.md)：既存機能を変えずにコード構造とテストを段階的に整えた計画と記録。
- [開発ロードマップ](development-roadmap.md)
- [HANAX-U コンセプト](hanax-u-concept.md)
