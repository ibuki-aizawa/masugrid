// 日本語の文字がない原稿を英語の仕様書にする所と、メッセージの言語
import assert from "node:assert/strict";
import { test } from "node:test";
import { convert, resolveTheme, SpecError } from "../src/index.ts";
import { find, PNG, run, texts } from "./helper.ts";

const META = '---\ntitle: Loan System\nversion: 1.1\ndocument_id: D-1\n---\n\n';
const TABLE = "| Name |\n| --- |\n| a |";
const REVISIONS = '<section class="revisions">\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n| 1.0 | 2027-01-02 | Lee | First |\n\n</section>\n\n';
const all = (r: Awaited<ReturnType<typeof run>>) => r.sheets.flatMap((s) => texts(s).map((c) => c.text));
/** ひらがな、カタカナ、漢字と、日本語だけで使う記号 */
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}「」（）、。]/u;

test("日本語の文字がない原稿では、付ける言葉がすべて英語になる", async () => {
  const r = await run(`${META}${REVISIONS}# Intro\n\nSee [Table: Names], [Figure: Screen] and [docs](https://example.com/a).\n\nTable: Names\n\n${TABLE}\n\n![Screen](a.png)\n\n> [!WARNING]\n> Be careful.\n\n![x](https://example.com/x.png)\n`, { files: { "a.png": PNG } });
  assert.deepEqual(r.names, ["Cover", "Revision history", "Contents", "1.Intro"]);
  find(r.sheet("Cover"), "Version 1.1");
  find(r.sheet("Cover"), "Document No. D-1");
  for (const text of ["See Table 1, Figure 1 and docs (https://example.com/a).", "Table 1  Names", "Figure 1  Screen", "Warning"]) find(r.sheet("1.Intro"), text);
  assert.deepEqual(r.warnings, ["Line 30: [Image: x] Images on the web are not included. Save it as a file and use a relative path"]);
  for (const text of [...all(r), ...r.warnings]) assert.doesNotMatch(text, JAPANESE);
  for (const path of Object.keys(r.zip).filter((p) => /drawing\d+\.xml$|workbook\.xml$|sheet\d+\.xml$/.test(p))) assert.doesNotMatch(r.xml(path).replaceAll("ＭＳ ゴシック", ""), JAPANESE, path);
});
test("日本語の文字が1つでもあれば、今までどおり日本語になる", async () => {
  assert.deepEqual((await run(`${META}# Intro\n\n貸\n`)).names, ["表紙", "目次", "1.Intro"]);
  assert.deepEqual((await run("---\ntitle: ローン\n---\n\n# Intro\n\nx\n")).names, ["表紙", "目次", "1.Intro"]);
});
test("言語は、テーマの language で決められる。テーマに書いた labels は、言語より優先する", async () => {
  assert.deepEqual((await run(`${META}# 貸出\n\nx\n`, { theme: { language: "en" } })).names, ["Cover", "Contents", "1.貸出"]);
  assert.deepEqual((await run(`${META}# Loan\n\nx\n`, { theme: { language: "ja" } })).names, ["表紙", "目次", "1.Loan"]);
  const r = await run(`${META}# Loan\n\nx\n`, { theme: "a.yaml", files: { "a.yaml": "extends: b.yaml\nlabels: { toc: Index }\n", "b.yaml": "extends: mono\nlanguage: en\n" } });
  assert.deepEqual(r.names, ["Cover", "Index", "1.Loan"]);
  const t = await resolveTheme({ language: "en", ctrf: { other: "Skipped" } }, async () => new Uint8Array());
  assert.deepEqual([t.language, t.ctrf], ["en", { passed: "Passed", failed: "Failed", other: "Skipped" }]);
  assert.equal((await resolveTheme(undefined, async () => new Uint8Array())).labels.cover, "表紙");
});
test("Table: と Figure: は日本語の原稿でも使え、番号は原稿の言葉になる。反対も同じ", async () => {
  const ja = await run(`# 章\n\n[Table: 名前]と[Figure: 流れ]\n\nTable: 名前\n\n${TABLE}\n\n\`\`\`mermaid\nflowchart LR\n\`\`\``);
  find(ja.sheet("1.章"), "表 1と図 1");
  find(ja.sheet("1.章"), "表 1  名前");
  const en = await run(`# A\n\n[表: Names] is here.\n\n表：Names\n${TABLE}`, { theme: { language: "en" } });
  find(en.sheet("1.A"), "Table 1 is here.");
  assert.deepEqual([...ja.warnings, ...en.warnings], []);
});
test("表の前でない Table: や、小文字の table: は、ふつうの文のまま", async () => {
  const r = await run(`# A\n\nTable: just text\n\ntable: names\n\n${TABLE}\n\nFigure: a\n`);
  assert.deepEqual(texts(r.sheet("1.A")).map((c) => c.text), ["1. A", "Table: just text", "table: names", "Name", "a", "Figure: a"]);
});
test("相手のない参照は、書いたとおりの言葉で知らせる", async () => {
  assert.match((await run("# 章\n\n[Figure: nai]")).warnings[0]!, /^3 行目: 参照先の図がありません: \[Figure: nai\]/);
  assert.match((await run("# A\n\n[Figure: nai]")).warnings[0]!, /^Line 3: there is no figure called "nai" for \[Figure: nai\]/);
});
test("英語の原稿では、改行の前後が曲がった引用符や長い横線でも、単語をつなげない", async () => {
  find((await run("# A\n\nboth –\nsides “yes”\nno")).sheet("1.A"), "both – sides “yes” no");
  find((await run("# 章\n\n日本\n語 abc\ndef")).sheet("1.章"), "日本語 abc def");
});
test("テスト結果の表と件数も、英語の列名で使える", async () => {
  const at = Date.UTC(2027, 0, 1, 23, 30);
  const json = JSON.stringify({ results: { summary: { stop: at }, tests: [{ name: "T-1 a", status: "passed", stop: at }, { name: "Z-9 b", status: "failed", stop: at }] } });
  const md = "---\nctrf: r.json\ntitle: a\n---\n\n# Tests\n\n{{ ctrf }}\n\n## Loan\n\n| Test ID | Check | RESULT | Date run |\n| --- | --- | --- | --- |\n| T-1 | a | | |\n| T-2 | b | NG | |\n";
  const r = await run(md, { files: { "r.json": json } });
  const body = texts(r.sheet("1.Tests")).map((c) => c.text);
  for (const text of ["Section", "Items", "Passed", "Failed", "Not run", "Progress", "Pass rate", "2027-01-02"]) assert.ok(body.includes(text), `${text}: ${body}`);
  assert.equal(r.warnings.length, 2);
  assert.ok(r.warnings.some((w) => /match any test ID.*Z-9 b/s.test(w)) && r.warnings.some((w) => /"NG" on line 15/.test(w)), r.warnings.join("\n"));
  for (const text of [...all(r), ...r.warnings]) assert.doesNotMatch(text, JAPANESE);
});
test("メッセージの言語は原稿に合わせ、呼び出し側でも決められる", async () => {
  const told: [string, string][] = [];
  const onWarning = (message: string, language: string) => told.push([language, message]);
  await convert("# A\n\n<img src=\"a\">", { onWarning });
  await convert("# 章\n\n<img src=\"a\">", { onWarning });
  await convert("# A\n\n<img src=\"a\">", { onWarning, messages: "ja" });
  await convert("# A\n\n<img src=\"a\">", { onWarning, theme: { language: "ja" } });
  assert.deepEqual(told.map(([l]) => l), ["en", "ja", "ja", "ja"]);
  assert.match(told[0]![1], /^Line 3: HTML was ignored/);
  assert.match(told[2]![1], /^3 行目: HTML は無視しました/);

  const fail = async (markdown: string, options: Parameters<typeof run>[1]) => run(markdown, options).then(() => assert.fail("止まらない"), (e: SpecError) => e);
  const e = await fail("# A\n\n![x](nai.png)", {});
  assert.match(e.message, /^Line 3: can't read the image: nai\.png/);
  assert.match(e.ja, /^3 行目の画像を読めません/);
  assert.match((await fail("# A\n\n![x](nai.png)", { messages: "ja" })).message, /^3 行目の画像/);
  const theme = await fail("# A", { theme: { text: { color: "blue" }, cover: { size: [40, 57], parts: [{ box: [1, 1, 1], text: "x" }] } } });
  assert.match(theme.message, /^The theme has mistakes\n  /);
  for (const line of ["text.color: write a color as 6 digits", "cover.parts.0.box: write 4 numbers"]) assert.ok(theme.message.includes(line), theme.message);
  assert.doesNotMatch(theme.message, JAPANESE);
});
test("お客様の様式の表紙は、英語の原稿では「表紙」でも Cover でも使える", async () => {
  const r = await run(`${META}# Intro\n\nx\n`, { theme: { excelTemplate: "customer.xlsx" } });
  assert.equal(r.names[0], "Cover");
  assert.ok(texts(r.sheet("Cover")).length > 3);
});
