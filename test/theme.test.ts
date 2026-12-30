import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinThemes, resolveTheme } from "../src/index.ts";
import { find, run } from "./helper.ts";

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
