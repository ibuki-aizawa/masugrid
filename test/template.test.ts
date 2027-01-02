import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { writeXlsx } from "../src/xlsx.ts";
import { find, run, texts } from "./helper.ts";

const theme = { excelTemplate: "customer.xlsx" };
const MD = "---\ntitle: 架空 & システム\nversion: 1.10\nvariables:\n  project_code: PJ-7\n---\n\n# はじめに\n\n";

test("雛形の表紙を、列幅、行の高さ、結合、書式、画像ごと写し、差し込みを埋める", async () => {
  const r = await run(`${MD}本文`, { theme });
  const s = r.sheet("表紙");
  assert.deepEqual(find(s, "架空 & システム").style.font?.size, 26);
  find(s, "第 1.10 版"); find(s, "PJ-7");
  assert.equal(find(s, "文書番号").style.fill, "D9EAD3");
  assert.equal(s.pictures.length, 1);
  assert.deepEqual([s.pictures[0]!.width, s.pictures[0]!.height], [180, 60]);
  assert.ok(new Set(s.colPx).size > 1);
  assert.equal(s.rowPx[0], 32);
  assert.ok(s.merges.some((m) => m.row === 7 && m.col === 1 && m.rows === 3 && m.cols === 4));
});
test("ページ枠を印刷のたびに繰り返し、本文は {{body}} の位置から始める", async () => {
  const r = await run(`${MD}${"段落\n\n".repeat(80)}`, { theme });
  assert.match(r.xml("xl/workbook.xml"), /Print_Titles" localSheetId="2">'1\.はじめに'!\$1:\$4</);
  const s = r.sheet("1.はじめに");
  find(s, "1.はじめに"); // 枠の「章」の欄
  assert.ok(find(s, "1. はじめに").at[0] >= 4);
  assert.ok(!texts(s).some((c) => c.text.includes("{{")));
  const last = s.rowPx.length - 1;
  assert.equal(s.cells.get(`${last},0`)?.style.border?.bottom?.line, "medium");
  assert.equal(s.cells.get(`${last},39`)?.style.border?.right?.line, "medium");
  assert.match(s.footer!, /&P \/ &N/);
});
test("ページ枠のあるシートも横1ページに合わせ、最後の改ページで枠だけのページを作らない", async () => {
  const setup = async (md: string) => {
    const r = await run(MD + md, { theme });
    const xml = r.xml("xl/worksheets/sheet3.xml");
    return { rows: r.sheet("1.はじめに").rowPx.length, breaks: (xml.match(/<brk /g) ?? []).length, fit: xml.match(/fitToWidth="\d" fitToHeight="\d"/)![0] };
  };
  const plain = await setup("本文");
  assert.deepEqual(plain, { rows: plain.rows, breaks: 0, fit: 'fitToWidth="1" fitToHeight="1"' });
  assert.deepEqual(await setup("本文\n\n<!-- pagebreak -->"), plain);
  assert.equal((await setup("段落\n\n".repeat(80))).fit, 'fitToWidth="1" fitToHeight="0"');
});
test("front matter にない差し込みは空にして、一度だけ注意を出す", async () => {
  const r = await run("# 章\n\nx", { theme });
  assert.deepEqual(r.warnings, ["{{project_code}} に入れる文字が front matter の variables にありません。空にしました"]);
});
test("使えない雛形は、理由を出して止まる", async () => {
  await assert.rejects(run("x", { theme: { excelTemplate: "nai.xlsx" } }), /雛形を読めません/);
  await assert.rejects(run("x", { theme: { excelTemplate: "bad.xlsx" }, files: { "bad.xlsx": "zip ではない" } }), /パスワードのない/);
});
test("雛形の書式の値に記号が入っていても、出力の XML に割り込まない", () => {
  const evil = '"/><x a="', edge = { line: evil, color: evil } as never;
  const cells = new Map([["0,0", { value: "a", style: { font: { name: "a", size: 11, color: evil }, fill: evil, border: { left: edge }, h: evil as never, v: evil as never } }]]);
  const layout = { columns: 1, cellW: 20, cellH: 20, colPx: [20], rowPx: [20], titleRows: 0, gridlines: false, orientation: "portrait", paper: 9, margins: { left: 1, right: 1, top: 1, bottom: 1 } };
  const book = writeXlsx([{ name: "a", rowCount: 1, cells, merges: [], pictures: [], links: [], breaks: [], firstPage: 1, layout }] as never, { font: { name: "a", size: 11 }, title: "", author: "" });
  assert.ok(!strFromU8(unzipSync(book)["xl/styles.xml"]!).includes("<x a="));
});
