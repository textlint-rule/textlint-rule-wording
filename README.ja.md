# textlint-rule-wording

[English](README.md) | 日本語

`Intl.Segmenter` の単語境界で表現を照合する、辞書ベースのtextlintルールです。
日本語と英語などの言語指定、検出だけのルール、自動修正、選択式の修正候補に対応します。
辞書に組み込んだテストで、検出したい文と検出したくない文を確認できます。

```yaml
version: 1
language: ja
rules:
    - patterns: 猫である。
      expected: 猫です。
      specs:
          - input: 吾輩は猫である。
            output: 吾輩は猫です。
          - input: 吾輩は子猫である。
            errors: 0

    - patterns: を適応
      message: 文脈に合う言葉を選んでください。
      suggestions: [を適用, に対応]

    - patterns: [絶対, 絶対に]
      message: 断定の根拠を確認してください。

    - language: en
      patterns: comp
      expected: component
```

設計の出発点は[PRH Issue #133のコメント](https://github.com/textlint-rule/textlint-rule-prh/issues/133#issuecomment-5388962156)です。
[辞書形式の判断理由](docs/design.md)、[js-primerの移植と比較結果](docs/js-primer-migration.md)も参照してください。

## インストール

Node.js 22以上のfull ICU環境と、textlint 15.3.0以上が必要です。
利用するプロジェクトに、textlintとこのルールをインストールします。

```sh
npm install --save-dev textlint textlint-rule-wording
```

現在はnpm公開前です。上のコマンドは公開後に利用できます。
公開前のコードをローカルで試す手順は、末尾の[開発と検証](#開発と検証)を参照してください。

## 使い方

冒頭の辞書例を `wording.yml` として保存します。
`.textlintrc.json` に辞書ファイルを指定します。
相対パスの基準はこの設定ファイルのディレクトリです。絶対パスと `~/` にも対応します。

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./wording.yml"]
        }
    }
}
```

```sh
npx textlint document.md
npx textlint --fix document.md
```

辞書はYAMLとJSONに対応します。
`rules` オプションにルール配列を直接渡すことや、`ruleContents` にYAML文字列の配列を渡すこともできます。
ファイル、文字列、直接指定の順に読み込みます。ルールの `id` を指定する場合は重複を認めません。

## `patterns` の書き方

| 書式                                          | 意味                                                           |
| --------------------------------------------- | -------------------------------------------------------------- |
| `patterns: 猫である。`                        | 文字列が一致し、その先頭と末尾が単語の境界にある箇所           |
| `patterns: [サーバ, サーバー]`                | いずれかの文字列に一致する箇所                                 |
| `patterns: { sequence: [猫, で, ある, 。] }`  | 指定した区切りが `Intl.Segmenter` の区切りと完全に一致する箇所 |
| `patterns: { regexp: "ECMAScript([0-9]+)" }`  | 正規表現で一致する箇所。単語境界の制約は既定では付けない       |
| `patterns: { literal: "猫", boundary: none }` | 単語の途中も含む、明示的な部分一致                             |

通常は文字列で書けます。英語の `a lot of` なども、そのままの表現を指定します。
文字列の `|`、`/`、`.` は普通の文字として扱います。PRHの `/pattern/i` 形式を文字列として渡しても、正規表現にはなりません。
配列は候補の列挙です。1つの区切り列を書くときは `sequence` を使います。
書式ごとの辞書・入力・修正結果・診断は、[形式別のfixtures](test/fixtures/formats/README.md)で確認できます。

文字列による照合は、表現の両端の境界を確認します。途中の区切りは固定しません。
同じ文字列でも文脈によって途中の区切り方が変わる場合があるためです。
同じルール内で一致が重なる場合は、左から確認し、同じ位置では長い一致を優先します。

### 区切りの確認とキャプチャ

インストール後は `textlint-rule-wording` コマンドで実際の区切りを確認できます。

```sh
npx textlint-rule-wording segment '吾輩は猫である。' --language ja
# ["吾輩", "は", "猫", "で", "ある", "。"]
```

`--detail` を付けると、各区切りの文字列、UTF-16での開始・終了位置、`isWordLike` をJSONで出します。

```sh
npx textlint-rule-wording segment 'comp.' --language en --detail
```

```json
[
    {
        "segment": "comp",
        "index": 0,
        "end": 4,
        "isWordLike": true
    },
    {
        "segment": ".",
        "index": 4,
        "end": 5,
        "isWordLike": false
    }
]
```

区切りを明示したい場合は、区切りを配列で書きます。`segment` の出力をそのまま貼り付けられます。

```yaml
patterns:
    sequence: [する, こと, が, 可能, です]
message: 「$&」を簡潔な表現にできないか確認してください。
```

要素には、正規表現やキャプチャも書けます。

```yaml
patterns:
    sequence:
        - する
        - こと
        - が
        - 可能
        - regexp: だ|だが|です
          capture: ending
message: 「$&」を簡潔な表現にできないか確認してください。
```

配列の要素には文字列、`{ regexp: "…", flags: "i", capture: ending }`、`{ any: true, capture: ending }` を使えます。[インラインコードやリンクなどのノード](#インラインコードやリンクなどのノード)に一致させるには `type` を加えます。
正規表現は1つの区切り全体に一致する場合に限ります。`any` は空白や句読点を含む任意の1区切りです。
英語の空白も1区切りなので、`sequence: [a, " ", lot]` のように書きます。
`capture` で記憶した文字列は、`expected`、`message`、`suggestions` で `$<ending>`、または記憶した順に `$1`、`$2` として参照できます。

### インラインコードやリンクなどのノード

`sequence` の配列に `type` を書くと、インラインコードやリンクなど、文書のノード1つに一致します。
名前は[TxtAST](https://textlint.org/docs/txtnode)のノード名です。そのため、同じルールをMarkdownの `` `file` `` にも、[textlint-plugin-html](https://github.com/textlint/textlint-plugin-html) を使ったHTMLの `<code>file</code>` にも使えます。
次のルールは `` `file`スキーマ `` を修正し、`` `User`スキーマ `` はそのまま残します。

```yaml
patterns:
    sequence:
        - { type: Code, regexp: "file|https?", capture: scheme }
        - スキーマ
expected: $<scheme>スキーム
specs:
    - input: "`file`スキーマでは"
      output: "`file`スキームでは"
    - input: "`User`スキーマでは"
      errors: 0
```

次のルールは、リンクの文字を見直すように指摘します。

```yaml
patterns:
    sequence: [{ type: Link, regexp: こちら|ここ }]
message: リンク先の内容がわかる文字にしてください。
specs:
    - input: "詳細は[こちら](https://example.com)です。"
      errors: 1
```

| `type`                    | Markdownでの例                         | `regexp` と照合する文字 |
| ------------------------- | -------------------------------------- | ----------------------- |
| `Code`                    | `` `file` ``                           | `file`                  |
| `Link`                    | `[文字](url)`、`<https://example.com>` | リンクの文字(URLは除く) |
| `LinkReference`           | `[文字][id]`                           | リンクの文字            |
| `Image`、`ImageReference` | `![文字](url)`、`![文字][id]`          | 代替テキスト            |
| `Strong`、`Emphasis`      | `**文字**`、`*文字*`                   | 中の文字                |
| `Delete`                  | `~~文字~~`                             | 中の文字                |
| `Html`                    | `<br>` などのタグやコメント1つ         | タグやコメントそのもの  |
| `Break`                   | 段落の中の強制改行                     | 改行文字                |

`regexp` は、囲む記号や中の記号を除いた、ノードの文字全体に一致する必要があります。その種類のノードなら何でもよい場合は、代わりに `any: true` を書きます。
ノードは並びのどこにでも置けます。キャプチャは囲む記号を含むため、`$<scheme>` は元の表記のままノードを戻します。
ほかの `sequence` と同じく、ノードと文章の間の空白も1つの区切りです。空白がある表現には `" "` を書きます。
一致するのは、直接隣り合う文章とノードだけです。リンクや太字の中のコードは、その外側の文章とは隣り合いません。
`checkLink` や `checkEmphasis` が `false` でも、`type: Link` や `type: Emphasis` を使うルールはノードそのものに一致します。これらのオプションは、ノードの中の文章を対象にするかを決めるものだからです。
`specs` では、文書の形式にかかわらず、ノードを表の書き方で書きます。ノードとして読むのは、そのルールが使う `type` の書き方だけです。ほかの書き方は普通の文字として読みます。

### 正規表現

```yaml
patterns:
    regexp: ECMAScript([0-9]+)
expected: ECMAScript $1
```

`regexp` には `/` で囲まないJavaScript正規表現のソースを書きます。
YAMLで `\` を含む正規表現は、`'bit\b'` のように一重引用符で書いてください。二重引用符の `"bit\b"` はバックスペース文字になるため、読み込みエラーにします。
`flags` で `i`、`m`、`s` などを指定できます。`u` または `v` がなければ `u` を付けます。
全件検索はルール側で行うので、`g` と `y` は指定しません。空文字列への一致はエラーにします。
`boundary: word` を指定すると、正規表現の一致にも `Intl.Segmenter` の境界を要求します。

正規表現は元の文字列を直接調べます。`ignoreCase`、`normalize` は文字列パターン用なので、正規表現の大小文字は `flags: i`、空白は `\s` などで指定してください。
候補ごとにキャプチャ番号は独立しています。`$1`〜`$99`、`$<name>`、`$&`、`$$`、前後の文字列を表すJavaScriptの置換記法に対応します。
除外条件は `except` に書きます。たとえば `patterns: { regexp: "事" }` と `except: 記事` を組み合わせると、「記事」の中の「事」を除外できます。

### 書式ごとの辞書例

候補と例外、文字列と配列の `sequence`、区切り文字の変更、キャプチャ、正規表現、明示的な部分一致、英語の空白と大小文字、表記統一、検出だけのルール、修正候補、削除をまとめた辞書です。
各ルールに `specs` を付けています。書式を示す独立した例なので、用途に合うルールを選んで使ってください。

```yaml
version: 1
language: ja
rules:
    - id: alternatives-with-exceptions
      patterns: [フィルタ, フィルター]
      expected: フィルター
      except: フィルタリング
      specs:
          - input: フィルタとフィルタリング
            output: フィルターとフィルタリング

    - id: sequence
      patterns:
          sequence: [猫, で, ある, 。]
      expected: 猫です。
      specs:
          - input: 猫である。子猫である。
            output: 猫です。子猫である。

    - id: sequence-regexp
      patterns:
          sequence: [する, こと, が, 可能, { regexp: "だ|です", capture: ending }]
      message: "語尾「$<ending>」を含む表現を見直してください。"
      specs:
          - input: 省略することが可能です。
            errors: 1

    - id: any-segment
      patterns:
          sequence: [猫, { any: true, capture: particle }]
      expected: 犬$<particle>
      specs:
          - input: 猫は眠る。
            output: 犬は眠る。

    - id: regexp-capture
      language: en
      patterns:
          regexp: ECMAScript([0-9]+)
          flags: i
          boundary: word
      expected: ECMAScript $1
      specs:
          - input: ecmascript2015 / XECMAScript2015
            output: ECMAScript 2015 / XECMAScript2015

    - id: explicit-substring
      patterns: { literal: ネコ, boundary: none }
      expected: 猫
      specs:
          - input: 子ネコ
            output: 子猫

    - id: english-phrase
      language: en
      patterns: a lot of
      ignoreCase: true
      expected: many
      specs:
          - input: A LOT OF items
            output: many items

    - id: canonical-spelling
      expected: jQuery
      specs:
          - input: JQUERYとｊＱｕｅｒｙ
            output: jQueryとjQuery

    - id: report-only
      patterns: [絶対, 絶対に]
      message: 断定の根拠を確認してください。
      specs:
          - input: 絶対に成功する。
            errors: 1

    - id: suggestions-only
      patterns: を適応
      message: 文脈に合う言葉を選んでください。
      suggestions:
          - を適用
          - text: に対応
            message: 対応関係を表す場合はこちらを使います。
      specs:
          - input: ルールを適応する。
            output: ルールを適応する。
            errors: 1
            suggestions: [を適用, に対応]

    - id: delete-word
      language: en
      patterns: very
      expected: ""
      specs:
          - input: very
            output: ""
```

同じ辞書を [examples/formats.yml](examples/formats.yml) に置いています。`textlint-rule-wording check examples/formats.yml` で検証できます。
書式ごとのMarkdown入力、修正後の全文、診断範囲は[形式別のfixtures](test/fixtures/formats/README.md)を参照してください。

## 検出・自動修正・候補

| 指定          | 動作                                             |
| ------------- | ------------------------------------------------ |
| `message`     | 理由を伝える。単独なら検出だけで自動修正しない   |
| `expected`    | 一致範囲を自動修正できる。空文字列なら削除       |
| `suggestions` | ユーザーが選択できる候補。`--fix` では適用しない |
| `severity`    | `error`(既定値)、`warning`、`info`               |

これらは併記できます。`expected` があれば、指摘には置換後の表記を必ず表示し、続けて `message` を表示します。`message` には理由だけを書きます。

```yaml
patterns: 全て
expected: すべて
message: 副詞はひらがなで書きます。
```

```
全て => すべて
副詞はひらがなで書きます。
```

ルールに `id` があれば、`サーバ => サーバー (server)` のように、指摘の末尾に括弧で付けます。この `id` で[ルールを無効にできます](#ルールを無効にする)。

必ず守るルールと、確認を促すだけのルールは `severity` で分けられます。

```yaml
patterns: [絶対, 絶対に]
message: 断定の根拠を確認してください。
severity: info
```

textlintのオプションに `severity` を書くと、すべてのルールに適用され、辞書の指定より優先されます。ルールごとの `severity` にはtextlint 16.2.6以降が必要です。それより古い場合はエラーとして報告します。

`suggestions` の要素は文字列か、`{ text: "置換後", message: "候補の説明" }` です。
候補はtextlintのSuggestion APIに渡します。表示方法は利用するエディターや出力形式に依存します。

一致結果が `expected` と同じ場合は報告しません。
異なるルールの重なった指摘はどちらも報告します。自動修正では左側から、同じ位置なら長い範囲を優先し、同じ範囲なら辞書順を使います。
重なる修正を一度に適用せず、同じ内容の指摘は重複を除きます。
エンジンの `fix()` とtextlintの1回の実行は1パスです。矛盾する辞書を自動で解決することはしません。

## 言語と表記のオプション

| オプション   | 既定値  | 用途                                             |
| ------------ | ------- | ------------------------------------------------ |
| `language`   | `ja`    | `ja`、`en`、`en-US`、`tr` など、BCP 47の言語タグ |
| `ignoreCase` | `false` | 言語を考慮して小文字にしてから照合               |
| `normalize`  | `NFC`   | `false`、`NFC`、`NFKC`。比較時のUnicode正規化    |

設定はtextlintのオプション、辞書、個別ルールの順に上書きできます。
言語の自動推定はしません。指定した言語を実行環境がサポートしない場合は読み込みエラーにします。
同じ辞書内でも、日本語と英語のルールを別々の言語設定で書けます。

`patterns` を省略して `expected: jQuery` だけを書くと、大小文字と全角・半角をそろえるため、既定では `ignoreCase: true` と `normalize: NFKC` を使います。
明示したオプションがあればそちらを優先します。通常のパターンにも `normalize: NFKC` を付けられますが、互換文字を広く同一視するので辞書のテストで意図を確認してください。
正規化後の文字数が変わっても、指摘と修正の位置は元の文字列に対応します。

### 例外

```yaml
patterns: フィルタ
expected: フィルター
except: [フィルター, フィルタリング]
```

`except` は `patterns` と同じ書式です。例外に一致する範囲と重なった指摘を除外します。
`patterns` の文字列と違い、`except` の文字列は単語の途中にも一致します。たとえば `except: 変更に` は、単語の区切りが「によって」の後ろにある「変更によって」も除外します。単語の区切りを条件にする場合は `{ literal: "変更に", boundary: word }` と書きます。
現在のICUでは「フィルタリング」が「フィルタ」「リング」に分かれるため、単語境界だけではこの誤検知を防げません。

## 辞書の読み込みとテスト

```yaml
version: 1
language: ja
rules:
    - id: comp
      language: en
      patterns: comp
      expected: component
      specs:
          - input: This comp works.
            output: This component works.
            errors: 1
          - input: This component works.
            errors: 0
```

複数の辞書は `.textlintrc.json` の設定側で列挙します。

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./common.yml", "./terms.json", "./wording.yml"]
        }
    }
}
```

相対パスはtextlintの設定ファイルから解決します。各辞書はtextlint側の既定値を引き継ぎ、辞書、個別ルールの順に上書きします。ほかの辞書の設定は引き継ぎません。
辞書内から別の辞書を読み込む機能はありません。YAML/JSON文字列の場合は `ruleContents` に各辞書を列挙します。
未知のプロパティ、重複したYAMLキー、不正な正規表現は読み込みエラーにします。

### ルールを無効にする

共有の辞書にある一部のルールだけを使わない場合は、指摘の末尾に出る `id` を `disabledRules` に並べます。

```json
{
    "rules": {
        "wording": {
            "rulePaths": ["./common.yml", "./wording.yml"],
            "disabledRules": ["server"]
        }
    }
}
```

ルールを差し替える場合は、元のルールを無効にし、別の `id` で書きます。どの辞書にもない `id` は読み込みエラーにします。`id` のないルールは無効にできないので、共有する辞書ではすべてのルールに `id` を付けてください。

`specs` は `textlint-rule-wording check` だけで実行します。textlintの実行時には動かず、失敗しても文書の検査は止まりません。CIや辞書のコミット前に `check` を実行してください。
`specs` は各ルール単独で検証します。`output` は自動修正結果、`errors` は指摘数、`suggestions` は指摘順・候補順の置換文字列配列です。
検出だけのルールと候補だけのルールでは、`errors` か `suggestions` の検証が必要です。
実際のMarkdownはtextlintで別途検証してください。

`check` は `specs` のあとに、全ルールを、パターンの文字列と `specs` の `input` にまとめて適用します。2つのルールが同じ範囲を別の表記に直す場合と、修正が互いを打ち消して終わらない場合は失敗します。辞書どうしの矛盾も見つけるには、`rulePaths` に並べる辞書をすべて渡してください。正規表現は `specs` の `input` でしか確かめられないので、`specs` を書いてください。

```sh
npx textlint-rule-wording check ./common.yml ./wording.yml
npx textlint-rule-wording --schema > wording.schema.json
```

[JSON Schema](schema.json)をエディターの入力補助と検証に使えます。YAMLでは、先頭のコメントにパスを書きます。[YAML language server](https://github.com/redhat-developer/yaml-language-server)が読み取り、VS CodeならYAML拡張機能で使えます。

```yaml
# yaml-language-server: $schema=./node_modules/textlint-rule-wording/schema.json
version: 1
```

JSONでは `"$schema": "./node_modules/textlint-rule-wording/schema.json"` と書きます。

区切りや正規表現の妥当性、言語の実行環境での対応状況、`specs` の実行は `textlint-rule-wording check` で確認します。

`textlint-rule-wording --help` には、辞書の作成手順、各書式、例外、キャプチャ、候補、`specs` を含む記述例を載せています。
AIに辞書を作成させる場合も、最初にこのヘルプと `--schema` を参照し、作成後に `check` を実行してください。
`segment --help`、`check --help` からも同じ説明を読めます。

## Markdownの対象

PRHと同じ既定値で `Str` ノードを調べます。
リンク内、引用、斜体は既定で対象外です。見出し、段落、太字は対象です。
コード(その中のコメントも含む)、画像、HTMLコメントは本文として検査しません。離れた `Str` ノードをまたぐ表現には、[`type`](#インラインコードやリンクなどのノード) を使った `sequence` を除いて一致しません。

`checkLink`、`checkBlockQuote`、`checkEmphasis` の既定値は `false`、`checkHeader` と `checkParagraph` は `true` です。
文書内での無効化はtextlintのフィルタールールを使ってください。

## エンジン単体での利用

照合部分は `textlint-rule-wording/engine` の `WordingEngine` として利用できます。
`find(text)` と `fix(text)` は `type` を使わないルールを適用します。使うルールには、文章とノードを順に並べて ``findInline([{ text: "`file`", type: "Code", value: "file" }, { text: "スキーマでは" }])`` のように渡します。`nodeTypes` には、ルールが使う種類が入っています。
この部分はファイルシステムやPRHに依存しません。ルールの `specs` は `engine.verifySpecs()` で実行でき、失敗があれば一覧を含むエラーになります。辞書ファイルの読み込みは `textlint-rule-wording/dictionary` の `loadRules` が担当します。

## ブラウザでの利用

`Intl.Segmenter` に対応したブラウザで、バンドラーを使って利用できます。
JavaScriptのルール配列を照合するだけなら、Node.js用の補助ライブラリやJavaScriptパーサーは不要です。

```js
import { WordingEngine } from "textlint-rule-wording/engine";

const engine = new WordingEngine([{ language: "en", patterns: "comp", expected: "component" }]);
engine.find("comp component");
engine.fix("comp component"); // "component component"
```

textlint用のルールとYAML/JSON辞書の読み込みは、明示的に `/browser` から取得できます。

```js
import wording, { loadRules, WordingEngine } from "textlint-rule-wording/browser";

const options = {
    ruleContents: ["version: 1\nrules:\n  - patterns: comp\n    expected: component"]
};
const engine = new WordingEngine(loadRules(options));
engine.fix("comp"); // "component"
// textlintの設定に { ruleId: "wording", rule: wording, options } を渡す。
```

パッケージの `browser` 条件に対応するバンドラーでは、通常のimportもブラウザ用に切り替わります。
`rules` と `ruleContents` に対応し、ファイルシステムを使う `rulePaths` はエラーにします。
複数の辞書を使う場合は、各辞書を別々の文字列として `ruleContents` に渡してください。

`@textlint/kernel` 15.8.0と組み合わせる場合、kernelのAST検証が使う `node:assert` にブラウザ用の補助設定が必要です。
[ブラウザ用の結合テスト](test/browser.test.ts)では、esbuildで `node:assert` を `assert` に置き換え、同ライブラリ用に `process` を注入しています。
このルール単体にはどちらも不要です。

## 制約

`Intl.Segmenter` は品詞、読み、動詞の原形を返しません。形態素解析の代わりに同じ品詞規則を適用することはできません。
区切り方は実行環境のICUに依存します。利用するNode.jsで辞書の `specs` を実行してください。
語の途中の誤字、活用した表現、複合語は、別の文字列・例外・正規表現を明示する必要がある場合があります。
PRHの辞書形式そのものを読み込む互換レイヤーは含みません。移植済みのjs-primer辞書を例として用意しています。

## 開発と検証

Node.js 22以上、pnpm 10.15.0、Git 2.54以上を使います。
このリポジトリで依存パッケージをインストールし、ビルドします。

```sh
pnpm install --frozen-lockfile
pnpm build
```

`pnpm install` の `prepare` でリポジトリの `.gitconfig` を取り込み、コミット前に `pnpm lint` と `pnpm format:check` を実行します。
`ignore-scripts=true` を使っている環境では、`pnpm prepare` を一度実行してください。
設定ファイルでhookを登録する方法は、[Gitの公式ドキュメント](https://git-scm.com/docs/git-hook)を参照してください。

ビルドしたルールを試す場合は、利用先のプロジェクトでローカルパッケージを指定します。
設定と実行は[使い方](#使い方)と同じです。

```sh
npm install --save-dev textlint /path/to/textlint-rule-wording
```

このリポジトリ内では `node lib/cli.js` でCLIを直接実行できます。
テストや整形のチェック、辞書の移植、配布用パッケージの作成は次のコマンドで行います。

```sh
pnpm test
pnpm lint
pnpm typecheck
pnpm format:check
pnpm migrate:js-primer
pnpm verify:js-primer /path/to/js-primer
pnpm profile
pnpm compare
pnpm pack --out /tmp/textlint-rule-wording.tgz
```

テストはTypeScriptで記述し、`tsx` で実行します。`pnpm typecheck` は実装とテストの両方を確認し、`pnpm test` でも型チェックを実行します。
ルールのテストは `textlint-tester` とMochaで、診断位置・修正結果・候補を検証します（`pnpm test:rules`）。
形式別のfixturesも同じテストで実行し、期待値は自動更新しません。
エンジン・辞書・CLIの単体テストとPRHとの比較は `node:test` で実行します（`pnpm test:unit`）。
ブラウザ用のテストでは、配布用のエントリーをesbuildでバンドルし、Node.jsのグローバル変数を渡さないVMで辞書の照合とtextlintによる修正を確認します。
通常のテストにはネットワークやjs-primerのチェックアウトは不要です。
`verify:js-primer` は指定したチェックアウトを読み取り、比較結果をこのプロジェクトの `docs/js-primer-comparison.json` に保存します。
`pnpm profile` は、ルールの読み込みとjs-primerの検査にかかる時間を測り、CPU時間の長い関数を一覧にします。
`pnpm compare` は `origin/main` も測り、検出結果の違いも調べます。別のコミットと比べるには `--base <ref>` を指定します。どちらも初回にjs-primerをダウンロードします。
結果は、Chrome DevToolsで開けるCPUプロファイルも含めて `profile-result/` に保存します。CIでもプルリクエストごとに同じ比較を行い、ジョブの概要に書き出します。

## License

MIT © azu。移植した辞書・テスト用例の出典とライセンスは[第三者の資料](test/fixtures/upstream/README.md)を参照してください。
