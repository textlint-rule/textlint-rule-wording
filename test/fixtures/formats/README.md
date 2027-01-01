# 辞書形式のfixtures

各ディレクトリに、実際に読み込める辞書と、その辞書をMarkdownへ適用した結果を置いています。
`pnpm test:rules` が `textlint-tester` で診断と自動修正の結果を比較します。

- `wording.yml`: 辞書。検出したい表現・例外・修正方法を書く。
- `input.md`: 入力。検出したくない似た表現も含める。
- `output.md`: 自動修正後の全文。報告だけのルールや候補は適用しない。
- `errors.json`: 診断メッセージ、元の入力での範囲、修正候補の期待値。範囲はUTF-16の0始まりで、末尾は含まない。

| ディレクトリ                                                | 確認する書式・動作                                               |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| [literal](literal/wording.yml)                              | 文字列と単語境界、辞書内の `specs`                               |
| [alternatives](alternatives/wording.yml)                    | 候補の配列と `except`                                            |
| [sequence](sequence/wording.yml)                            | `sequence: [する, こと, が, 可能, です]`                         |
| [sequence-capture](sequence-capture/wording.yml)            | 配列の `sequence`、1区切りの正規表現、`any`、名前付きキャプチャ  |
| [sequence-code](sequence-code/wording.yml)                  | 配列の `sequence` の `type: Code`、コードの前後の表現、`any`     |
| [sequence-node](sequence-node/wording.yml)                  | 配列の `sequence` の `type` にリンク、太字、画像などを書く       |
| [regexp](regexp/wording.yml)                                | 正規表現、フラグ、`$1`、単語境界、正規表現の例外                 |
| [literal-substring](literal-substring/wording.yml)          | 明示的な部分一致、普通の文字としての `\|` と `/`                 |
| [report-only](report-only/wording.yml)                      | 自動修正しない指摘                                               |
| [suggestions](suggestions/wording.yml)                      | 文字列とオブジェクトの修正候補、絵文字後の診断位置               |
| [english](english/wording.yml)                              | 英語の表現と空白、大小文字・全角半角の統一、ルールごとの言語指定 |
| [multiple-dictionaries](multiple-dictionaries/options.json) | 設定側でYAML・JSON辞書を複数指定、空文字列への置換               |

`options.json` は任意のtextlintルールオプションです。省略すると `rulePaths: ["./wording.yml"]` を使います。
`rulePaths` の相対パスは各fixtureのディレクトリを基準に解決します。

書式を追加するときは同じ4ファイルを持つディレクトリを追加します。
期待値はテスト実行時に自動更新しません。変更の意図に合わせて編集し、入力・辞書・診断・修正後の差分を一緒に確認してください。
