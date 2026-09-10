# 比較に用いた資料

js-primerの辞書は、ローカルチェックアウトのコミット `f3a51627d773122221a230604b49a65444980b09` からコピーした。
[元の prh.yml](https://github.com/js-primer/js-primer/blob/f3a51627d773122221a230604b49a65444980b09/prh.yml) を `js-primer-prh.yml` に保存している。コピー時点では変更のない作業ツリーだった。
辞書は225ルールと39件の `specs` を含む。移植・検証スクリプトは、この固定ファイルを入力にする。

js-primerのソースコードはMIT、本文はCC BY 4.0で配布されている。`js-primer-LICENSE-MIT` と `js-primer-LICENSE-CC-BY` は元リポジトリのライセンスファイルをそのまま保存した。
`examples/js-primer.yml` は元辞書を変更したもの。具体的な変更点は [docs/js-primer-migration.md](../../../docs/js-primer-migration.md) に記載している。
比較結果の短い本文抜粋は、jsprimer projectによる本文に由来する。改行を空白にして前後を短く切り出している。

形態素解析の用例は、MITで公開されている [textlint-rule-morpheme-match のテスト](https://github.com/textlint-ja/textlint-rule-morpheme-match/blob/1a2b77e403e1d2a64b34d5887a9f197706f58859/test/textlint-rule-morpheme-match-test.ts)に基づく。
元の著作権表記は `MIT © 2016 azu`。このプロジェクトの作者と同じである。
表層表現を区切り列に移植し、メッセージを簡略化している。品詞の条件を移植したものではない。
