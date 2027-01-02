import assert from "node:assert/strict";
import { test } from "node:test";
import type { TemplateSheet } from "../src/index.ts";
import { find, run, texts } from "./helper.ts";

const div = (name: string, body: string) => `<div class="${name}">\n\n${body}\n\n</div>`;
const blocks = { left: { table: { head: "left" } }, both: { table: { head: "both" } } };
const HEAD = "DDEBF7";
const fill = (s: TemplateSheet, t: string) => find(s, t).style.fill;
/** 見出しの色が付いた文字 */
const heads = (s: TemplateSheet) => texts(s).filter((c) => c.style.fill === HEAD).map((c) => c.text);
const bold = (s: TemplateSheet, t: string) => { const c = s.cells.get(find(s, t).at.join()); return Boolean(c?.style.font?.bold || (Array.isArray(c?.value) && c.value.every((r) => r.bold))); };
const convert = (body: string, theme: object = { blocks }, options = {}) => run(`# 章\n\n${body}`, { theme, ...options });
const chapter = async (body: string, theme?: object) => { const r = await convert(body, theme); assert.deepEqual(r.warnings, []); return r.sheet("1.章"); };
const breaksOf = (xml: string) => [...xml.matchAll(/<brk id="(\d+)"/g)].map((m) => Number(m[1]));
const KEYS = "| 画面名 | ログイン |\n| --- | --- |\n| 作成者 | 山田 |";

test("左の列だけ、上の行と左の列の両方を、見出しにできる。囲みの外の表は変わらない", async () => {
  const s = await chapter(`${div("left", KEYS)}\n\n${div("both", "| 操作 | 管理者 |\n| --- | --- |\n| 閲覧 | ○ |")}\n\n| a | b |\n| --- | --- |\n| 1 | 2 |`);
  assert.deepEqual(heads(s), ["画面名", "作成者", "操作", "管理者", "閲覧", "a", "b"]);
  assert.deepEqual(["画面名", "ログイン", "作成者", "山田"].map((t) => bold(s, t)), [true, false, true, false]);
  // 左の見出しは列の寄せ方、上の見出しは headAlign に従う
  assert.deepEqual([find(s, "作成者").style.h, find(s, "閲覧").style.h, find(s, "管理者").style.h], ["left", "left", "center"]);
});

test("囲みは改ページも字下げもせず、囲まないときと同じ位置に置く", async () => {
  const at = (s: TemplateSheet) => texts(s).map((c) => [c.text, ...c.at]);
  const body = (t: string) => `前の文\n\n${t}\n\n後の文`;
  const wrapped = await convert(body(div("same", KEYS)), { blocks: { same: {} } }), bare = await convert(body(KEYS));
  assert.deepEqual(at(wrapped.sheet("1.章")), at(bare.sheet("1.章")));
  assert.deepEqual(wrapped.names, bare.names);
});

test("left では、空の1行目を出さない。both では、左上の空欄も見出しの色になる", async () => {
  const s = await chapter(div("left", "| | |\n| --- | --- |\n| 画面名 | ログイン |\n| 作成者 | 山田 |"));
  assert.deepEqual(texts(s).slice(1).map((c) => c.text), ["画面名", "ログイン", "作成者", "山田"]);
  const [row, col] = find(s, "画面名").at;
  assert.equal(s.cells.get(`${row - 1},${col}`)?.style.border, undefined);
  const b = await chapter(div("both", "| | 管理者 |\n| --- | --- |\n| 閲覧 | ○ |"));
  assert.equal(b.cells.get(`${find(b, "管理者").at[0]},${find(b, "閲覧").at[1]}`)?.style.fill, HEAD);
});

test("左の見出しを縦と横に結合できる。見出しと << でつながる列も見出しになり、右端まで続く結合は数えない", async () => {
  const s = await chapter(div("left", "| 申請者 | 氏名 | 佐藤 |\n| --- | --- | --- |\n| ^^ | 部署 | 営業部 |\n| 承認者 | << | 鈴木 |"));
  assert.deepEqual(heads(s), ["申請者", "氏名", "部署", "承認者"]);
  const t = await chapter(div("both", "| 項目 | 型 | 備考 |\n| --- | --- | --- |\n| 基本の情報 | << | << |\n| 氏名 | 文字列 | なし |"));
  assert.deepEqual(heads(t), ["項目", "型", "備考", "基本の情報", "氏名"]);
});

test("ページをまたぐ表は、both なら上の見出しを次のページにも付け、left なら何も繰り返さない", async () => {
  const rows = Array.from({ length: 90 }, (_, i) => `| k${i} | v${i} |`).join("\n");
  for (const name of ["left", "both"]) {
    const r = await convert(div(name, `| 上甲 | 上乙 |\n| --- | --- |\n${rows}`)), s = r.sheet("1.章");
    const breaks = breaksOf(r.xml("xl/worksheets/sheet3.xml"));
    assert.ok(breaks.length >= 1);
    assert.equal(texts(s).filter((c) => c.text === "上乙").length, name === "both" ? breaks.length + 1 : 1);
    for (let i = 0; i < 90; i++) assert.deepEqual([fill(s, `k${i}`), fill(s, `v${i}`)], [HEAD, undefined]);
  }
  // 1ページに入りきらない縦の結合は、次のページで文字と色をもう一度入れる
  const r = await convert(div("left", `| 大 | v0 |\n| --- | --- |\n${Array.from({ length: 90 }, (_, i) => `| ^^ | v${i + 1} |`).join("\n")}`));
  const hits = texts(r.sheet("1.章")).filter((c) => c.text === "大");
  assert.equal(hits.length, breaksOf(r.xml("xl/worksheets/sheet3.xml")).length + 1);
  assert.ok(hits.length > 1 && hits.every((c) => c.style.fill === HEAD));
});

test("題名と参照は、囲みの内側でも外側でも使える", async () => {
  for (const body of [div("left", `表: 画面\n\n${KEYS}`), `表: 画面\n\n${div("left", KEYS)}`]) {
    const s = await chapter(`[表: 画面]を見る\n\n${body}`);
    find(s, "表 1  画面");
    find(s, "表 1を見る");
  }
});

test("1行おきの塗りは左の見出しに重ねず、塗りのない見出しには通す", async () => {
  const body = div("left", "| 一 | 1 |\n| --- | --- |\n| 二 | 2 |");
  const s = await chapter(body, { table: { stripe: "F0F0F0" }, blocks });
  assert.deepEqual(["一", "1", "二", "2"].map((t) => fill(s, t)), [HEAD, undefined, HEAD, "F0F0F0"]);
  const t = await chapter(body, { table: { stripe: "F0F0F0", headFill: null }, blocks });
  assert.deepEqual(["一", "1", "二", "2"].map((x) => fill(t, x)), [undefined, undefined, "F0F0F0", "F0F0F0"]);
});

test("余った幅は、左の見出しに付けず、残りの列で等しく分ける。列の寄せ方は、原稿の指定に従う", async () => {
  const s = await chapter(div("left", "| とても長い見出しの文字 | 短 |\n| :-: | --: |\n| 乙 | 2 |"));
  const width = (t: string) => { const [row, col] = find(s, t).at; return s.merges.find((m) => m.row === row && m.col === col)?.cols ?? 1; };
  assert.ok(width("2") > width("乙"));
  const t = await chapter(div("both", "| 操作 | 利用者 | 管理者 |\n| --- | --- | --- |\n| 閲覧 | 甲 | 乙 |"));
  const wide = (x: string) => { const [row, col] = find(t, x).at; return t.merges.find((m) => m.row === row && m.col === col)!.cols; };
  assert.ok(Math.abs(wide("甲") - wide("乙")) <= 1 && wide("乙") > wide("閲覧") * 2);
  assert.deepEqual([find(s, "乙").style.h, find(s, "2").style.h], ["center", "right"]);
});

test("セクションの中でも使え、セクションの列の幅と空の行も効く", async () => {
  const theme = { blocks, sections: { screen: { table: { headFill: "FFF2CC" }, rows: 4, columns: [{ label: "画面名", width: 9 }] } } };
  const r = await run(`# 章\n\nx\n\n<section class="screen">\n\n# 画面\n\n${div("left", KEYS)}\n\n</section>`, { theme });
  assert.deepEqual(r.warnings, []);
  const s = r.sheet("2.画面"), [row, col] = find(s, "画面名").at;
  assert.equal(fill(s, "作成者"), "FFF2CC");
  assert.equal(s.merges.find((m) => m.row === row && m.col === col)?.cols, 9);
  assert.deepEqual([2, 3, 4].map((y) => s.cells.get(`${row + y},${col}`)?.style.fill), ["FFF2CC", "FFF2CC", undefined]);
});

test("文字、リスト、コード、引用の見た目も変えられ、囲みの外は変わらない", async () => {
  const body = (k: string) => `文${k}\n\n- 項目${k}\n\n\`\`\`\nコード${k}\n\`\`\`\n\n> 引用${k}\n\n1行目${k}`;
  const look = { note: { text: { color: "112233", size: 9 }, list: { bullets: ["◆"] }, code: { fill: "EEEEFF" }, quote: { fill: "FFEEEE" } } };
  const s = await chapter(`${body("前")}\n\n${div("note", body("中"))}\n\n${body("後")}`, { blocks: look });
  const style = (t: string) => find(s, t).style;
  for (const t of ["文中", "項目中", "引用中", "1行目中"]) assert.deepEqual([style(t).font?.color, style(t).font?.size], ["112233", 9], t);
  assert.deepEqual([style("コード中").fill, style("コード中").font?.color, style("引用中").fill], ["EEEEFF", "112233", "FFEEEE"]);
  assert.deepEqual(texts(s).filter((c) => /^[・◆]$/.test(c.text)).map((c) => c.text), ["・", "◆", "・"]);
  for (const k of ["前", "後"]) assert.deepEqual([style(`文${k}`).font?.color, style(`コード${k}`).fill, style(`引用${k}`).fill], ["000000", "F5F5F5", "F7F7F7"]);
});

test("テスト結果は、囲んだ表にも入り、件数の表も囲める", async () => {
  const report = JSON.stringify({ results: { tests: [{ name: "UT-01 a", status: "passed" }] } });
  const r = await run(`---\nctrf: r.json\n---\n\n# 章\n\n<div class="both">\n\n{{ ctrf }}\n\n| 項番 | 結果 |\n| --- | --- |\n| UT-01 | |\n\n</div>`, { theme: { blocks }, files: { "r.json": report } });
  const s = r.sheet("1.章");
  find(s, "合格率");
  assert.deepEqual([fill(s, "UT-01"), fill(s, "章")], [HEAD, HEAD]);
});

test("お客様の様式の中でも使える", async () => {
  const r = await run(`# 章\n\n${div("left", KEYS)}`, { theme: { excelTemplate: "customer.xlsx", blocks } });
  assert.deepEqual(heads(r.sheets.find((s) => texts(s).some((c) => c.text === "作成者"))!).slice(-2), ["画面名", "作成者"]);
});

test("テーマにない名前は、行を示して知らせ、普通の見た目にする。名前のない div は今までどおり", async () => {
  const cells = (r: Awaited<ReturnType<typeof run>>) => [...r.sheet("1.章").cells];
  const unknown = await convert(div("typo", KEYS)), none = await convert(`<div align="center">\n\n${KEYS}\n\n</div>`);
  assert.equal(unknown.warnings.length, 1);
  assert.match(unknown.warnings[0]!, /^3 行目: テーマの blocks に「typo」がない/);
  assert.deepEqual(none.warnings, ["3 行目: HTML は無視しました", "9 行目: HTML は無視しました"]);
  assert.deepEqual(cells(unknown), cells(none));
});

test("Masugrid を意識していない HTML は、形が崩れていても変換を止めない", async () => {
  for (const html of [
    `<div class="a">\n\n- x\n\n  </div>`, `<div class="grid cards">\n\nx\n\n</div>`, `<div class="a"><div class="b">\n\nx\n\n</div></div>`,
    `<div class="a">\nx\n</div>`, `<div class="a">\n\nx`, `x\n\n</div>`, `文の途中の <div class="left">印</div>`,
  ]) assert.ok((await convert(html)).names.includes("1.章"), html);
  for (const body of [`<!-- <div class="left"> -->\n\nx`, "```html\n<div class=\"left\">\n```"]) await chapter(body);
});

test("囲みのほかの div が中や外にあっても、閉じる相手を取り違えない", async () => {
  const r = await convert(`<div align="center">\n\n<div class="left">\n\n<div>\n\n${KEYS}\n\n</div>\n\n文\n\n</div>\n\n</div>\n\n| a | b |\n| --- | --- |\n| 1 | 2 |`);
  assert.deepEqual(heads(r.sheet("1.章")), ["画面名", "作成者", "a", "b"]);
});

test("書き間違いは、直す行を示して止まる", async () => {
  const fails = (body: string, re: RegExp) => assert.rejects(convert(body), re);
  await fails(`<div class="left">\n${KEYS}\n</div>`, /^Error: 3 行目: .*空の行を入れてください/);
  await fails(`<div class="left">\n\n${KEYS}`, /3 行目: <div class="left"> が閉じられていません/);
  await fails(`<div class="left">\n\n- x\n\n  </div>`, /7 行目の <\/div> は、字下げをせずに/);
  await fails(`<div class="left">\n\n${div("both", KEYS)}\n\n</div>`, /5 行目: <div class="left"> の中に、<div class="both"> は書けません。3 行目/);
  await fails(div("left wide", KEYS), /3 行目: .*名前は1つです: left、wide/);
  await assert.rejects(convert("x", { blocks: { a: { table: { head: "right" } } } }), /blocks\.a\.table\.head/);
  await assert.rejects(convert("x", { blocks: { a: { text: { size: 12 } } } }), /blocks\.a\.text\.size: 文字が方眼1マスの高さに入りません/);
});
