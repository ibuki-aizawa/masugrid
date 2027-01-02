# Masugrid

[![npm の版](https://img.shields.io/npm/v/masugrid?logo=npm)](https://www.npmjs.com/package/masugrid)
[![対応する Node.js の版](https://img.shields.io/node/v/masugrid?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![ライセンス](https://img.shields.io/npm/l/masugrid)](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)
[![変換のページの公開状態](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml)

Markdown で書いた仕様書を、Mermaid の図ごと、提出用の Excel 方眼紙に変換します。

仕様書は Markdown のまま Git で管理し、お客様に出すときだけ Excel にする、という使い方のための道具です。

すべての開発者が本来の仕事に専念できるように、Excel の見た目を整える作業を引き受けます([Masugrid の目指すこと](https://ibuki-aizawa.github.io/masugrid-docs/mission.html))。

[変換のページ](https://ibuki-aizawa.github.io/masugrid/)で、何も入れずに試せます。変換はブラウザーの中だけで行い、原稿をどこにも送信しません。

詳しい使い方と仕様は、[Masugrid Docs](https://ibuki-aizawa.github.io/masugrid-docs/)を参照してください。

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

Mermaid の図は Chrome で描きます。`--allow-scripts=puppeteer` は、その Chrome を一緒に入れるための指定です。図のない原稿なら、Chrome は要りません。「ブラウザーを起動できません」と出たときは、[直し方](https://ibuki-aizawa.github.io/masugrid-docs/getting-started.html#browser)を参照してください。

### Node.js なしで使う(Windows)

[masugrid-windows-x64.zip](https://github.com/ibuki-aizawa/masugrid/releases/latest/download/masugrid-windows-x64.zip)(約 55 MB)をダウンロードして展開します。展開したフォルダーを PowerShell で開き、原稿の Markdown を渡します。

```powershell
.\masugrid.exe spec.md
```

Mermaid の図は、PC に入っている Edge か Chrome で描きます。署名を付けていないため、初めて動かすときに Windows の警告が出ることがあります。

## できること

- 正方形のマスに割り付け、段落や表の行を必要な行数だけ結合する
- 表紙(押印欄つき)、改訂履歴、ページ番号とリンクのある目次を作る
- 章ごとにシートを分け、見出しに番号を付ける
- Mermaid の図と画像を貼り、「図 1」のような番号を付ける。図の説明は Mermaid の `accTitle` から取る
- 表に「表 1  機能一覧」のような番号と題名を付け、本文から図や表を番号とリンクで指す
- 印刷の設定も付ける。横幅は用紙1枚に収め、図や表の行が途中で切れない位置で改ページする。ページをまたぐ表には、見出し行を付け直す
- 表、箇条書き、番号つきリスト、チェックリスト、引用、コード、太字、打ち消し線、リンク
- `> [!NOTE]` などのアラート。補足、ヒント、重要、警告、注意を色で分ける

脚注や数式など、まだできないことは [Docs](https://ibuki-aizawa.github.io/masugrid-docs/index.html#limits) にまとめています。

## 原稿の書き方

先頭の front matter に、文書の情報を書きます。どれも省略できます。章は `#` で始めます。

````markdown
---
title: 備品貸出管理システム
subtitle: 基本設計書
client: 架空商事株式会社 御中
author: サンプル開発株式会社
version: 1.1
date: 2026-12-30
approval: [承認, 審査, 作成]
---

# 機能設計

機能は[表: 機能一覧]に示します。

表: 機能一覧

| ID | 機能名 |
| --- | --- |
| F-01 | 備品検索 |
| F-02 | 貸出申請 |

申請の流れは[図: 申請の流れ]に示します。

```mermaid
flowchart LR
  accTitle: 申請の流れ
  申請 --> 承認 --> 貸出
```
````

ほかの書き方は、[書き方の一覧](https://ibuki-aizawa.github.io/masugrid-docs/syntax.html)を参照してください。

## テーマ

見た目はすべてテーマで決まります。組み込みのテーマは `standard` と、白黒印刷用の `mono` です。

自分のテーマは YAML で書きます。`extends` で元のテーマを選び、変えたい所だけを書きます。

```yaml
extends: standard
text:
  font: ＭＳ 明朝
table:
  headFill: D9EAD3
```

```sh
masugrid spec.md --theme my-theme.yaml
```

詳細は、[見た目を変える](https://ibuki-aizawa.github.io/masugrid-docs/themes.html)と[テーマの項目一覧](https://ibuki-aizawa.github.io/masugrid-docs/theme-fields.html)を参照してください。

[テーマのギャラリー](https://ibuki-aizawa.github.io/masugrid-themes/)から、できあがったテーマの YAML をダウンロードして使うこともできます。[Masugrid Studio](https://ibuki-aizawa.github.io/masugrid-studio/) では、YAML を書かずに、表紙、見出し、表の見た目を画面で決めてテーマを作れます。

### お客様指定の Excel を雛形にする

テーマの `excelTemplate` に xlsx を指定すると、表紙とページ枠をその Excel から写します。雛形の作り方は、[お客様の様式を使う](https://ibuki-aizawa.github.io/masugrid-docs/excel-template.html)を参照してください。

![お客様の様式を雛形にした例](https://raw.githubusercontent.com/ibuki-aizawa/masugrid/main/docs/customer.png)

## ほかの使い方

詳細は、それぞれの Docs のページを参照してください。

| やりたいこと | Docs のページ |
| --- | --- |
| 改訂履歴や用語集などのページを作る | [セクション](https://ibuki-aizawa.github.io/masugrid-docs/sections.html) |
| 自動テストの結果を、単体試験項目書に入れる(0.3.0 より後の版) | [自動テスト結果のインポート](https://ibuki-aizawa.github.io/masugrid-docs/automated-tests.html) |
| AI に仕様書を書いてもらう | [AI に書いてもらう](https://ibuki-aizawa.github.io/masugrid-docs/ai.html) |
| 仕様書を更新するたびに、GitHub の上で Excel を作る | [GitHub Actions](https://ibuki-aizawa.github.io/masugrid-docs/github-actions.html) |
| Node.js やブラウザーのコードから変換する | [プログラムから使う](https://ibuki-aizawa.github.io/masugrid-docs/api.html) |
| コマンドのオプションを調べる | [CLI](https://ibuki-aizawa.github.io/masugrid-docs/cli.html) |
| 注意やエラーの意味を調べる | [困ったとき](https://ibuki-aizawa.github.io/masugrid-docs/troubleshooting.html) |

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
