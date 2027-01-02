// {{ figures }} と {{ tables }} で作る、図と表の一覧
import assert from "node:assert/strict";
import { test } from "node:test";
import { PNG, run, texts } from "./helper.ts";

type Result = Awaited<ReturnType<typeof run>>;
const TABLE = "| 列 |\n| --- |\n| 値 |";
const files = { "a.png": PNG };
const section = (name: string, body: string) => `<section class="${name}">\n\n${body}\n\n</section>\n\n`;
const LISTS = section("figures", "{{ figures }}") + section("tables", "{{ tables }}");
const text = (r: Result, name: string) => texts(r.sheet(name)).map((c) => c.text);
const links = (r: Result, name: string) =>
  [...r.xml(`xl/worksheets/sheet${r.names.indexOf(name) + 1}.xml`).matchAll(/<hyperlink ref="[^"]*" location="([^"]*)"/g)].map((m) => m[1]);

test("図と表の一覧に、番号、題名、ページ番号、リンクが入る。題名のない図と表は載らない", async () => {
  const r = await run(`${LISTS}# 一\n\n表: 名前\n\n${TABLE}\n\n${TABLE}\n\n# 二\n\n![画面](a.png)\n\n![](a.png)\n\n<!-- pagebreak -->\n\n表: 項目\n\n${TABLE}\n`, { files });
  assert.deepEqual(r.names, ["表紙", "目次", "図の一覧", "表の一覧", "1.一", "2.二"]);
  const pages = text(r, "目次").filter((t) => /^\d+$/.test(t)).map(Number);
  assert.deepEqual(text(r, "図の一覧"), ["図の一覧", "図 1  画面", String(pages[1])]);
  assert.deepEqual(text(r, "表の一覧").slice(0, 3), ["表の一覧", "表 1  名前", String(pages[0])]);
  assert.equal(text(r, "表の一覧")[3], "表 2  項目");
  assert.ok(Number(text(r, "表の一覧")[4]) >= pages[1]!);
  assert.match(links(r, "図の一覧")[0]!, /^'2\.二'!/);
  assert.deepEqual(links(r, "表の一覧").map((l) => l!.split("!")[0]), ["'1.一'", "'2.二'"]);
  assert.deepEqual(r.warnings, []);
});
test("一覧のページ番号は、章の2ページ目からも正しく数える", async () => {
  const long = Array.from({ length: 80 }, (_, i) => `段落 ${i}`).join("\n\n");
  const r = await run(`${section("tables", "{{ tables }}")}# 前\n\nx\n\n# 章\n\n${long}\n\n## 節\n\n表: 名前\n\n${TABLE}\n`);
  const toc = text(r, "目次");
  assert.equal(text(r, "表の一覧")[2], toc[toc.indexOf("2.1 節") + 1]);
});
test("目次のページや、1枚のページにまとめても置ける。題は書いた見出しになる", async () => {
  const both = await run(`${section("lists", "# 図表一覧\n\n## 図\n\n{{ figures }}\n\n## 表\n\n{{ tables }}")}# 章\n\n表: 名前\n\n${TABLE}\n\n![画面](a.png)\n`, { files, theme: { sections: { lists: { title: "x", numbering: false, toc: false } } } });
  assert.deepEqual(both.names, ["表紙", "目次", "図表一覧", "1.章"]);
  assert.deepEqual(text(both, "図表一覧").filter((t) => !/^\d+$/.test(t)), ["図表一覧", "図", "図 1  画面", "表", "表 1  名前"]);
  const toc = await run(`${section("toc", "{{ toc }}\n\n{{ figures }}")}# 章\n\n![画面](a.png)\n`, { files });
  assert.deepEqual(toc.names, ["表紙", "目次", "1.章"]);
  assert.ok(text(toc, "目次").includes("図 1  画面"));
});
test("英語の原稿では、一覧の題と番号も英語になる", async () => {
  const r = await run(`${LISTS}# A\n\nTable: Names\n\n| a |\n| --- |\n| b |\n\n![Screen](a.png)\n`, { files });
  assert.deepEqual(r.names, ["Cover", "Contents", "List of Figures", "List of Tables", "1.A"]);
  assert.equal(text(r, "List of Figures")[1], "Figure 1  Screen");
});
test("載せるものがなければ、行を示して知らせる。取り込めない画像は、ページ番号なしで載る", async () => {
  const r = await run(`${LISTS}# 章\n\n![外](https://example.com/a.png)\n`);
  assert.ok(r.warnings.some((w) => /^9 行目: 題名の付いた表がないため、\{\{ tables \}\} には何も載りません/.test(w)), r.warnings.join("\n"));
  assert.deepEqual(text(r, "表の一覧"), ["表の一覧"]);
  assert.match((await run(`${LISTS}# A\n\nx`)).warnings[0]!, /^Line 3: \{\{ figures \}\} is empty/);
});
test("一覧は、書かなければ付かない。セクションの外に書いた文字は、そのまま出る", async () => {
  const r = await run(`# 章\n\n{{ figures }}\n\n![画面](a.png)\n`, { files });
  assert.deepEqual(r.names, ["表紙", "目次", "1.章"]);
  assert.ok(text(r, "1.章").includes("{{ figures }}"));
});
