---
title: 備品貸出管理システム
subtitle: 基本設計書
client: 架空商事株式会社 御中
author: サンプル開発株式会社
version: 1.1
date: 2026-12-30
document_id: SMP-BD-001
approval: [承認, 審査, 作成]
variables:
  project_code: PJ-0042
---

<section class="revisions">

| 版 | 日付 | 担当 | 改訂内容 |
| --- | --- | --- | --- |
| 1.0 | 2026-12-01 | 山田 | 初版作成 |
| 1.1 | 2026-12-30 | 佐藤 | 延滞通知の仕様を追加。貸出状態に「延滞」を追加し、状態遷移図と画面一覧を見直した |

</section>

# はじめに

## 目的

本書は、社内の備品（ノート PC、プロジェクター、検証用スマートフォンなど）の貸出と返却を管理する「備品貸出管理システム」の基本設計を定めるものです。開発者と運用担当者が、同じ前提で実装と試験を進められるようにすることを目的とします。

## 用語

表: 用語の一覧

| 用語 | 説明 |
| --- | --- |
| 備品 | 貸出の対象となる物品。1点ごとに管理番号を持つ |
| 利用者 | 備品を借りる社員。社員番号で識別する |
| 管理者 | 備品の登録と、貸出の承認を行う担当者 |

> 本書に出てくる会社名、人名、システムはすべて架空のものです。

# システム構成

## 全体構成

構成を[図: 全体構成]に示します。

利用者はブラウザーから画面を操作します。通知は**1日1回**のバッチ処理で送ります。

```mermaid
flowchart LR
  accTitle: 全体構成
  U[利用者] --> W[Web 画面]
  A[管理者] --> W
  W --> API[API サーバー]
  API --> DB[(データベース)]
  B[通知バッチ] --> DB
  B --> M[メールサーバー]
```

## 動作環境

- サーバー
  - OS: Ubuntu 24.04 LTS
  - データベース: PostgreSQL 17
- クライアント
  - Google Chrome の最新版
  - Microsoft Edge の最新版

# 機能設計

## 機能一覧

表: 機能一覧

| ID | 機能名 | 概要 | 利用者 | 優先度 |
| :-- | :-- | :-- | :-: | --: |
| F-01 | 備品検索 | 名称、分類、貸出状態で備品を検索し、結果を一覧で表示する | 全員 | 1 |
| F-02 | 貸出申請 | 借りたい備品と返却予定日を指定して申請する | 利用者 | 1 |
| F-03 | 貸出承認 | 申請の内容を確認し、承認または却下する。却下では理由を入力する | 管理者 | 1 |
| F-04 | 返却登録 | 返却された備品の状態を確認し、返却を記録する | 管理者 | 2 |
| F-05 | 延滞通知 | 返却予定日を過ぎた利用者にメールで通知する | システム | 3 |

## 貸出申請の流れ

1. 利用者が備品を検索し、詳細画面を開く。
2. 返却予定日を入力して申請する。
   1. 返却予定日は申請日から30日以内とする。
   2. 貸出中の備品は申請できない。
3. 管理者が承認すると、貸出状態が「貸出中」になる。

```mermaid
sequenceDiagram
  accTitle: 貸出申請の流れ
  actor U as 利用者
  participant W as Web 画面
  participant S as API サーバー
  participant D as データベース
  U->>W: 貸出を申請する
  W->>S: POST /loans
  S->>D: 備品の状態を確認する
  D-->>S: 貸出可
  S->>D: 申請を登録する
  S-->>W: 201 Created
  W-->>U: 受付番号を表示する
```

## 貸出状態

貸出状態は[図: 貸出状態の遷移]のように変わります。

```mermaid
stateDiagram-v2
  accTitle: 貸出状態の遷移
  [*] --> 貸出可
  貸出可 --> 申請中: 申請
  申請中 --> 貸出中: 承認
  申請中 --> 貸出可: 却下
  貸出中 --> 延滞: 期限超過
  貸出中 --> 貸出可: 返却
  延滞 --> 貸出可: 返却
```

# データ設計

## ER 図

```mermaid
erDiagram
  accTitle: ER 図
  USERS ||--o{ LOANS : "借りる"
  ITEMS ||--o{ LOANS : "貸し出される"
  USERS {
    int id PK
    string employee_no
    string name
  }
  ITEMS {
    int id PK
    string asset_no
    string status
  }
  LOANS {
    int id PK
    int user_id FK
    int item_id FK
    date due_date
    date returned_at
  }
```

## テーブル定義: loans

表: loans の列

| 列名 | 型 | NULL | 説明 |
| --- | --- | :-: | --- |
| `id` | bigint | 不可 | 主キー |
| `user_id` | bigint | 不可 | 利用者。`users.id` を参照する |
| `item_id` | bigint | 不可 | 備品。`items.id` を参照する |
| `due_date` | date | 不可 | 返却予定日 |
| `returned_at` | timestamptz | 可 | 返却日時。未返却の場合は NULL |

# インターフェース設計

## 貸出申請 API

申請を[表: loans の列]の形で登録します。

詳細は [HTTP の仕様](https://www.rfc-editor.org/rfc/rfc9110) に従います。

```json
{
  "item_id": 1024,
  "due_date": "2027-01-15",
  "note": "展示会で使用するため"
}
```

~~旧形式の XML には対応しません。~~（1.1 で削除）

## 画面イメージ

![貸出申請画面のイメージ](images/screen.png)

# 開発計画

```mermaid
gantt
  accTitle: 開発スケジュール
  title 開発スケジュール
  dateFormat YYYY-MM-DD
  axisFormat %m/%d
  section 設計
    基本設計 :done, a1, 2026-12-01, 30d
    詳細設計 :a2, after a1, 21d
  section 実装
    開発 :a3, after a2, 40d
    試験 :a4, after a3, 20d
```

---

以上
