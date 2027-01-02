import assert from "node:assert/strict";
import { test } from "node:test";
import { find, PNG, run, texts } from "./helper.ts";

const META = `---
title: 架空システム
version: 1.10
date: 2026-12-30
document_id: 0012
revisions:
  - { version: 1.10, date: 2026-12-30, author: 山田, description: 初版 }
---
`;

test("front matter から表紙と改訂履歴を作り、版の 1.10 や番号の 0012 を数に変えない", async () => {
  const r = await run(`${META}# はじめに\n\n本文`);
  assert.deepEqual(r.names, ["表紙", "改訂履歴", "目次", "1.はじめに"]);
  find(r.sheet("表紙"), "第 1.10 版");
  find(r.sheet("表紙"), "文書番号: 0012");
  find(r.sheet("改訂履歴"), "1.10");
});
test("front matter がなくても変換できる", async () => {
  const r = await run("ただの文");
  assert.deepEqual(r.names, ["表紙", "本文"]);
});
test("「# 文書名」の下に「## 章」が続く原稿では、# を文書名にする", async () => {
  const r = await run("# 設計書\n\n## 概要\n\nあ\n\n## 詳細\n\n### 小項目\n\nい");
  assert.deepEqual(r.names, ["表紙", "目次", "1.概要", "2.詳細"]);
  find(r.sheet("表紙"), "設計書");
  find(r.sheet("2.詳細"), "2.1 小項目");
});
test("原稿に番号が書いてあれば、番号を重ねて付けない", async () => {
  const r = await run("# 1. 概要\n\nあ\n\n# 2. 詳細\n\nい");
  assert.deepEqual(r.names.slice(2), ["1. 概要", "2. 詳細"]);
});
test("シート名は、使えない文字を除き、31字までにし、大文字と小文字だけの違いも重ねない", async () => {
  const r = await run(`# A/B:C\n\nx\n\n# API\n\nx\n\n# api\n\nx\n\n# ${"長".repeat(40)}\n\nx`, { theme: { numbering: false } });
  assert.deepEqual(r.names.slice(2), ["A B C", "API", "api(2)", "長".repeat(31)]);
});
test("ページをまたぐ表は、次のページにも見出し行が付き、行は失われない", async () => {
  const rows = Array.from({ length: 150 }, (_, i) => `| R${i} | 説明 ${i} |`).join("\n");
  const r = await run(`# 表\n\n| ID | 説明 |\n| --- | --- |\n${rows}`);
  const all = texts(r.sheet("1.表"));
  const breaks = [...r.xml("xl/worksheets/sheet3.xml").matchAll(/<brk id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(breaks.length >= 2);
  assert.equal(all.filter((c) => c.text === "ID").length, breaks.length + 1);
  for (const b of breaks) assert.ok(all.some((c) => c.text === "ID" && c.at[0] === b), "改ページの直後が見出し行");
  for (let i = 0; i < 150; i++) assert.ok(all.some((c) => c.text === `R${i}`));
});
test("目次のページ番号は、前のページ数と改ページから数えた番号と同じ", async () => {
  const r = await run(`# 一\n\n${"段落\n\n".repeat(60)}# 二\n\n## 二の一\n\nx`);
  const toc = texts(r.sheet("目次"));
  const page = (label: string) => toc.find((c, i) => toc[i - 1]?.text === label)!.text;
  const breaks = (n: number) => (r.xml(`xl/worksheets/sheet${n}.xml`).match(/<brk /g) ?? []).length;
  assert.equal(page("1. 一"), "3");
  assert.equal(page("2. 二"), String(4 + breaks(3)));
  assert.match(r.xml("xl/worksheets/sheet4.xml"), new RegExp(`firstPageNumber="${4 + breaks(3)}"`));
});
test("見出しだけをページの最後に残さない", async () => {
  for (let n = 15; n < 30; n++) {
    const r = await run(`# 章\n\n${"段落\n\n".repeat(n)}## 節\n\n続き\n\n# 次\n\nx`);
    const s = r.sheet("1.章");
    const [a, b] = [find(s, "1.1 節").at[0], find(s, "続き").at[0]];
    for (const m of r.xml("xl/worksheets/sheet3.xml").matchAll(/<brk id="(\d+)"/g)) assert.ok(!(a < Number(m[1]) && Number(m[1]) <= b), `n=${n}`);
  }
});
test("図は大きさを保って置かれ、前後の文字と重ならない", async () => {
  const r = await run("# 図\n\n前\n\n```mermaid\nflowchart LR\n```\n\n後");
  const s = r.sheet("1.図");
  const p = s.pictures[0]!;
  assert.deepEqual([Math.round(p.width), Math.round(p.height), p.alt], [300, 200, "流れの図"]);
  const caption = find(s, "図 1  流れ").at[0];
  assert.ok(find(s, "前").at[0] < p.row && p.row + p.height / 20 <= caption && caption < find(s, "後").at[0]);
});
test("画像ファイルを貼る。読めないときは行番号つきで止まる", async () => {
  const r = await run("# 図\n\n![画面](a b.png)".replace("a b", "a%20b"), { files: { "a b.png": PNG } });
  assert.equal(r.sheet("1.図").pictures.length, 1);
  await assert.rejects(run("# 図\n\n![画面](none.png)"), /3 行目の画像を読めません/);
});
test("外部の画像は取りに行かず、注意を出す", async () => {
  const r = await run("# 図\n\n![画面](https://example.com/a.png)");
  assert.equal(r.sheet("1.図").pictures.length, 0);
  assert.match(r.warnings[0]!, /外部の画像/);
});
test("文書の中のリンクは、見出しのセルに飛ぶ", async () => {
  const r = await run("# 一\n\n[詳しくはこちら](#二の章)\n\n# 二の章\n\nx");
  assert.match(r.xml("xl/worksheets/sheet3.xml"), /location="'2\.二の章'!B3"/);
  assert.match((await run("# 一\n\n[x](#nai)")).warnings[0]!, /見出しがありません: #nai/);
});
test("XML の記号と、数式に見える文字を、そのままの文字として書く", async () => {
  const r = await run("# 記号\n\na < b && c > \"d\" \u0007終\n\n=1+1\n\n| x |\n| --- |\n| 1-2 |");
  const s = r.sheet("1.記号");
  find(s, 'a < b && c > "d" 終'); find(s, "=1+1"); find(s, "1-2");
  assert.doesNotMatch(r.xml("xl/worksheets/sheet3.xml"), /<f>/);
});
test("結合したセルどうしは重ならない", async () => {
  const r = await run(`${META}# 章\n\n- a\n  1. b\n\n     c\n- [ ] d\n\n> [!NOTE]\n> 注\n>\n> | a | b |\n> | - | - |\n> | 1 | 2 |\n\n\`\`\`\ncode\n\`\`\`\n\n${"長い文章。".repeat(400)}`);
  for (const s of r.sheets) {
    const used = new Set<string>();
    for (const m of s.merges) for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
      const k = `${m.row + y},${m.col + x}`;
      assert.ok(!used.has(k), `${s.name} ${k}`);
      used.add(k);
    }
  }
});
/** シートごとの、改ページの位置、行数、印刷の設定 */
function printing(r: Awaited<ReturnType<typeof run>>) {
  return r.sheets.map((s, i) => {
    const xml = r.xml(`xl/worksheets/sheet${i + 1}.xml`);
    return { name: s.name, xml, rows: s.rowPx.length, breaks: [...xml.matchAll(/<brk id="(\d+)"/g)].map((m) => Number(m[1])) };
  });
}
test("印刷は横1ページに合わせる。縦のページ数は、改ページのあるシートでは指定しない", async () => {
  // 縦にページ数を指定すると、Excel は手動の改ページを無視する。倍率を直接指定すると、最後の列が次のページに送られることがある
  const sheets = printing(await run(`${META}# 長い章\n\n${"段落\n\n".repeat(80)}# 短い章\n\nx`));
  for (const s of sheets) {
    assert.match(s.xml, /<pageSetUpPr fitToPage="1"\/>/, s.name);
    assert.match(s.xml, new RegExp(`fitToWidth="1" fitToHeight="${s.breaks.length ? 0 : 1}"`), s.name);
    assert.doesNotMatch(s.xml, / scale="/, s.name);
  }
  assert.ok(sheets.some((s) => s.breaks.length) && sheets.some((s) => !s.breaks.length));
});
test("どのページも、列が広がらないときの A4 の高さに収まる", async () => {
  const long = "とても長い図の説明。".repeat(12);
  const r = await run(`${META}# 章\n\n${"段落\n\n".repeat(70)}${`![${long}](a.png)\n\n段落\n\n`.repeat(12)}`, { files: { "a.png": PNG } });
  for (const s of printing(r)) {
    const px = r.sheet(s.name).rowPx;
    // 余白は標準のテーマの値。幅いっぱいに縮めたときの倍率で、紙に入る高さを出す
    const [, left, right, top, bottom] = s.xml.match(/<pageMargins left="([\d.]+)" right="([\d.]+)" top="([\d.]+)" bottom="([\d.]+)"/)!.map(Number) as [number, number, number, number, number];
    const width = r.sheet(s.name).colPx.reduce((a, b) => a + b, 0);
    const limit = (11.69 - top - bottom) * 96 / Math.min(1, (8.27 - left - right) * 96 / width);
    const edges = [0, ...s.breaks, px.length];
    edges.slice(1).forEach((end, i) => {
      const height = px.slice(edges[i], end).reduce((a, b) => a + b, 0);
      assert.ok(height > 0 && height <= limit, `${s.name} ${i + 1} ページ目: ${height} / ${limit}`);
    });
  }
});
test("章の最初と最後の改ページで、白紙のページを作らない", async () => {
  const r = await run("<!-- pagebreak -->\n\n# 一\n\nあ\n\n<!-- pagebreak -->\n\nい\n\n<!-- pagebreak -->\n\n# 二\n\nう\n\n<!-- pagebreak -->\n\n<!-- pagebreak -->");
  assert.deepEqual(r.names, ["表紙", "目次", "1.一", "2.二"]);
  const [, , one, two] = printing(r);
  assert.equal(one!.breaks.length, 1);
  assert.ok(one!.breaks[0]! < one!.rows);
  assert.deepEqual(two!.breaks, []);
});
test("列が多すぎる表は、直し方を添えて止まる", async () => {
  const row = (v: string) => `|${` ${v} |`.repeat(45)}`;
  await assert.rejects(run(`# 表\n\n${row("a")}\n${row("-")}\n${row("b")}`), /landscape/);
});
test("壊れた front matter は、理由を出して止まる", async () => {
  await assert.rejects(run("---\ntitle: [\n---\n\n章"), /front matter を読めません/);
});
test("改訂履歴は、改訂内容が短くても、余った幅を改訂内容の列に渡す", async () => {
  const r = await run(`${META}# 章\n\n本文`);
  const s = r.sheet("改訂履歴");
  const width = (text: string) => { const [row, col] = find(s, text).at; return s.merges.find((m) => m.row === row && m.col === col)?.cols ?? 1; };
  assert.ok(width("初版") > width("2026-12-30"));
});
