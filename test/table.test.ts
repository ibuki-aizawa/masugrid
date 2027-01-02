import assert from "node:assert/strict";
import { test } from "node:test";
import type { TemplateSheet } from "../src/index.ts";
import { find, run, texts } from "./helper.ts";

const chapter = async (table: string, options = {}) => (await run(`# 章\n\n${table}`, options)).sheet("1.章");
/** 文字の入ったセルが占める範囲。結合していなければ 1 × 1 */
const area = (s: TemplateSheet, text: string) => {
  const [row, col] = find(s, text).at;
  return s.merges.find((m) => m.row === row && m.col === col) ?? { row, col, rows: 1, cols: 1 };
};
const right = (a: { col: number; cols: number }) => a.col + a.cols;
const bottom = (a: { row: number; rows: number }) => a.row + a.rows;
/** 結合どうしが重なると、Excel はファイルを開けない */
function assertNoOverlap(s: TemplateSheet) {
  const used = new Set<string>();
  for (const m of s.merges) for (let y = m.row; y < bottom(m); y++) for (let x = m.col; x < right(m); x++) {
    assert.ok(!used.has(`${y},${x}`), `${y},${x} が重なっている`);
    used.add(`${y},${x}`);
  }
}

test("表の << は左のセルと、^^ は上のセルと結合し、記号は出さない", async () => {
  const s = await chapter("| 分類 | 項目 | 値 |\n| --- | --- | --- |\n| 甲 | 一 | 1 |\n| ^^ | 二 | 2 |\n| 合計 | << | 3 |");
  assert.deepEqual(texts(s).map((c) => c.text), ["1. 章", "分類", "項目", "値", "甲", "一", "1", "二", "2", "合計", "3"]);
  assert.equal(area(s, "甲").row, area(s, "一").row);
  assert.equal(bottom(area(s, "甲")), bottom(area(s, "二")));
  assert.equal(right(area(s, "合計")), right(area(s, "項目")));
  assertNoOverlap(s);
});
test("縦と横の両方に結合できる", async () => {
  for (const second of ["| ^^ | << | 2 |", "| ^^ | ^^ | 2 |"]) {
    const s = await chapter(`| a | b | c |\n| --- | --- | --- |\n| 広い | << | 1 |\n${second}`);
    assert.deepEqual([bottom(area(s, "広い")), right(area(s, "広い"))], [bottom(area(s, "2")), right(area(s, "b"))]);
    assertNoOverlap(s);
  }
});
test("見出しから ^^ でつながる行も見出しになり、次のページにも全部の段が付く", async () => {
  const rows = Array.from({ length: 80 }, (_, i) => `| ${i} | x${i} | y${i} |`).join("\n");
  const r = await run(`# 章\n\n| No. | 入力 | << |\n| --- | --- | --- |\n| ^^ | 名前 | 型 |\n${rows}`);
  const s = r.sheet("1.章");
  const breaks = [...r.xml("xl/worksheets/sheet3.xml").matchAll(/<brk id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(breaks.length >= 1);
  for (const label of ["No.", "入力", "名前", "型"]) {
    const hits = texts(s).filter((c) => c.text === label);
    assert.equal(hits.length, breaks.length + 1, label);
    assert.ok(hits.every((c) => c.style.fill), label);
  }
  assert.equal(find(s, "x0").style.fill, undefined);
  assertNoOverlap(s);
});
test("横に結合した見出しの表では、2つめの区切りの行までを見出しにする", async () => {
  const s = await chapter("| 入力 | << | 出力 | << |\n| --- | --- | --- | --- |\n| 名前1 | 型1 | 名前2 | 型2 |\n| --- | --- | :-: | --- |\n| a | b | c | d |");
  assert.deepEqual(texts(s).map((c) => c.text), ["1. 章", "入力", "出力", "名前1", "型1", "名前2", "型2", "a", "b", "c", "d"]);
  assert.ok(find(s, "型2").style.fill);
  assert.equal(find(s, "a").style.fill, undefined);
  // 結合のない表の「---」は、データのまま
  assert.equal(texts(await chapter("| a | b |\n| --- | --- |\n| --- | --- |")).filter((c) => c.text === "---").length, 2);
});
test("\\<< と `<<` と \\^^ は、結合せずに文字のまま出す", async () => {
  const s = await chapter("| 演算子 | 意味 |\n| --- | --- |\n| 左シフト | \\<< |\n| 左 | `<<` |\n| \\^^ | べき |");
  assert.deepEqual(texts(s).slice(3).map((c) => c.text), ["左シフト", "<<", "左", "<<", "^^", "べき"]);
});
test("相手のない << と ^^ は、文字のまま出して知らせる", async () => {
  const first = await run("# 章\n\n| 演算子 | 意味 |\n| --- | --- |\n| << | 左シフト |\n| >> | 右シフト |");
  assert.deepEqual(texts(first.sheet("1.章")).slice(3).map((c) => c.text), ["<<", "左シフト", ">>", "右シフト"]);
  assert.equal(first.warnings.length, 1);
  assert.match(first.warnings[0]!, /^5 行目: 「<<」の左に/);
  const head = await run("# 章\n\n| ^^ | b |\n| --- | --- |\n| 1 | 2 |");
  assert.ok(find(head.sheet("1.章"), "^^"));
  assert.match(head.warnings[0]!, /^3 行目: 「\^\^」の上に/);
});
test("長方形にならない結合は、行番号つきで止まる", async () => {
  const table = (rows: string) => chapter(`| a | b |\n| --- | --- |\n${rows}`);
  await assert.rejects(table("| 一 | << |\n| ^^ | 1 |"), /6 行目: 結合した範囲が長方形になりません/);
});
test("縦に結合したセルの長い文字は、行を高くして収める", async () => {
  const s = await chapter(`| a | b |\n| --- | --- |\n| ${"い<br>".repeat(9)}い | 1 |\n| ^^ | 2 |`);
  assert.ok(area(s, "1").rows + area(s, "2").rows >= 10);
  assert.equal(area(s, "1").rows, 1);
});
test("小さなまとまりはページの境目で分けず、大きなまとまりは次のページで文字をもう一度入れる", async () => {
  const group = (name: string, n: number) => Array.from({ length: n }, (_, i) => `| ${i ? "^^" : name} | ${name}${i} |`).join("\n");
  const breaksOf = (xml: string) => [...xml.matchAll(/<brk id="(\d+)"/g)].map((m) => Number(m[1]));
  const small = await run(`# 章\n\n| 分類 | 項目 |\n| --- | --- |\n${Array.from({ length: 30 }, (_, i) => group(`組${i}_`, 4)).join("\n")}`);
  const large = await run(`# 章\n\n| 分類 | 項目 |\n| --- | --- |\n${group("大_", 130)}`);
  for (const [r, size] of [[small, 4], [large, 130]] as const) {
    const s = r.sheet("1.章");
    const breaks = breaksOf(r.xml("xl/worksheets/sheet3.xml"));
    assert.ok(breaks.length >= 1);
    for (const m of s.merges) for (const b of breaks) assert.ok(!(m.row < b && b < bottom(m)), "結合がページをまたがない");
    const count = texts(s).filter((c) => /^(組\d+_|大_)$/.test(c.text)).length;
    assert.equal(count, size === 4 ? 30 : breaks.length + 1);
    assert.equal(texts(s).filter((c) => /_\d+$/.test(c.text)).length, size === 4 ? 120 : 130);
    assertNoOverlap(s);
  }
});
test("横に結合したセルは、列の寄せ方がそろっていればそれに従い、違えば左に寄せる", async () => {
  const s = await chapter("| a | b | c |\n| :-: | --: | --: |\n| 小計 | << | << |\n| x | 100 | << |");
  assert.deepEqual([find(s, "小計").style.h ?? "left", find(s, "100").style.h, find(s, "x").style.h], ["left", "right", "center"]);
});
test("結合した表に、題名、参照、1行おきの塗りを一緒に使える", async () => {
  const theme = { table: { stripe: "F0F0F0" } };
  const r = await run("# 章\n\n[表: 一覧]を見る。\n\n表: 一覧\n\n| 分類 | 項目 |\n| --- | --- |\n| 甲 | 一 |\n| ^^ | 二 |\n| 乙 | 三 |\n| ^^ | [表: 一覧] |", { theme });
  const s = r.sheet("1.章");
  assert.deepEqual(["甲", "一", "二", "乙", "三"].map((t) => find(s, t).style.fill), [undefined, undefined, undefined, "F0F0F0", "F0F0F0"]);
  find(s, "表 1  一覧");
  assert.deepEqual(r.warnings, []);
});
