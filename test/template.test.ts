import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
test("右下もセルに留めた画像は、写したあとも留めたままにする", async () => {
  const layout = { columns: 20, cellW: 20, cellH: 20, titleRows: 0, gridlines: false, orientation: "portrait", paper: 9, margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5 } };
  const png = unzipSync(readFileSync(new URL("./fixtures/customer.xlsx", import.meta.url)))["xl/media/image1.png"]!, at = { row: 1, col: 0, offsetX: 5, offsetY: 0, height: 30, data: png, ext: "png", alt: "" };
  const book = writeXlsx([{ name: "表紙", rowCount: 5, cells: new Map([["0,0", { value: "{{title}}", style: {} }]]), merges: [], pictures: [{ ...at, width: 395, cling: true }, { ...at, width: 50 }], links: [], breaks: [], firstPage: 1, layout }] as never, { font: { name: "a", size: 11 }, title: "", author: "" });
  const r = await run("---\ntitle: a\n---\n\n# 章\n\nx", { theme: { excelTemplate: "line.xlsx" }, files: { "line.xlsx": book } }), xml = r.xml("xl/drawings/drawing1.xml");
  assert.match(xml, /<xdr:twoCellAnchor>.*?<xdr:to><xdr:col>20<\/xdr:col><xdr:colOff>0<\/xdr:colOff><xdr:row>2<\/xdr:row><xdr:rowOff>95250<.*?<xdr:oneCellAnchor>/);
});
test("差し込みのあるセルでも、一部の文字だけの書式を保つ。差し込みの途中で書式が変わるときは、1つの書式にまとめる", async () => {
  const layout = { columns: 20, cellW: 20, cellH: 20, titleRows: 0, gridlines: false, orientation: "portrait", paper: 9, margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5 } };
  const red = { color: "FF0000", size: 20 }, font = { name: "ＭＳ ゴシック", size: 11, color: "000000" };
  const cells = new Map<string, unknown>([
    ["0,0", { value: [{ text: "第" }, { text: "{{version}}", ...red }, { text: "版" }], style: { font } }],
    ["1,0", { value: [{ text: "{{ver", ...red }, { text: "sion}} 版" }], style: { font } }],
    ["2,0", { value: [{ text: "{{client}}", ...red }, { text: "御中" }], style: { font } }],
  ]);
  const book = writeXlsx([{ name: "表紙", rowCount: 3, cells, merges: [], pictures: [], links: [], breaks: [], firstPage: 1, layout }] as never, { font, title: "", author: "" });
  const r = await run("---\ntitle: a\nversion: 1.2\n---\n\n# 章\n\nx", { theme: { excelTemplate: "runs.xlsx" }, files: { "runs.xlsx": book } });
  const at = (k: string) => { const v = r.sheet("表紙").cells.get(k)!.value; return typeof v === "string" ? v : v!.map((x) => [x.text, x.color, x.size]); };
  assert.deepEqual(at("0,0"), [["第", "000000", 11], ["1.2", "FF0000", 20], ["版", "000000", 11]]);
  assert.equal(at("1,0"), "1.2 版");
  assert.deepEqual(at("2,0"), [["御中", "000000", 11]]); // 空になった差し込みは残さない
});
