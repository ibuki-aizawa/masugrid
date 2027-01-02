---
title: Equipment Lending System
subtitle: Basic Design
client: Example Trading Co., Ltd.
author: Sample Development Inc.
version: 1.1
date: 2026-12-30
document_id: SMP-BD-001
approval: [Approved, Reviewed, Prepared]
variables:
  project_code: PJ-0042
---

<section class="revisions">

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0 | 2026-12-01 | Yamada | First version |
| 1.1 | 2026-12-30 | Sato | Added overdue notices. Added the status "Overdue", and revised the state diagram and the list of screens |

</section>

# Introduction

## Purpose

This document defines the basic design of the Equipment Lending System, which manages the lending and return of office equipment such as laptops, projectors and test smartphones. It gives developers and operators the same basis for implementation and testing.

## Terms

Table: Terms

| Term | Meaning |
| --- | --- |
| Item | A piece of equipment that can be lent. Each one has an asset number |
| User | An employee who borrows items. Identified by employee number |
| Administrator | A person who registers items and approves loans |

> All companies, people and systems in this document are fictional.

# System configuration

## Overview

[Figure: Overview] shows the configuration.

Users work with the screens in a browser. Notices are sent by a batch job **once a day**.

```mermaid
flowchart LR
  accTitle: Overview
  U[User] --> W[Web app]
  A[Administrator] --> W
  W --> API[API server]
  API --> DB[(Database)]
  B[Notice batch] --> DB
  B --> M[Mail server]
```

## Environment

- Server
  - OS: Ubuntu 24.04 LTS
  - Database: PostgreSQL 17
- Client
  - Latest version of Google Chrome
  - Latest version of Microsoft Edge

# Features

## Feature list

Table: Feature list

| ID | Feature | Description | Used by | Priority |
| :-- | :-- | :-- | :-: | --: |
| F-01 | Search items | Search by name, category and lending status, and list the results | Everyone | 1 |
| F-02 | Request a loan | Request an item with a planned return date | User | 1 |
| F-03 | Approve a loan | Check a request and approve or reject it. A rejection needs a reason | Admin | 1 |
| F-04 | Record a return | Check the condition of the returned item and record the return | Admin | 2 |
| F-05 | Overdue notice | Send an email to users who are past the return date | System | 3 |

## Loan request

1. The user searches for an item and opens its details.
2. The user enters a planned return date and sends the request.
   1. The return date must be within 30 days of the request.
   2. Items already on loan cannot be requested.
3. When the administrator approves it, the status becomes "On loan".

```mermaid
sequenceDiagram
  accTitle: Loan request
  actor U as User
  participant W as Web app
  participant S as API server
  participant D as Database
  U->>W: Request a loan
  W->>S: POST /loans
  S->>D: Check the item's status
  D-->>S: Available
  S->>D: Save the request
  S-->>W: 201 Created
  W-->>U: Show the request number
```

## Lending status

The status changes as shown in [Figure: Lending status].

```mermaid
stateDiagram-v2
  accTitle: Lending status
  state "On loan" as OnLoan
  [*] --> Available
  Available --> Requested: Request
  Requested --> OnLoan: Approve
  Requested --> Available: Reject
  OnLoan --> Overdue: Past the return date
  OnLoan --> Available: Return
  Overdue --> Available: Return
```

# Data design

## ER diagram

```mermaid
erDiagram
  accTitle: ER diagram
  USERS ||--o{ LOANS : "borrows"
  ITEMS ||--o{ LOANS : "is lent in"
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

## Table definition: loans

Table: Columns of loans

| Column | Type | NULL | Description |
| --- | --- | :-: | --- |
| `id` | bigint | No | Primary key |
| `user_id` | bigint | No | The user. Refers to `users.id` |
| `item_id` | bigint | No | The item. Refers to `items.id` |
| `due_date` | date | No | Planned return date |
| `returned_at` | timestamptz | Yes | Date and time of return. NULL until returned |

# Interface design

## Loan request API

Requests are saved in the form of [Table: Columns of loans].

See the [HTTP specification](https://www.rfc-editor.org/rfc/rfc9110) for details.

```json
{
  "item_id": 1024,
  "due_date": "2027-01-15",
  "note": "For use at an exhibition"
}
```

~~The old XML format is not supported.~~ (Removed in 1.1)

## Screen image

![Image of the loan request screen](images/screen.png)

# Development plan

```mermaid
gantt
  accTitle: Development schedule
  title Development schedule
  dateFormat YYYY-MM-DD
  axisFormat %m/%d
  section Design
    Basic design :done, a1, 2026-12-01, 30d
    Detailed design :a2, after a1, 21d
  section Build
    Development :a3, after a2, 40d
    Testing :a4, after a3, 20d
```
