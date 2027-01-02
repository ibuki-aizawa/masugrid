import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import type { ConvertOptions, TemplateSheet } from "../src/index.ts";
import { PNG, run as convert, texts } from "./helper.ts";

/** Helper の既定の loadFile は、ファイルがないときに code を付けない。本物の readFile に合わせる */
const run = (markdown: string, files: Record<string, string> = {}, options: ConvertOptions = {}) => convert(markdown, {
  loadFile: async (path) => {
    if (files[path] === undefined) throw Object.assign(new Error(path), { code: "ENOENT" });
    return new TextEncoder().encode(files[path]);
  }, ...options,
});
/** 2027-01-01 の 23:30(UTC)。日本では 1月2日 */
const TIME = Date.UTC(2027, 0, 1, 23, 30);
type T = [name: string, status: string, more?: object];
const report = (...tests: T[]) => JSON.stringify({
  reportFormat: "CTRF", specVersion: "0.4.0",
  results: { tool: { name: "jest" }, summary: { start: TIME - 1000, stop: TIME }, tests: tests.map(([name, status, more]) => ({ name, status, duration: 1, ...more })) },
});
const doc = (body: string, meta = "") => `---\ntitle: 試験\nctrf: r.json\ntheme: { numbering: false }\n${meta}---\n\n${body}`;
const table = (...rows: string[]) => ["| 項番 | 確認内容 | 結果 | 実施日 |", "| --- | --- | --- | --- |", ...rows].join("\n");
/** シートの文字を、行ごとに並べる */
const rows = (s: TemplateSheet) => {
  const out = new Map<number, string[]>();
  for (const { at, text } of texts(s)) out.set(at[0], [...out.get(at[0]) ?? [], text]);
  return [...out.values()].map((r) => r.join("|"));
};
const has = (s: TemplateSheet, ...want: string[]) => { const all = rows(s); for (const w of want) assert.ok(all.includes(w), `「${w}」がない:\n${all.join("\n")}`); };

test("項番が合う行に、結果と実施日を入れる。日付は日本の日付にする", async () => {
  const r = await run(doc(`# lend\n\n${table("| UT-01 | 借りる | | |", "| UT-02 | 断る | | |", "| UT-03 | 延ばす | | |")}`), {
    "r.json": report(["UT-01 借りる", "passed"], ["[UT-02] 断る", "failed"], ["UT-03: 延ばす", "skipped"]),
  });
  has(r.sheet("lend"), "UT-01|借りる|合格|2027-01-02", "UT-02|断る|不合格|2027-01-02", "UT-03|延ばす|未実施");
  assert.deepEqual(r.warnings, []);
});

test("describe の名前がテスト名の前に付いていても、describe に項番を書いても合う", async () => {
  const r = await run(doc(`# a\n\n${table("| UT-01 | x | | |", "| UT-02 | y | | |", "| UT-03 | z | | |")}`), {
    "r.json": report(["lend UT-01 x", "passed", { suite: ["a.test.js", "lend"] }], ["UT-02 y 1つめ", "passed", { suite: ["a.test.js", "UT-02 y"] }], ["UT-02 y 2つめ", "failed", { suite: ["a.test.js", "UT-02 y"] }], ["fee > UT-03 z", "passed", { suite: "a.test.js > fee" }]),
  });
  has(r.sheet("a"), "UT-01|x|合格|2027-01-02", "UT-02|y|不合格|2027-01-02", "UT-03|z|合格|2027-01-02");
  assert.deepEqual(r.warnings, []);
});

test("1つの項番のテストは、1つでも失敗なら不合格、終わっていないものがあれば未実施。日付はいちばん新しい日", async () => {
  const r = await run(doc(`# a\n\n${table("| 1 | x | | |", "| 2 | y | | |", "| 3 | z | | |")}`), {
    "r.json": report(["1 a", "passed", { stop: TIME - 86400000 * 3 }], ["1 b", "passed", { stop: TIME - 86400000 }], ["2 a", "passed"], ["2 b", "failed"], ["2 c", "pending"], ["3 a", "passed"], ["3 b", "pending"], ["1.5 日は断る", "failed"]),
  });
  has(r.sheet("a"), "1|x|合格|2027-01-01", "2|y|不合格|2027-01-02", "3|z|未実施");
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0]!, /合わないテストがあります.*: 1\.5 日は断る$/);
});

test("CTRF のファイルがまだなければ、注意を出して、空の結果を未実施にする。手で書いた結果は残す", async () => {
  const r = await run(doc(`{{ ctrf }}\n\n# a\n\n${table("| UT-01 | x | | |", "| UT-02 | y | 合格 | 2026-12-25 |", "| UT-03 | z | | 2027-02-01 |")}`));
  has(r.sheet("a"), "UT-01|x|未実施", "UT-02|y|合格|2026-12-25", "UT-03|z|未実施|2027-02-01");
  has(r.sheet("本文"), "a|3|1|0|2|33%|100%");
  assert.deepEqual(r.warnings, ["CTRF のファイルがないため、結果が空の項目を「未実施」にしました: r.json"]);
});

test("テストのない項目に手で書いた結果は残り、件数にも入る。テストのある項目は CTRF の結果にして、違えば知らせる", async () => {
  const r = await run(doc(`{{ ctrf }}\n\n# a\n\n${table("| UT-01 | 自動 | 不合格 | |", "| UT-02 | 手動 | **不合格** | 12/25 |", "| UT-03 | 手動 | | |", "| UT-04 | 手動 | 対象外 | |")}`), { "r.json": report(["UT-01 自動", "passed"]) });
  has(r.sheet("a"), "UT-01|自動|合格|2027-01-02", "UT-02|手動|不合格|12/25", "UT-03|手動|未実施", "UT-04|手動|対象外");
  has(r.sheet("本文"), "対象|項目数|合格|不合格|未実施|消化率|合格率", "a|4|1|1|2|50%|50%");
  assert.deepEqual(r.warnings, [
    "手で書いた結果と違うため、CTRF の結果に置き換えました: UT-01",
    "手で書いた結果のうち、「合格」「不合格」「未実施」のどれでもないものは、件数では「未実施」に入れました: 16 行目の「対象外」",
  ]);
});

test("{{ ctrf }} は、表が分かれるいちばん浅い見出しごとに数え、番号と合計の行が付く", async () => {
  const body = `<section class="sum">\n\n# まとめ\n\n表: 件数\n\n{{ ctrf }}\n\n</section>\n\n# 試験\n\n## lend\n\n### 正常系\n\n${table("| 1 | x | | |")}\n\n### 異常系\n\n${table("| 2 | x | | |")}\n\n## fee\n\n${table("| 3 | x | | |")}`;
  const r = await run(doc(body), { "r.json": report(["1", "passed"], ["2", "failed"]) }, { theme: { numbering: false, sections: { sum: { columns: [{ label: "対象", width: 10 }] } } } });
  has(r.sheet("まとめ"), "表 1  件数", "lend|2|1|1|0|100%|50%", "fee|1|0|0|1|0%|-", "合計|3|1|1|1|67%|50%");
  assert.deepEqual(r.warnings, []);
});

test("終わっていない項目があれば、丸めて 100% にしない", async () => {
  const ids = Array.from({ length: 300 }, (_, i) => `T-${i}`);
  const r = await run(doc(`{{ ctrf }}\n\n# a\n\n${table(...ids.map((i) => `| ${i} | x | | |`))}`), { "r.json": report(...ids.slice(1).map((i): T => [i, "passed"])) });
  has(r.sheet("本文"), "a|300|299|0|1|99%|100%");
});

test("結合したセル、省いた右端のセル、2段の見出しのある表にも入れる", async () => {
  const r = await run(doc(`# a\n\n| 項番 | 観点 | 試験 | << |\n| --- | --- | --- | --- |\n| ^^ | ^^ | 結果 | 実施日 |\n| --- | --- | --- | --- |\n| A-1 | 正常 | | |\n| A-2 | ^^ |\n| ^^ | 境界 | ^^ | ^^ |`), { "r.json": report(["A-1", "passed"], ["A-2", "failed"]) });
  has(r.sheet("a"), "A-1|正常|合格|2027-01-02", "A-2|不合格|2027-01-02");
  assert.deepEqual(r.warnings, []);
});

test("結果の言葉はテーマで変えられ、呼び出し側の ctrf が原稿より優先する", async () => {
  const r = await run(doc(`{{ ctrf }}\n\n# a\n\n${table("| 1 | x | | |", "| 2 | y | × | |")}`), { "other.json": report(["1", "passed"]) }, { ctrf: "other.json", theme: { numbering: false, ctrf: { passed: "○", failed: "×" } } });
  has(r.sheet("a"), "1|x|○|2027-01-02", "2|y|×");
  has(r.sheet("本文"), "対象|項目数|○|×|未実施|消化率|合格率", "a|2|1|1|0|100%|50%");
});

test("項番のない表や、同じ項番、合わない項番を知らせる", async () => {
  const none = await run(doc("{{ ctrf }}\n\n# a\n\n| 名前 | 結果 |\n| --- | --- |\n| x | y |"), { "r.json": report(["1", "passed"]) });
  assert.deepEqual(none.warnings, ["CTRF の結果を入れる表がありません。「項番」と「結果」の列がある表に入れます"]);
  has(none.sheet("a"), "x|y");
  const r = await run(doc(`# a\n\n${table("| UT-01 | x | | |", "| UT-O2 | y | | |")}\n\n# b\n\n${table("| UT-01 | x | | |")}`), { "r.json": report(["UT-01", "passed"], ["UT-02 y", "passed"]) });
  assert.deepEqual(r.warnings, [
    "原稿の項番と合わないテストがあります。テスト名の先頭に項番を書くと、表に入ります: UT-02 y\n結果が空の項番: UT-O2",
    "同じ項番が2回以上あり、同じ結果を入れました。項番を分けてください: UT-01",
  ]);
});

test("読めない CTRF は、理由を出して止まる", async () => {
  const body = doc(`# a\n\n${table("| 1 | x | | |")}`);
  await assert.rejects(run(body, { "r.json": "{" }), /JSON として読めません: r\.json/);
  await assert.rejects(run(body, { "r.json": "{}" }), /results\.tests がありません: r\.json/);
  await assert.rejects(run(body, {}, { loadFile: async () => { throw new Error("だめ"); } }), /CTRF のファイルを読めません: r\.json/);
});

test("ctrf を書かなければ、表も {{ ctrf }} も今までどおり。セクションの中の {{ ctrf }} は、書き方を知らせる", async () => {
  const body = `{{ ctrf }}\n\n# a\n\n${table("| 1 | x | | |")}`;
  const r = await run(`---\ntitle: 試験\n---\n\n${body}\n\n<section class="toc">\n\n{{ toc }}\n\n{{ ctrf }}\n\n</section>`);
  has(r.sheet("本文"), "{{ ctrf }}");
  has(r.sheet("1.a"), "1|x");
  assert.deepEqual(r.warnings, ["17 行目: {{ ctrf }} という差し込みはありません。front matter の ctrf にテスト結果のファイルを書くと、件数の表になります"]);
});

test("コマンドの --ctrf は今いる場所から、原稿の ctrf は原稿の場所から探す", async () => {
  const dir = await mkdtemp(join(tmpdir(), "masugrid-"));
  await writeFile(join(dir, "a.md"), doc(`# a\n\n${table("| 1 | x | | |")}`));
  await writeFile(join(dir, "r.json"), report(["1", "passed"]));
  const cli = (args: string[], cwd: string) => promisify(execFile)(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, ...args], { cwd });
  assert.equal((await cli([join(dir, "a.md")], tmpdir())).stderr, "");
  assert.match((await cli([join(dir, "a.md"), "--ctrf", "no-such.json"], dir)).stderr, /注意: CTRF のファイルがないため.*no-such\.json/);
  assert.ok((await readFile(join(dir, "a.xlsx"))).length > PNG.length);
});
