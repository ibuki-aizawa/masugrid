import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { convertFile } from "../src/node.ts";
import { readTemplate } from "../src/index.ts";
import { find, PNG, run, texts } from "./helper.ts";

const guide = await readFile(new URL("../docs/ai-guide.md", import.meta.url), "utf8");

test("AI に渡す案内の見本は、注意なしで変換できる", async () => {
  const sample = /^````markdown\n([\s\S]*?)^````$/m.exec(guide)![1]!;
  // 図は描かず、本文の [図: …] が accTitle と同じ文字かだけを確かめる
  const renderDiagrams = async (sources: { code: string }[]) => sources.map((x) => ({ data: PNG, width: 300, height: 200, title: /accTitle: (.*)/.exec(x.code)![1]!, alt: "" }));
  const r = await run(sample, { renderDiagrams });
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.names, ["表紙", "改訂履歴", "目次", "1.はじめに", "2.機能設計", "3.未定の項目"]);
  find(r.sheet("表紙"), "第 1.1 版");
  find(r.sheet("2.機能設計"), "重要");
  find(r.sheet("2.機能設計"), "予約の流れを図 1に示します。");
});
test("案内のとおり、かぎ括弧を外に出した太字は、記号が残らない", async () => {
  const r = await run("# 章\n\n「**予約**」は");
  assert.deepEqual(texts(r.sheet("1.章")).at(-1)!.text, "「予約」は");
});
test("AI に渡す案内の図の例は、本物の Mermaid で描けて、図の説明が付く", { skip: !process.env.TEST_BROWSER && "TEST_BROWSER=1 のときだけ、本物のブラウザーで試す" }, async () => {
  const diagrams = [...guide.matchAll(/^```mermaid\n[\s\S]*?^```$/gm)].map((m) => m[0]);
  assert.equal(diagrams.length, 6);
  const xlsx = await convertFile(`# 図\n\n${diagrams.join("\n\n")}`, { baseDir: ".", browser: { noSandbox: true } });
  const captions = readTemplate(xlsx, () => {}).sheets.at(-1)!;
  for (const [i, d] of diagrams.entries()) find(captions, `図 ${i + 1}  ${/accTitle: (.*)/.exec(d)![1]}`);
});
