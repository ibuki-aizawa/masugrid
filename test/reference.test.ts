import assert from "node:assert/strict";
import { test } from "node:test";
import { ref } from "../src/xlsx.ts";
import { find, PNG, run, texts } from "./helper.ts";

const FLOW = "```mermaid\nflowchart LR\n```";
const TABLE = "| 列 |\n| --- |\n| 値 |";
const files = { "a.png": PNG };
const cell = ref;
/** シートのリンク。範囲の左上のマスと、行き先 */
const links = (r: Awaited<ReturnType<typeof run>>, name: string) =>
  [...r.xml(`xl/worksheets/sheet${r.names.indexOf(name) + 1}.xml`).matchAll(/<hyperlink ref="([A-Z]+\d+)[^"]*" location="([^"]*)"/g)].map((m) => [m[1], m[2]]);

test("表のすぐ前の「表: 題名」は、番号の付いた題名になる。空行や全角のコロンはどちらでもよい", async () => {
  const r = await run(`# 章\n\n表: 機能一覧\n\n${TABLE}\n\n${TABLE}\n\n表：**\`users\`** の列\n${TABLE}`);
  const s = r.sheet("1.章");
  assert.deepEqual(texts(s).map((c) => c.text), ["1. 章", "表 1  機能一覧", "列", "値", "列", "値", "表 2  users の列", "列", "値"]);
  assert.equal(find(s, "表 1  機能一覧").at[0] + 1, texts(s)[2]!.at[0]);
  assert.deepEqual(r.warnings, []);
});
test("表の前にない「表: 」や、手で番号を書いた題名は、今までどおりの段落のまま", async () => {
  const md = `# 章\n\n表: ここは文\n\n次の文\n\n表 1: 一覧\n\n${TABLE}\n\n表:\n\n${TABLE}`;
  assert.deepEqual(texts((await run(md)).sheet("1.章")).map((c) => c.text), ["1. 章", "表: ここは文", "次の文", "表 1: 一覧", "列", "値", "表:", "列", "値"]);
});
test("参照は、前にも後ろにも、別のシートにも書け、番号とリンクになる", async () => {
  const r = await run(`# 一\n\n流れは[図: 流れ]を参照。\n\n${FLOW}\n\n- [表：機能 一覧]\n\n# 二\n\n表: 機能一覧\n\n${TABLE}\n\n![画面](a.png)\n\n| 名前 | 見本 |\n| --- | --- |\n| 申請 | [図: 画面] |\n\n[図: 流れ]に戻る`, { files });
  const [one, two] = [r.sheet("1.一"), r.sheet("2.二")];
  const at = (s: typeof one, text: string) => cell(...find(s, text).at);
  const flow = `'1.一'!B${one.pictures[0]!.row + 1}`;
  assert.deepEqual(links(r, "1.一"), [[at(one, "流れは図 1を参照。"), flow], [at(one, "表 1"), `'2.二'!B${find(two, "表 1  機能一覧").at[0] + 1}`]]);
  assert.deepEqual(links(r, "2.二"), [[at(two, "図 2"), `'2.二'!B${two.pictures[0]!.row + 1}`], [at(two, "図 1に戻る"), flow]]);
  assert.deepEqual(r.warnings, []);
  const runs = find(one, "流れは図 1を参照。");
  const value = one.cells.get(runs.at.join(","))!.value as { text: string; underline?: boolean }[];
  assert.deepEqual(value.map((x) => [x.text, !!x.underline]), [["流れは", false], ["図 1", true], ["を参照。", false]]);
});
test("1つのセルに行き先が2つ以上あれば、番号だけを入れ、リンクは付けない", async () => {
  const r = await run(`# 章\n\n[図: 流れ]と[表: 一覧]\n\n[図: 流れ]と[図: 流れ]\n\n[図: 流れ]と[外](https://example.com)\n\n${FLOW}\n\n表: 一覧\n\n${TABLE}`);
  const s = r.sheet("1.章");
  assert.deepEqual(links(r, "1.章").map(([at]) => at), [cell(...find(s, "図 1と図 1").at)]);
  assert.equal(s.cells.get(find(s, "図 1と表 1").at.join(","))!.value, "図 1と表 1"); // リンクに見える書式も付けない
  find(s, "図 1と外（https://example.com）");
});
test("見出しへのリンクの中の参照は、番号になり、リンクは見出しに飛ぶ", async () => {
  const r = await run(`# 一\n\n[[図: 流れ]の説明](#二)\n\n${FLOW}\n\n# 二\n\nx`);
  assert.deepEqual(links(r, "1.一"), [[cell(...find(r.sheet("1.一"), "図 1の説明").at), "'2.二'!B3"]]);
});
test("行き先のない参照は、書いたまま残し、行番号つきで一度だけ注意を出す", async () => {
  const r = await run(`# 章\n\n- [図: ない]\n- [表: 流れ]\n\n${FLOW}\n\n\`[図: 流れ]\` [図: *流*れ]`);
  const s = r.sheet("1.章");
  find(s, "[図: ない]"); find(s, "[表: 流れ]"); find(s, "[図: 流れ] [図: 流れ]");
  assert.equal(r.warnings.length, 3);
  assert.match(r.warnings[0]!, /^3 行目: 参照先の図がありません: \[図: ない\]/);
  assert.match(r.warnings[1]!, /^4 行目: 参照先の表がありません: \[表: 流れ\].*「表: 題名」/);
  assert.match(r.warnings[2]!, /^10 行目: .*書式を使えません/);
});
test("同じ題名が2つあれば、最初のほうを指し、注意を出す", async () => {
  const r = await run(`# 章\n\n[図: 流れ]\n\n${FLOW}\n\n${FLOW}`);
  find(r.sheet("1.章"), "図 1");
  assert.match(r.warnings.join("\n"), /^3 行目: 「流れ」という題名の図が2つ以上/);
});
test("引用や箇条書きの中の表と図も、書いた順に番号が付く", async () => {
  const r = await run(`# 章\n\n1. あ\n\n   表: 一つ目\n\n   ${TABLE.replaceAll("\n", "\n   ")}\n\n> [!NOTE]\n> [表: 三つ目]\n>\n> 表: 二つ目\n>\n> ${TABLE.replaceAll("\n", "\n> ")}\n\n- 表: 三つ目\n\n  ${TABLE.replaceAll("\n", "\n  ")}`);
  const s = r.sheet("1.章");
  for (const t of ["表 1  一つ目", "表 2  二つ目", "表 3  三つ目", "表 3"]) find(s, t);
  assert.deepEqual(r.warnings, []);
});
test("題名の書き方はテーマで変えられ、参照は題名とその前の区切りを除いた形になる", async () => {
  const md = `# 章\n\n[図: 流れ]と[表: 一覧]\n\n${FLOW}\n\n表: 一覧\n\n${TABLE}`;
  for (const [figure, table, caption, text] of [
    ["Figure {n}: {text}", "【表{n}】{text}", "【表1】一覧", "Figure 1と【表1】"],
    ["{text}", "{text}（表 {n}）", "一覧（表 1）", "「流れ」と（表 1）"],
    ["図{n}（{text}）", "表{n}. {text}", "表1. 一覧", "図1と表1"],
  ] as const) {
    const s = (await run(md, { theme: { labels: { figure, table } } })).sheet("1.章");
    find(s, caption); find(s, text);
  }
});
test("表の題名と、その前の見出しを、表と別のページに残さない", async () => {
  for (let n = 15; n < 30; n++) {
    const r = await run(`# 章\n\n${"段落\n\n".repeat(n)}## 節\n\n表: 一覧\n\n${TABLE}\n\n# 次\n\nx`);
    const s = r.sheet("1.章");
    const [a, b] = [find(s, "1.1 節").at[0], find(s, "値").at[0]];
    for (const m of r.xml("xl/worksheets/sheet3.xml").matchAll(/<brk id="(\d+)"/g)) assert.ok(!(a < Number(m[1]) && Number(m[1]) <= b), `n=${n}`);
  }
});
test("お客様の雛形で改ページした先でも、リンクは参照と表のマスを指す", async () => {
  const r = await run(`# 章\n\n${"段落\n\n".repeat(24)}${"長い文。".repeat(200)}[表: 一覧]\n\n${"段落\n\n".repeat(20)}表: 一覧\n\n${TABLE}`, { theme: { excelTemplate: "customer.xlsx" } });
  const s = r.sheet("1.章");
  const from = texts(s).find((c) => c.text.endsWith("表 1"))!;
  const to = find(s, "表 1  一覧");
  const [[at, location] = []] = links(r, "1.章");
  assert.equal(at, cell(...from.at));
  assert.match(location!, new RegExp(`^'1\\.章'![A-Z]${to.at[0] + 1}$`));
});
