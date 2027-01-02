# Masugrid

[![npm version](https://img.shields.io/npm/v/masugrid?logo=npm)](https://www.npmjs.com/package/masugrid)
[![Node.js version](https://img.shields.io/node/v/masugrid?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/npm/l/masugrid)](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)
[![Playground deployment](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/ibuki-aizawa/masugrid/actions/workflows/pages.yml)

English | [日本語](https://github.com/ibuki-aizawa/masugrid/blob/main/README.ja.md)

Masugrid converts specifications written in Markdown, Mermaid diagrams included, into *Excel hōganshi*: the graph-paper style workbooks that many Japanese clients expect as deliverables.

Keep your specs as Markdown in Git, and turn them into Excel only when you hand them over.

Masugrid takes the Excel formatting off your hands, so that every developer can focus on their real work ([our mission](https://ibuki-aizawa.github.io/masugrid-docs/en/mission.html)).

- **Try it:** the [Playground](https://ibuki-aizawa.github.io/masugrid/en/) runs entirely in your browser and never uploads your document.
- **Learn more:** [Masugrid Docs](https://ibuki-aizawa.github.io/masugrid-docs/en/)

> Masugrid is a prototype under development. Check the print preview in Excel before you submit a workbook. The configuration format may still change.

![A specification converted with the standard theme](https://raw.githubusercontent.com/ibuki-aizawa/masugrid/main/docs/standard.png)

## Usage

Requires Node.js 22.18 or later.

```sh
npm install -g masugrid --allow-scripts=puppeteer
masugrid spec.md
```

This creates `spec.xlsx` next to `spec.md`. `--allow-scripts=puppeteer` also installs the Chrome that draws Mermaid diagrams.

On Windows, you can also use the [standalone exe](https://ibuki-aizawa.github.io/masugrid-docs/en/getting-started.html#windows) without Node.js.

## Features

- Lays out text and tables on a grid of square cells, merging as many rows as each one needs
- Creates a cover page with approval stamp boxes, a revision history, and a table of contents with page numbers
- Embeds Mermaid diagrams and images, and numbers and cross-references figures and tables
- Sets up printing: fits the page width and breaks pages without splitting figures or table rows
- Lets you change the design with a [YAML theme](https://ibuki-aizawa.github.io/masugrid-docs/en/themes.html), or reuse a client's own [Excel template](https://ibuki-aizawa.github.io/masugrid-docs/en/excel-template.html)
- Imports [automated test results](https://ibuki-aizawa.github.io/masugrid-docs/en/automated-tests.html) (CTRF) and runs on [GitHub Actions](https://ibuki-aizawa.github.io/masugrid-docs/en/github-actions.html)

## Example

````markdown
---
title: Equipment Lending System
subtitle: Basic Design
version: 1.1
date: 2026-12-30
---

# Features

[表: Feature list] shows the features.

表: Feature list

| ID | Feature |
| --- | --- |
| F-01 | Search equipment |
| F-02 | Request a loan |

```mermaid
flowchart LR
  accTitle: Loan request
  Request --> Approve --> Lend
```
````

Captions and references use the Japanese words 表 (table) and 図 (figure). Labels that Masugrid adds, such as the table of contents heading, are also in Japanese by default. You can [change most of them to English](https://ibuki-aizawa.github.io/masugrid-docs/en/themes.html#english) in the theme. See [all supported syntax](https://ibuki-aizawa.github.io/masugrid-docs/en/syntax.html).

## Related projects

- [Masugrid Studio](https://ibuki-aizawa.github.io/masugrid-studio/): write specs and design themes on screen
- [Theme Gallery](https://ibuki-aizawa.github.io/masugrid-themes/): ready-made themes

Both are in Japanese.

## Development

```sh
git clone https://github.com/ibuki-aizawa/masugrid.git
cd masugrid
npm install
npm run build
node dist/cli.js examples/spec.md -o spec.xlsx
```

```sh
npm run check   # type check
npm test        # add TEST_BROWSER=1 to include tests that use a real browser
```

If `npm install` did not install Chrome, run `npx puppeteer browsers install chrome-headless-shell`.

## License

[Apache License 2.0](https://github.com/ibuki-aizawa/masugrid/blob/main/LICENSE)

Each dependency has its own license. elkjs, which Mermaid uses, is under EPL-2.0. If you bundle the libraries into a single file and distribute it, include their copyright notices and licenses.
