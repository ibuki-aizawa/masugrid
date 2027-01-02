# Masugrid

[![npm の版](https://img.shields.io/npm/v/masugrid?logo=npm)](https://www.npmjs.com/package/masugrid)
[![対応する Node.js の版](https://img.shields.io/node/v/masugrid?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![ライセンス](https://img.shields.io/npm/l/masugrid)](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)
[![プレイグラウンドの公開状態](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml)

[English](https://github.com/ibuki-aizawa/masugrid/blob/main/README.md) | 日本語

Markdown で書いた仕様書を、Mermaid の図ごと、提出用の Excel 方眼紙に変換します。

仕様書は Markdown のまま Git で管理し、お客様に出すときだけ Excel にする、という使い方のための道具です。

すべての開発者が本来の仕事に専念できるように、Excel の見た目を整える作業を引き受けます（[Masugrid の目指すこと](https://ibuki-aizawa.github.io/masugrid-docs/mission.html)）。

- **試す:** [プレイグラウンド](https://ibuki-aizawa.github.io/masugrid/)。ブラウザーの中だけで変換し、原稿をどこにも送信しません。
- **詳しく知る:** [Masugrid Docs](https://ibuki-aizawa.github.io/masugrid-docs/)

> 開発中の試作です。提出の前に、Excel の印刷プレビューを確かめてください。設定の書き方は、これから変わることがあります。

![標準のテーマで変換した例](https://raw.githubusercontent.com/ibuki-aizawa/masugrid/main/docs/standard.png)

## 使い方

Node.js 22.18 以上が必要です。

```sh
npm install -g masugrid --allow-scripts=puppeteer
masugrid spec.md
```

原稿と同じ場所に `spec.xlsx` ができます。`--allow-scripts=puppeteer` は、Mermaid の図を描く Chrome を一緒に入れるための指定です。

Windows では、Node.js なしで使える [exe](https://ibuki-aizawa.github.io/masugrid-docs/getting-started.html#windows) もあります。

## できること

- 文章と表を正方形のマスに割り付け、必要な行数だけ結合する
- 表紙（押印欄つき）、改訂履歴、ページ番号のある目次を作る
- Mermaid の図と画像を貼り、図と表に番号を付けて、本文から参照する
- 印刷の設定も付ける。横幅を用紙に収め、図や表の行の途中で改ページしない
- [YAML のテーマ](https://ibuki-aizawa.github.io/masugrid-docs/themes.html)で見た目を変える。お客様指定の [Excel テンプレート](https://ibuki-aizawa.github.io/masugrid-docs/excel-template.html)も使える
- [自動テストの結果](https://ibuki-aizawa.github.io/masugrid-docs/automated-tests.html)（CTRF）をインポートする。[GitHub Actions](https://ibuki-aizawa.github.io/masugrid-docs/github-actions.html) でも動く

## 原稿の例

````markdown
---
title: 備品貸出管理システム
subtitle: 基本設計書
version: 1.1
date: 2026-12-30
---

# 機能設計

機能は[表: 機能一覧]に示します。

表: 機能一覧

| ID | 機能名 |
| --- | --- |
| F-01 | 備品検索 |
| F-02 | 貸出申請 |

```mermaid
flowchart LR
  accTitle: 申請の流れ
  申請 --> 承認 --> 貸出
```
````

ほかの書き方は、[書き方の一覧](https://ibuki-aizawa.github.io/masugrid-docs/syntax.html)を参照してください。

## 関連するプロジェクト

- [Masugrid Studio](https://ibuki-aizawa.github.io/masugrid-studio/): 仕様書とテーマを画面で作る
- [テーマギャラリー](https://ibuki-aizawa.github.io/masugrid-themes/): できあがったテーマを選ぶ

## 開発

```sh
git clone https://github.com/ibuki-aizawa/masugrid.git
cd masugrid
npm install
npm run build
node dist/cli.js examples/spec.md -o spec.xlsx
```

```sh
npm run check   # 型の検査
npm test        # TEST_BROWSER=1 を付けると、本物のブラウザーを使うテストも動く
```

`npm install` で Chrome が入らなかったときは、`npx puppeteer browsers install chrome-headless-shell` を実行してください。

## ライセンス

[Apache License 2.0](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)

依存しているライブラリには、それぞれのライセンスが適用されます。Mermaid が使う elkjs は EPL-2.0 です。ライブラリをまとめて1つのファイルにして配るときは、各ライブラリの著作権表示とライセンスを付けてください。
