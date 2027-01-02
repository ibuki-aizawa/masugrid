import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinThemes, resolveTheme } from "../src/index.ts";
import { find, run, texts } from "./helper.ts";

const from = (files: Record<string, string>) => async (p: string) => {
  if (!(p in files)) throw new Error(`ENOENT ${p}`);
  return new TextEncoder().encode(files[p]);
};

test("組み込みのテーマは、どれもそのまま使える", async () => {
  for (const name of Object.keys(builtinThemes)) assert.equal((await resolveTheme(name, from({}))).name, name);
});
test("書いた所だけが変わり、残りは extends の元から引き継ぐ", async () => {
  const t = await resolveTheme("a/x.yaml", from({
    "a/x.yaml": "extends: ../b/y.yaml\nheadings:\n  h1: { size: 20 }\n",
    "a/../b/y.yaml": "extends: mono\nexcelTemplate: t.xlsx\ntable:\n  headFill: 00FF00\n",
  }));
  assert.equal(t.headings.h1.size, 20);
  assert.equal(t.headings.h1.fill, "D9D9D9");
  assert.equal(t.table.headFill, "00FF00");
  assert.equal(t.excelTemplate, "a/../b/t.xlsx");
});
test("引用符のない色を、数や指数に化けさせない", async () => {
  const t = await resolveTheme("x.yaml", from({ "x.yaml": "text: { color: 000000 }\ntable: { headFill: 1E4079, lineColor: 404040 }\ncode: { fill: null }\n" }));
  assert.deepEqual([t.text.color, t.table.headFill, t.table.lineColor, t.code.fill], ["000000", "1E4079", "404040", null]);
});
test("JSON で書いたテーマも読める", async () => {
  assert.equal((await resolveTheme("x.json", from({ "x.json": '{"page":{"columns":50}}' }))).page.columns, 50);
});
test("誤りは、場所を示して止まる", async () => {
  await assert.rejects(resolveTheme({ headings: { h1: { sise: 3 } } }, from({})), /headings\.h1/);
  await assert.rejects(resolveTheme({ text: { color: "blue" } }, from({})), /text\.color/);
  await assert.rejects(resolveTheme({ text: { size: 14 } }, from({})), /方眼1マスの高さ/);
  await assert.rejects(resolveTheme("nai", from({})), /standard、mono/);
  await assert.rejects(resolveTheme("a.yaml", from({ "a.yaml": "extends: a.yaml" })), /循環/);
});
test("テーマは原稿に直接書け、呼び出し側の指定が優先する", async () => {
  const md = "---\ntheme:\n  extends: mono\n  sheets: { cover: false, toc: false }\n  page: { orientation: landscape }\n---\n\n# 章\n\nx";
  const r = await run(md);
  assert.deepEqual(r.names, ["1.章"]);
  assert.equal(r.sheets[0]!.orientation, "landscape");
  assert.equal(r.sheets[0]!.colPx.length, 60);
  assert.equal((await run(md, { theme: "standard" })).names.length, 3);
});
test("見出しと表の見た目は、テーマの値になる", async () => {
  const r = await run("# 章\n\n| 列 |\n| --- |\n| 値 |", { theme: { headings: { h1: { size: 18, color: "FF0000", fill: "00FF00" } }, table: { headFill: "123456", line: "double" } } });
  const s = r.sheet("1.章");
  const h = find(s, "1. 章").style;
  assert.deepEqual([h.font?.size, h.font?.color, h.fill], [18, "FF0000", "00FF00"]);
  const c = find(s, "列").style;
  assert.deepEqual([c.fill, c.border?.top?.line], ["123456", "double"]);
});
test("表紙の組み方を変えても、書いた情報はすべて載り、重ならず、1ページに収まる", async () => {
  const front = 'title: "とても長い題の、次世代統合顧客情報管理および請求処理システム刷新プロジェクト"\nsubtitle: "基本設計書"\nclient: "架空商事株式会社 御中"\nauthor: "サンプル開発株式会社"\nversion: "1.0"\ndate: "2027-01-15"\ndocument_id: "SMP-1"\napproval: ["承認", "審査", "作成"]';
  for (const layout of ["center", "band", "side", "plain", "formal"]) for (const orientation of ["portrait", "landscape"]) {
    const s = (await run(`---\n${front}\n---\n\n# 章\n\nx`, { theme: { cover: { layout }, page: { orientation } } })).sheet("表紙");
    const all = texts(s).map((c) => c.text).join("\n");
    for (const v of ["請求処理", "基本設計書", "架空商事株式会社 御中", "サンプル開発株式会社", "第 1.0 版", "2027-01-15", "SMP-1", "承認", "審査", "作成"]) assert.ok(all.includes(v), `${layout} ${orientation}: ${v}`);
    const used = new Set<string>();
    for (const m of s.merges) for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) {
      const at = `${m.row + y},${m.col + x}`;
      assert.ok(!used.has(at), `${layout} ${orientation}: ${at} が重なっている`);
      used.add(at);
    }
  }
});
test("テーマの押印欄は、原稿に approval がないときだけ使う", async () => {
  const theme = { cover: { layout: "formal", approval: ["承認", "担当"] } };
  const names = async (front: string) => texts((await run(`---\ntitle: 題\n${front}---\n\n# 章\n\nx`, { theme })).sheet("表紙")).map((c) => c.text);
  const own = await names("");
  assert.ok(own.includes("承認") && own.includes("担当"));
  const written = await names("approval: [部長]\n");
  assert.ok(written.includes("部長") && !written.includes("担当"));
  assert.ok(!(await names("approval: []\n")).includes("承認"));
});
test("表の縦線、1行おきの塗り、見出しの高さと寄せ方、字下げを変えられる", async () => {
  const theme = { table: { sides: false, stripe: "F0F0F0", headRows: 2, headAlign: "column", indent: 1 }, headings: { h1: { barColor: "FF0000", indent: 1 } } };
  const s = (await run("# 章\n\n| 列 | 数 |\n| --- | ---: |\n| 一 | 1 |\n| 二 | 2 |", { theme })).sheet("1.章");
  const h = find(s, "1. 章").style, head = find(s, "列"), first = find(s, "一"), second = find(s, "二");
  assert.deepEqual([h.border?.left?.line, h.border?.left?.color, h.indent], ["thick", "FF0000", 1]);
  assert.deepEqual([head.style.h ?? "left", find(s, "数").style.h, first.at[0] - head.at[0]], ["left", "right", 2]);
  assert.deepEqual([first.style.fill, second.style.fill, second.style.indent], [undefined, "F0F0F0", 1]);
  assert.ok(second.style.border?.top && !second.style.border.left);
});
test("改訂履歴と目次の題は、章の見出しと別に決められる", async () => {
  const s = (await run("# 章\n\nx", { theme: { headings: { h1: { color: "FFFFFF", fill: "14376B" } }, titles: { size: 16, color: "14376B", align: "left", line: "medium" } } })).sheet("目次");
  const t = find(s, "目次").style;
  assert.deepEqual([t.font?.size, t.font?.color, t.h ?? "left"], [16, "14376B", "left"]);
});

const revised = (theme: unknown, rows: string[]) => run(`---\ntitle: 甲\nrevisions:\n${rows.map((r) => `  - ${r}`).join("\n")}\n---\n\n# 章\n\nx`, { theme });
const COLUMNS = [
  { label: "No.", field: "no", width: 2, align: "center" }, { label: "版数", field: "version", width: 3 }, { label: "区分", field: "kind" },
  { label: "変更\n箇所", field: "place" }, { label: "変更内容", field: "description" }, { label: "担当者", field: "author", width: 4, align: "right" },
];
test("改訂履歴の列は、数、順、見出し、幅、寄せ方をテーマで決められる", async () => {
  const r = await revised({ revisions: { columns: COLUMNS } }, [
    "{ version: 1.10, kind: 新規, place: 全体, description: 初版, author: 山田 }",
    "{ no: 5, version: 1.20, kind: 変更, place: 2.1, description: 用語を直した, author: 佐藤 }",
  ]);
  const s = r.sheet("改訂履歴");
  assert.deepEqual(texts(s).slice(1).map((c) => c.text), [
    "No.", "版数", "区分", "変更\n箇所", "変更内容", "担当者", "1", "1.10", "新規", "全体", "初版", "山田", "5", "1.20", "変更", "2.1", "用語を直した", "佐藤",
  ]);
  const area = (text: string) => { const [row, col] = find(s, text).at; return s.merges.find((m) => m.row === row && m.col === col)!; };
  assert.deepEqual([area("No."), area("版数"), area("担当者")].map((m) => m.cols), [2, 3, 4]);
  assert.equal(area("担当者").col + 4 - area("No.").col, 38, "表は本文の幅いっぱいになる");
  assert.equal(area("変更\n箇所").rows, 2, "見出しの改行の分だけ、行を使う");
  assert.ok(area("変更内容").cols > area("区分").cols);
  assert.deepEqual([find(s, "1").style.h, find(s, "山田").style.h], ["center", "right"]);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0]!, /revisions は非推奨/);
});
test("改訂履歴に空の行を足す。用紙の下端は越えない", async () => {
  const look = async (rows: number) => {
    const s = (await revised({ sheets: { toc: false }, revisions: { rows } }, ["{ version: 1, date: 2, author: 3, description: 4 }"])).sheet("改訂履歴");
    const head = find(s, "版").at;
    let n = 0;
    while (s.cells.get(`${head[0] + 1 + n},${head[1]}`)?.style.border?.left) n++;
    return n;
  };
  assert.deepEqual([await look(0), await look(1), await look(8)], [1, 1, 8]);
  const most = await look(200);
  assert.ok(most > 30 && most < 60, String(most));
});
test("原稿にない項目の列は注意を出し、幅に入らない列は理由を出して止まる", async () => {
  const one = ["{ version: 1.0, description: 初版 }"];
  const r = await revised({ revisions: { columns: COLUMNS } }, one);
  const lacks = r.warnings.filter((w) => !/非推奨/.test(w));
  assert.equal(lacks.length, 3);
  assert.match(lacks[0]!, /「区分」.*kind/);
  await assert.rejects(revised({ revisions: { columns: [{ label: "a", field: "a", width: 38 }, { label: "b", field: "b" }] } }, one), /38 マスの幅に入りません/);
  await assert.rejects(revised({ revisions: { columns: [{ label: "a" }] } }, one), /revisions\.columns\.0\.field/);
});

const ALERTS = [["NOTE", "補足"], ["TIP", "ヒント"], ["IMPORTANT", "重要"], ["WARNING", "警告"], ["CAUTION", "注意"]] as const;
const alerts = async (theme: unknown) => {
  const s = (await run(`# 章\n\n${ALERTS.map(([k]) => `> [!${k}]\n> ${k} の文`).join("\n\n")}\n\n> 引用の文`, { theme })).sheet("1.章");
  const look = (label: string, body: string) => {
    const head = find(s, label), text = find(s, body);
    const bar = (row: number) => s.cells.get(`${row},${head.at[1] - 1}`)?.style.border?.left;
    assert.deepEqual([text.style.fill, bar(text.at[0])], [head.style.fill, bar(head.at[0])], "見出しと本文で、塗りと線がそろう");
    const own = s.cells.get(head.at.join(","))!.value;
    return { color: (Array.isArray(own) ? own[0]!.color : undefined) ?? head.style.font?.color, fill: head.style.fill, bar: bar(head.at[0]) };
  };
  return { kinds: ALERTS.map(([k, label]) => look(label, `${k} の文`)), quote: look("引用の文", "引用の文") };
};
test("アラートの見出し、塗り、線の色は、種類ごとに違う", async () => {
  const { kinds, quote } = await alerts("standard");
  for (const pick of [(x: typeof quote) => x.color, (x: typeof quote) => x.fill, (x: typeof quote) => x.bar?.color]) assert.equal(new Set([...kinds, quote].map(pick)).size, 6);
  assert.deepEqual([quote.fill, quote.bar], ["F7F7F7", { line: "thick", color: "A6A6A6" }]);
});
test("白黒のテーマでは、アラートに色を付けず、引用と同じ見た目にする", async () => {
  const { kinds, quote } = await alerts({ extends: "mono", quote: { fill: "EEEEEE" } });
  assert.deepEqual([quote.fill, quote.bar], ["EEEEEE", { line: "double", color: "000000" }]);
  for (const k of kinds) assert.deepEqual(k, quote);
});
test("アラートの色は、テーマの YAML で種類ごとに変えられる", async () => {
  const yaml = "quote: { bar: medium }\nalerts:\n  note: { color: 000000, barColor: 123456 }\n  tip: { fill: null }\n";
  const t = await resolveTheme("x.yaml", from({ "x.yaml": yaml }));
  const { kinds: [note, tip, important], quote } = await alerts(t);
  assert.deepEqual(note, { color: "000000", fill: "EEF4FB", bar: { line: "medium", color: "123456" } });
  assert.deepEqual([tip!.fill, tip!.bar!.color], [quote.fill, "4C9A50"]);
  assert.equal(important!.bar!.line, "medium");
  await assert.rejects(resolveTheme({ alerts: { info: { color: "000000" } } }, from({})), /alerts/);
});
