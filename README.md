# Masugrid

[![npm の版](https://img.shields.io/npm/v/masugrid?logo=npm)](https://www.npmjs.com/package/masugrid)
[![対応する Node.js の版](https://img.shields.io/node/v/masugrid?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![ライセンス](https://img.shields.io/npm/l/masugrid)](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)
[![変換のページの公開状態](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml)

Markdown で書いた仕様書を、Mermaid の図ごと、提出用の Excel 方眼紙に変換します。

仕様書は Markdown のまま Git で管理し、お客様に出すときだけ Excel にする、という使い方のための道具です。

[変換のページ](https://ibuki-aizawa.github.io/masugrid/)で、何も入れずに試せます。変換はブラウザーの中だけで行い、原稿をどこにも送信しません。

> 開発中の試作です。[examples](https://github.com/ibuki-aizawa/masugrid/tree/main/examples) の見本2つは、Microsoft Excel での画面の表示と印刷プレビューを確かめています。ほかの原稿や雛形では、提出の前に印刷プレビューを確かめてください。設定の書き方は、これから変わることがあります。

![標準のテーマで変換した例](https://raw.githubusercontent.com/ibuki-aizawa/masugrid/main/docs/standard.png)

## 使い方

Node.js 22.18 以上が必要です。npm から入れて、原稿の Markdown を渡します。

```sh
npm install -g masugrid --allow-scripts=puppeteer
masugrid spec.md
```

原稿と同じ場所に、同じ名前の `spec.xlsx` ができます。別の場所や名前にするときは、`-o 提出用.xlsx` のように指定します。見本は、[原稿](https://github.com/ibuki-aizawa/masugrid/blob/main/examples/spec.md)と[できあがりの Excel](https://github.com/ibuki-aizawa/masugrid/blob/main/examples/spec.xlsx) を見てください。

入れずに一度だけ使うなら、`npx masugrid spec.md` でも変換できます。

Mermaid の図は Chrome で描きます。`--allow-scripts=puppeteer` は、その Chrome を一緒に入れるための指定です。図のない原稿なら、Chrome は要りません。

- **「ブラウザーを起動できません」と出たとき:** そこに表示される `npx puppeteer …` のコマンドを実行すると、Chrome が入ります。手元の Chrome か Edge の場所を `--browser` で指定しても動きます。
- **コンテナの中で root として動かすとき:** `--no-sandbox` を付けてください。

## できること

- 正方形のマスに割り付け、段落や表の行を必要な行数だけ結合する
- 表紙(押印欄つき)、改訂履歴、ページ番号とリンクのある目次を作る
- 章ごとにシートを分け、見出しに番号を付ける
- Mermaid の図と画像を貼り、「図 1」のような番号を付ける。図の説明は Mermaid の `accTitle` から取る
- 表に「表 1  機能一覧」のような番号と題名を付け、本文から図や表を番号とリンクで指す
- 印刷の設定も付ける。横幅は用紙1枚に収め、図や表の行が途中で切れない位置で改ページする。ページをまたぐ表には、見出し行を付け直す
- 表、箇条書き、番号つきリスト、チェックリスト、引用、コード、太字、打ち消し線、リンク
- `> [!NOTE]` などのアラート。補足、ヒント、重要、警告、注意を色で分ける

## 原稿の書き方

先頭の front matter に、文書の情報を書きます。どれも省略できます。

```yaml
---
title: 備品貸出管理システム
subtitle: 基本設計書
client: 架空商事株式会社 御中
author: サンプル開発株式会社
version: 1.1
date: 2026-12-30
document_id: SMP-BD-001
approval: [承認, 審査, 作成]
theme: mono
---
```

上の項目のほかに、次の2つも書けます(0.3.0 より後の版)。

```yaml
---
masugrid: "0.4"
title: 備品貸出管理システム
variables:
  project_code: PJ-0042
---
```

- **`variables`:** ヘッダー、フッター、Excel の雛形に差し込む、独自の値です。`{{project_code}}` と書いた場所に入ります。`variables` の外に書いた独自の項目を差し込む書き方は非推奨で、次のメジャーバージョンで使えなくなります。
- **`masugrid`:** この原稿を変換する Masugrid の版です。書いた桁までが同じなら変換し、違えば止まります。`"0.4"` は 0.4 のどの版にも合い、`"0.4.1"` は 0.4.1 だけに合います。その版で変換するには `npx masugrid@0.4` を使います。プレイグラウンドと Studio では、止まらずに注意を出します。

章は `#` で始めます。`# 文書名` が1つだけで、その下に `## 章` が続く原稿では、`#` を文書名として扱います。好きな位置で改ページするには `<!-- pagebreak -->` と書きます。

表の題名と、図や表への参照は、次のように書きます(0.1.1 より後の版)。

```markdown
機能は[表: 機能一覧]に、申請の流れは次の章に示します。

表: 機能一覧

| ID | 機能名 |
| --- | --- |
| F-01 | 備品検索 |
```

- **表の題名:** 表のすぐ前の段落に `表: 題名` と書くと、「表 1  機能一覧」になって表の上に付きます。「表 {n}  {text}」の形は、テーマの `labels.table` で変えられます。
- **参照:** `[表: 題名]` や `[図: 図の説明]` と書くと、「表 1」「図 1」に置き換わり、そこへ飛べます。同じ題名の図や表がないときは、書いた文字のまま残し、注意を出します。
- **リンクの付き方:** Excel のリンクはセルに1つなので、1つの段落や表のセルに行き先が2つ以上あると、番号だけを入れます。LibreOffice で開くと、リンクのあるセルは文字全体に青い下線が付き、太字などの書式が消えて見えます。

表のセルは、`<<` で左のセルと、`^^` で上のセルと結合できます(0.2.0 より後の版)。

```markdown
| No. | 入力 | << | 備考 |
| --- | --- | --- | --- |
| ^^ | 項目名 | 型 | ^^ |
| 1 | 社員番号 | 数字 | 必須 |
| 2 | 氏名 | 文字 | ^^ |
| 合計 | 2 項目 | << | << |
```

- **見出しの段:** 1行目の見出しから `^^` でつながる行も、見出しになります。`^^` でつながらない2段の見出しは、1行目に `<<` があれば、2段目のあとに区切りの行(`| --- | --- |`)をもう一度書いて示せます。
- **ページの境目:** 縦に結合した行は、半ページまでなら同じページにまとめます。それより長いときはページの境目で分け、次のページにも同じ文字を入れます。
- **寄せ方:** 横に結合したセルは、列の寄せ方がそろっていればそれに従い、違えば左に寄せます。
- **記号をそのまま出すとき:** `\<<`、`\^^` と書きます。結合した範囲が長方形にならないときは、行番号を示して止まります。

### 改訂履歴や用語集などのページ

`<section class="名前">` と `</section>` で囲んだところは、独立したシートになります(0.2.0 より後の版)。改訂履歴は `revisions` という名前で、中に表を書きます。

```markdown
<section class="revisions">

| 版 | 日付 | 担当 | 改訂内容 |
| --- | --- | --- | --- |
| 1.0 | 2026-12-01 | 山田 | 初版作成 |

</section>

<section class="glossary">

# 用語集

| 用語 | 意味 |
| --- | --- |
| 備品 | 貸出の対象となる物品 |

</section>
```

- **名前:** `glossary` のような名前は自由に決められ、日本語も使えます。見た目は[テーマ](#テーマ)の `sections` で名前ごとに決めます。同じ名前を何度も使えば、同じ形のページがそろいます。`cover`、`default`、`figures`、`tables` は、これから働きを付けるために空けてあるので、ほかの名前にしてください。
- **順番:** 表紙のあとに、書いた順で並びます。
- **目次:** 書かなくても、目次に載る最初のページの前に付きます。位置を変えるときは、そこに次のように書きます。

  ```markdown
  <section class="toc">
  {{ toc }}
  </section>
  ```

- **空行:** タグの次には空行を入れてください。空行がないと、中の見出しや表を Markdown として読めないので、行番号を示して止まります。`{{ toc }}` だけのときは要りません。

front matter に `revisions` を並べる今までの書き方も、まだ使えます。非推奨のため注意が出て、次のメジャーバージョンで使えなくなります。

細かい決まりは、次の AI 用の案内にまとめています。自分で書くときにも使えます。

### 自動テストの結果を入れる

単体試験項目書のような文書に、テスト結果の共通形式 [CTRF](https://ctrf.io) の JSON を入れられます(0.3.0 より後の版)。Jest、Vitest、Playwright、pytest などから、CTRF 用のレポーターで出力できます。

```markdown
---
title: 備品貸出管理システム
subtitle: 単体試験項目書
ctrf: ctrf/ctrf-report.json
---

# 結果のまとめ

{{ ctrf }}

# 貸出

| 項番 | 方法 | 確認内容 | 結果 | 実施日 |
| --- | --- | --- | --- | --- |
| UT-LND-01 | 自動 | 貸し出すと、貸出中になる | | |
| UT-LND-02 | 手動 | 届いたメールが文字化けしない | 合格 | 2027-01-15 |
```

- **自動テストの項目:** テスト名の先頭に `UT-LND-01 貸し出すと…` のように項番を書きます。「項番」が同じ行の「結果」と「実施日」が埋まります。
- **手で確かめる項目:** 合う自動テストがない行は、書いた結果と実施日をそのまま残します。空なら「未実施」になります。
- **`{{ ctrf }}`:** 見出しごとの件数の表になります。手で確かめる項目も数えます。
- **テストの前:** CTRF のファイルがなければ、注意を出して、結果が空の項目を「未実施」にします。

ファイルはコマンドの `--ctrf` でも指定でき、原稿の `ctrf` より優先します。「合格」「不合格」「未実施」の文字は、テーマの `ctrf` で変えられます。

## AI に仕様書を書いてもらう

書き方の決まりを1つのファイルにまとめた [AI 用の案内](https://github.com/ibuki-aizawa/masugrid/blob/main/docs/ai-guide.md)を用意しています。これを、お使いの AI に渡してください。文章を書ける AI なら、どれでも使えます。

1. **案内を渡す:** 上のリンクからファイルを保存して添付するか、中身を貼り付けます。手元のファイルを読める AI には、保存した場所を伝えます。
2. **頼む:** 要件のメモや議事録などの資料と一緒に、次のように頼みます。

   ```text
   渡した「Masugrid 用の仕様書の書き方」に従って、仕様書を Markdown で書いてください。
   - 文書名と種類: （例: 備品貸出管理システム 基本設計書）
   - 提出先と作成者: （例: 架空商事株式会社 御中、サンプル開発株式会社）
   - 版と発行日: （例: 1.0、2027-01-15）
   - 入れたい章: （例: 目的、機能一覧、画面、データ）
   - もとにする資料: （添付か、貼り付け）
   資料から分からないことは、書き始める前に質問してください。
   ```

3. **保存して変換する:** できた Markdown を `spec.md` のような名前で保存し、`masugrid spec.md` で変換します。画像を使うときは、原稿に書かれたパスに置きます。
4. **直してもらう:** 「注意:」で始まる行やエラーが出たら、その文をそのまま AI に渡し、直した全体をもう一度もらいます。
5. **確かめる:** 書かれた内容が正しいかと、Excel の印刷プレビューを、提出の前に見ます。

すでにある仕様書も、「この仕様書を、渡した書き方に直してください。内容は変えないでください」と頼めば、同じ手順で使えます。

## テーマ

見た目はすべてテーマで決まります。組み込みのテーマは `standard` と、白黒印刷用の `mono` です。

自分のテーマは YAML で書きます。`extends` で元のテーマを選び、変えたい所だけを書きます。

```yaml
extends: standard
text:
  font: ＭＳ 明朝
headings:
  h1: { size: 16, color: 000000, fill: D9EAD3 }
table:
  headFill: D9EAD3
mermaid:
  theme: forest
```

```sh
masugrid spec.md --theme my-theme.yaml
```

表紙の組み方は `cover.layout` で選びます(0.1.1 以降)。`center`（標準）のほかに、`band`（色の帯）、`side`（左端の色の柱）、`plain`（左寄せ）、`formal`（外枠と日付つきの押印欄）があります。`cover.approval` に見出しを並べると、原稿に `approval` がなくても表紙に押印欄が付きます。

アラートの色は `alerts` で種類ごとに変えます(0.1.1 より後の版)。`color` は見出しの文字、`fill` は塗り、`barColor` は左の線です。`null` にすると、文字は本文、塗りと線は引用(`quote`)と同じ色になります。`mono` では、すべて `null` です。

```yaml
alerts:
  note: { color: 1F5FA8, fill: EEF4FB, barColor: 2F75C0 } # 補足
  tip: { color: 2E7031, fill: EFF7EF, barColor: 4C9A50 } # ヒント
  important: { color: 6B3FA0, fill: F5F0FB, barColor: 8A5CC4 } # 重要
  warning: { color: 855900, fill: FFF8E1, barColor: E0A100 } # 警告
  caution: { color: B3261E, fill: FDF0EF, barColor: D0362C } # 注意
```

原稿の `<section class="名前">` ごとの見た目は、`sections` に同じ名前で書きます(0.2.0 より後の版)。

```yaml
sections:
  revisions:
    title: 変更履歴
    rows: 20             # 20行になるまで空の行を足す。用紙の下端は越えない
    columns:
      - { label: 版, width: 3, align: center }
      - { label: 改訂内容 } # 幅を省くと、残りを中身に合わせて分ける
  glossary:
    numbering: false     # 見出し番号を付けない
    toc: false           # 目次に載せない
    table: { headFill: FFF2CC } # このセクションの表だけ色を変える
```

| 項目 | 内容 |
| --- | --- |
| `title` | ページの上に置く題。セクションの先頭に見出しを書くと、その文字が題になる |
| `numbering` | 見出し番号を付けるか。省くと文書と同じ |
| `toc` | 中の見出しを目次に載せるか。省くと載せる |
| `depth` | `{{ toc }}` の目次に、何段目の見出しまで載せるか |
| `columns` | 表の列の `width`（マスの数）と `align`。`label` が見出しと同じ列に使う |
| `rows` | 最後の表に、この行数になるまで空の行を足す |
| `text`、`headings`、`titles`、`table`、`list`、`code`、`quote` | テーマの同じ名前の項目を、このセクションの中だけ変える。書かなかった項目は文書と同じ |
| `header`、`footer` | このセクションのヘッダーとフッター。省くと文書と同じものを継承する。`false` でなし、`{ left, center, right }` で書き換え |
| `frame` | Excel の雛形のページ枠。省くと継承する。`false` で枠なし、雛形のほかのシートの名前でその枠を使う |

`revisions` と `toc` は、書かなくても、題と番号なしの見た目が付きます。テーマにない名前のセクションは、デフォルトと同じ見た目のページになり、注意が出ます。表紙は、`cover` の `header` と `footer` に `default` と書くと、文書と同じものが付きます。

[テーマのギャラリー](https://ibuki-aizawa.github.io/masugrid-themes/)から、できあがったテーマの YAML をダウンロードして使うこともできます。変換のページでは、ギャラリーのテーマをそのまま選べます。

[Masugrid Studio](https://ibuki-aizawa.github.io/masugrid-studio/) では、YAML を書かずに、表紙、見出し、表の見た目を画面で決めてテーマを作れます。

書ける項目と標準の値は [src/theme.ts](https://github.com/ibuki-aizawa/masugrid/blob/main/src/theme.ts) にあります。知らない項目や間違った値は、場所を示して止まります。

### お客様指定の Excel を雛形にする

テーマの `excelTemplate` に xlsx を指定すると、表紙とページ枠をその Excel から写します。

![お客様の様式を雛形にした例](https://raw.githubusercontent.com/ibuki-aizawa/masugrid/main/docs/customer.png)

- **表紙:** 「表紙」という名前のシートを、列の幅、行の高さ、書式、画像ごと写します。
- **ページ枠:** `{{body}}` と書いたセルのあるシートを使います。その行より上が、各ページの先頭に繰り返す枠になります。本文を置く幅まで、`{{body}}` のセルを横に結合してください。このシートの列は、すべて同じ幅にします。
- **差し込み:** `{{title}}` や `{{version}}` は、front matter の値に置き換わります。`project_code` のような独自の値は、front matter の `variables` に書きます。`{{sheet}}` は章の名前になります。

図形、テキストボックス、グラフ、条件付き書式、入力規則は写しません。見つけたときは注意を出します。日付や数値の表示形式も写さないので、雛形には文字として入れてください。

例は [examples/themes](https://github.com/ibuki-aizawa/masugrid/tree/main/examples/themes) にあります。

## GitHub Actions で使う

仕様書を更新するたびに、GitHub の上で Excel を作れます。次の内容を、仕様書のあるリポジトリの `.github/workflows/masugrid.yml` に置いてください。

```yaml
name: 仕様書を Excel にする
on:
  push:
    paths: ["docs/**"]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  excel:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: ibuki-aizawa/masugrid@v0
        with:
          files: docs/**/*.md
      - uses: actions/upload-artifact@v7
        with:
          name: excel
          path: masugrid-out
```

できた Excel は、リポジトリの Actions から実行結果を開き、一番下の Artifacts から取れます。

| 入力 | 説明 |
| --- | --- |
| `files` | 変換する Markdown。複数あるときは1行に1つ書く。必須 |
| `theme` | テーマの名前(`standard`、`mono`)か、リポジトリの中の YAML。原稿の指定より優先する |
| `output` | Excel を置くフォルダー。省略すると `masugrid-out` |
| `browser` | 図を描く Chrome / Edge の場所。省略すると、実行環境に入っている Chrome を使う |

作った Excel のパスは、出力の `files` に1行に1つ入ります。

- `ubuntu-latest`、`ubuntu-24.04`、`windows-latest`、`macos-latest` で動作を確かめています。Ubuntu では、図の文字に使う日本語のフォントを自動で入れます。
- リポジトリの外にある画像やテーマは読みません。
- 1つでも変換できない仕様書があると、残りを変換したうえで失敗になります。理由は実行結果に出ます。
- 原稿の `masugrid` が action の版と合わないときも、その仕様書は変換できなかったものとして扱います。`uses:` の `@v0` を `@v0.4.0` のようなタグに変えると、使う版を決められます。

## プログラムから使う

使う側のプロジェクトに入れます。2行目は、図を描く Chrome を入れるコマンドです。図を使わないなら要りません。

```sh
npm install masugrid
npx puppeteer browsers install chrome-headless-shell
```

```ts
import { readFile, writeFile } from "node:fs/promises";
import { convertFile } from "masugrid/node";

await writeFile("spec.xlsx", await convertFile(await readFile("spec.md", "utf8"), { baseDir: "." }));
```

`convertFile` には、ファイルの読み込みと Mermaid の描画が付いています。`baseDir` は、原稿に書いた画像やテーマのパスの起点です。

変換の中心部の `convert` は、ファイルやブラウザーの起動に触れません。読み込みと図の描画を関数で渡すので、サーバーやブラウザーの中からも呼べます。

```ts
import { convert } from "masugrid";

const xlsx = await convert(markdown, { theme, loadFile, renderDiagrams });
```

## まだできないこと

- 脚注、数式、文の途中の画像、SVG や WebP の画像、ウェブ上の画像
- 図を Excel の図形として編集すること(画像として貼ります)
- A4 以外の用紙をテーマで選ぶこと(雛形を使うときは、A3、B4、B5、レターも雛形のとおりになります)
- 同じセルの中の一部だけをリンクにすること(Excel の制限のため、URL を文字で添えます)

等幅でないフォント(游ゴシック、メイリオなど)では、文字の幅を見積もりで決めるため、行数が多めになることがあります。

## 開発

```sh
git clone https://github.com/ibuki-aizawa/masugrid.git
cd masugrid
npm install
npm run build
node dist/cli.js examples/spec.md -o spec.xlsx
```

`npm install` で Chrome が入らなかったときは、`npx puppeteer browsers install chrome-headless-shell` を実行してください。

```sh
npm run check   # 型の検査
npm test        # テスト。TEST_BROWSER=1 を付けると、本物のブラウザーを使うテストも動く
```

## ライセンス

[Apache License 2.0](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)

依存しているライブラリには、それぞれのライセンスが適用されます。Mermaid が使う elkjs は EPL-2.0 です。ライブラリをまとめて1つのファイルにして配るときは、各ライブラリの著作権表示とライセンスを付けてください。
