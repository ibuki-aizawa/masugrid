import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { find, run, texts } from "./helper.ts";

const text = (s: Parameters<typeof texts>[0]) => texts(s).map((c) => c.text);
const section = (name: string, body: string) => `<section class="${name}">\n\n${body}\n\n</section>`;
const TOC = `<section class="toc">\n{{ toc }}\n</section>`;
const REVISIONS = section("revisions", "| 版 | 日付 | 担当 | 改訂内容 |\n| --- | --- | --- | --- |\n| 1.10 | 2027-01-02 | 山田 | 初版 |");
const doc = (...parts: string[]) => `---\ntitle: 甲\n---\n\n${parts.join("\n\n")}\n`;

test("Masugrid を意識していない Markdown でも、表紙と目次の付いた文書になる", async () => {
  const r = await run("# Design Doc\n\nHello.\n\n## Goals\n\n- a\n- b\n\n## Plan\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n");
  assert.deepEqual(r.names, ["表紙", "目次", "本文", "1.Goals", "2.Plan"]);
  find(r.sheet("表紙"), "Design Doc");
  assert.deepEqual(r.warnings, []);
});

test("セクションは独立したシートになり、書いた順に並ぶ", async () => {
  const r = await run(doc(REVISIONS, "# はじめに\n\n前の文", section("glossary", "# 用語\n\n用語の文"), "# 次の章\n\n後の文"), { theme: { sections: { glossary: {} } } });
  assert.deepEqual(r.names, ["表紙", "改訂履歴", "目次", "1.はじめに", "2.用語", "3.次の章"]);
  assert.deepEqual(r.warnings, []);
  assert.ok(!text(r.sheet("1.はじめに")).includes("用語の文"));
  assert.ok(!text(r.sheet("2.用語")).includes("後の文"));
});

test("改訂履歴は表で書ける。1.10 を数に変えず、front matter で書いたときと同じ見た目になる", async () => {
  const cells = (s: Parameters<typeof texts>[0]) => [[...s.cells].map(([at, c]) => [at, c]), s.merges];
  const now = await run(doc(REVISIONS, "# 章\n\nx"));
  const old = await run("---\ntitle: 甲\nrevisions:\n  - { version: 1.10, date: 2027-01-02, author: 山田, description: 初版 }\n---\n\n# 章\n\nx\n");
  find(now.sheet("改訂履歴"), "1.10");
  assert.deepEqual(cells(now.sheet("改訂履歴")), cells(old.sheet("改訂履歴")));
  assert.deepEqual(now.names, old.names);
  assert.deepEqual(now.warnings, []);
  assert.equal(old.warnings.length, 1);
  assert.match(old.warnings[0]!, /front matter の revisions は非推奨.*<section class="revisions">/);
});

test("改訂履歴をセクションと front matter の両方に書くと、セクションだけを使う", async () => {
  const r = await run(`---\ntitle: 甲\nrevisions:\n  - { version: 9, description: 使わない }\n---\n\n${REVISIONS}\n\n# 章\n\nx\n`);
  assert.deepEqual(r.names, ["表紙", "改訂履歴", "目次", "1.章"]);
  assert.ok(!text(r.sheet("改訂履歴")).includes("使わない"));
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0]!, /使いませんでした/);
});

test("目次は書いた位置に1つだけ作り、あとの章のページ番号とリンクを付ける", async () => {
  const r = await run(doc("# 前書き\n\nx", TOC, "# 本編\n\n## 節\n\nx"));
  assert.deepEqual(r.names, ["表紙", "1.前書き", "目次", "2.本編"]);
  const s = r.sheet("目次"), all = text(s);
  assert.equal(all[0], "目次");
  for (const t of ["前書き", "本編", "節"]) assert.ok(all.some((x) => x.includes(t)), t);
  const page = (t: string) => { const row = texts(s).find((c) => c.text.includes(t))!.at[0]; return texts(s).filter((c) => c.at[0] === row).at(-1)!.text; };
  assert.deepEqual([page("前書き"), page("本編")], ["2", "4"]);
  assert.match(r.xml("xl/worksheets/sheet3.xml"), /<hyperlink [^>]*location="[^"]*2\.本編[^"]*"/);
  assert.deepEqual(r.warnings, []);
});

test("目次の差し込みは、前後に空の行があってもなくても、ほかの名前のセクションの中でもよい", async () => {
  for (const toc of [TOC, section("toc", "{{ toc }}"), `<section class="toc">{{toc}}</section>`]) {
    assert.deepEqual((await run(doc(toc, "# 章\n\nx"))).names, ["表紙", "目次", "1.章"]);
  }
  const r = await run(doc(section("front", "# この文書について\n\n読み方です。\n\n{{ toc }}"), "# 章\n\nx"), { theme: { sections: { front: { numbering: false, toc: false } } } });
  assert.deepEqual(r.names, ["表紙", "この文書について", "1.章"]);
  assert.ok(text(r.sheet("この文書について")).some((x) => x.includes("章")));
});

test("目次を省く設定は自動の目次だけに効き、セクションで書いた目次は残る。段の深さはテーマで決める", async () => {
  const body = "# 章\n\n## 節\n\n### 項\n\nx";
  assert.ok(!(await run(doc(body), { theme: { sheets: { toc: false } } })).names.includes("目次"));
  const at = async (depth: number) => text((await run(doc(TOC, body), { theme: { sheets: { toc: false }, sections: { toc: { depth } } } })).sheet("目次")).join("/");
  assert.doesNotMatch(await at(1), /節/);
  assert.match(await at(2), /節/);
  assert.doesNotMatch(await at(2), /項/);
  assert.match(await at(3), /項/);
});

test("セクションごとに、題、番号、目次に載せるか、列、空の行、表の色を決められる", async () => {
  const theme = { sections: { glossary: { title: "用語集", numbering: false, toc: false, rows: 6, table: { headFill: "FFF2CC" }, columns: [{ label: "用語", width: 8, align: "center" }, { label: "意味" }] } } };
  const r = await run(doc(section("glossary", "| 用語 | 意味 |\n| --- | --- |\n| 備品 | 貸出の対象 |"), "# 章\n\n| a | b |\n| --- | --- |\n| 1 | 2 |"), { theme });
  assert.deepEqual(r.names, ["表紙", "用語集", "目次", "1.章"]);
  const s = r.sheet("用語集"), head = find(s, "用語"), fill = (x: typeof head) => x.style.fill;
  assert.equal(text(s)[0], "用語集");
  assert.equal(s.merges.find((m) => m.row === head.at[0] && m.col === head.at[1])!.cols, 8);
  assert.equal(find(s, "備品").style.h, "center");
  assert.match(String(fill(head)), /FFF2CC/);
  assert.doesNotMatch(String(fill(find(r.sheet("1.章"), "a"))), /FFF2CC/);
  let n = 0;
  while (s.cells.get(`${head.at[0] + 1 + n},${head.at[1]}`)?.style.border?.left) n++;
  assert.equal(n, 6);
  assert.ok(!text(r.sheet("目次")).some((x) => x.includes("用語")));
  assert.deepEqual(r.warnings, []);
});

test("題のあるセクションでは、先頭の見出しの文字が題になる", async () => {
  const r = await run(doc(section("revisions", "# 変更履歴\n\n| 版 |\n| --- |\n| 1 |"), "# 章\n\nx"));
  assert.deepEqual(r.names, ["表紙", "変更履歴", "目次", "1.章"]);
  assert.equal(text(r.sheet("変更履歴")).filter((x) => x === "変更履歴" || x === "改訂履歴").length, 1);
});

test("同じ名前を何度も使え、章の中の見出しの番号は続く", async () => {
  const screen = (t: string) => section("screen", `## ${t}\n\n${t}の文`);
  const r = await run(doc("# 画面\n\n一覧", screen("貸出"), screen("返却"), "## まとめ\n\n最後の文"), { theme: { sections: { screen: {} } } });
  assert.deepEqual(r.names, ["表紙", "目次", "1.画面", "1.1 貸出", "1.2 返却", "1.画面(2)"]);
  assert.ok(text(r.sheet("1.画面(2)")).some((x) => x.includes("1.3") && x.includes("まとめ")) );
  assert.deepEqual(r.warnings, []);
});

test("章ごとにシートを分けない設定でも、セクションは別のシートになる", async () => {
  const r = await run(doc("# 甲章\n\nx", section("note", "# 乙章\n\nx"), "# 丙章\n\nx"), { theme: { sheets: { splitByChapter: false }, sections: { note: {} } } });
  assert.equal(r.names.length, 5);
  assert.equal(r.names[3], "2.乙章");
});

test("セクションの中の見出しや図表も、番号とリンクで参照できる", async () => {
  const r = await run(doc("# 章\n\n[表: 用語の一覧]を見る\n\n[用語](#用語)を見る", section("glossary", "# 用語\n\n表: 用語の一覧\n\n| a |\n| --- |\n| 1 |")), { theme: { sections: { glossary: {} } } });
  assert.ok(text(r.sheet("1.章")).some((x) => x.includes("表 1")));
  assert.match(r.xml("xl/worksheets/sheet3.xml"), /location="[^"]*2\.用語/);
  assert.deepEqual(r.warnings, []);
});

test("テーマにない名前や、表にない列、空のセクション、知らない差し込みは、行を示して知らせる", async () => {
  const at = async (body: string, theme: unknown = {}) => (await run(doc(body, "# 章\n\nx"), { theme })).warnings;
  const of = (w: string[], re: RegExp) => { assert.equal(w.length, 1, w.join("\n")); assert.match(w[0]!, re); };
  of(await at(section("用語集", "# 用語\n\nx")), /^5 行目: テーマの sections に「用語集」がない/);
  of(await at(section("g", "| a |\n| --- |\n| 1 |"), { sections: { g: { columns: [{ label: "a" }, { label: "ない列" }] } } }), /^5 行目: .*ない列$/);
  of(await at(section("g", "<!-- まだ -->"), { sections: { g: {} } }), /^5 行目: .*中身がない/);
  of(await at(section("g", "x\n\n{{ index }}"), { sections: { g: {} } }), /^9 行目: \{\{ index \}\} という差し込みはありません/);
  assert.deepEqual(await at("{{ toc }}"), [], "セクションの外では、ただの文字");
});

test("書き間違いは、直す行を示して止まる", async () => {
  const fails = (body: string, re: RegExp) => assert.rejects(run(doc(body)), re);
  await fails(`<section class="a">\n# 見出し\n\n</section>`, /^Error: 6 行目: .*空の行を入れてください/);
  await fails(`<section class="a">\n\nx\n\n</section>\n続き`, /10 行目: .*空の行を入れてください/);
  await fails(`<section class="a">\n\nx`, /5 行目: <section class="a"> が閉じられていません/);
  await fails(`<section class="a">\n\n- x\n\n  </section>`, /9 行目の <\/section> は、字下げをせずに/);
  await fails(`<section class="a">\n\n<section class="b">\n\nx\n\n</section>\n\n</section>`, /7 行目: セクションの中に、別のセクションは書けません。5 行目/);
  await fails(section("a b", "x"), /5 行目: .*名前は1つです: a、b/);
});

test("class のない section や、コメントとコードの中のタグは、今までどおり何もしない", async () => {
  const same = async (body: string) => { const r = await run(doc("# 章", body, "最後の文")); assert.deepEqual(r.names, ["表紙", "目次", "1.章"]); return r.warnings.length; };
  assert.equal(await same("<section>\n\nx\n\n</section>"), 2);
  assert.equal(await same(`<!-- <section class="a"> -->`), 0);
  assert.equal(await same("```html\n<section class=\"a\">\n```"), 0);
  assert.equal(await same("`<section class=\"a\">` と書く"), 0);
});

test("お客様の様式の中にも、セクションを流し込む", async () => {
  const r = await run(doc(REVISIONS, section("glossary", "# 用語\n\nx"), "# 章\n\nx"), { theme: { excelTemplate: "customer.xlsx", sections: { glossary: { numbering: false } } } });
  assert.ok(r.names.includes("用語") && r.names.includes("改訂履歴"), r.names.join());
});

test("sections の書き間違いは、場所を示して止まる", async () => {
  await assert.rejects(run("# 章\n\nx", { theme: { sections: { a: { colums: [] } } } }), /sections\.a/);
});

test("セクションごとに、文字、見出し、表、箇条書き、コード、引用の見た目を変えられる。書かなかった項目と、ほかのページは変わらない", async () => {
  const body = "文\n\n- 項目\n\n`code`\n\n## 小見出し\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n\n```\nコード\n```\n\n> 引用";
  const sections = { screen: {
    text: { color: "112233", font: "Meiryo" }, headings: { h1: { fill: "FFF2CC", size: 18 }, h2: { color: "AA0000" } },
    table: { headFill: "CCFFCC" }, list: { bullets: ["◆"] }, code: { fill: "EEEEFF" }, quote: { fill: "FFEEEE" },
  } };
  const md = doc(`# 前\n\n${body}`, section("screen", `# 画面\n\n${body}`), `# 後\n\n${body}`);
  const r = await run(md, { theme: { sections } }), plain = await run(md, { theme: { sections: { screen: {} } } });
  assert.deepEqual(r.warnings, []);
  const s = r.sheet("2.画面"), style = (t: string) => find(s, t).style;
  assert.deepEqual([style("文").font?.name, style("文").font?.color], ["Meiryo", "112233"]);
  assert.deepEqual([style("2. 画面").fill, style("2. 画面").font?.size, style("2. 画面").font?.color], ["FFF2CC", 18, "1F4E79"]);
  assert.equal(style("2.1 小見出し").font?.color, "AA0000");
  assert.equal(style("甲").fill, "CCFFCC");
  assert.ok(text(s).some((t) => t.startsWith("◆")));
  assert.equal(style("コード").fill, "EEEEFF");
  assert.equal(style("引用").fill, "FFEEEE");
  for (const n of ["表紙", "1.前", "3.後"]) assert.deepEqual([...r.sheet(n).cells], [...plain.sheet(n).cells], n);
});

test("自動の目次にも、セクションの見た目が効く", async () => {
  const r = await run("# 章\n\nx\n", { theme: { sections: { toc: { text: { color: "334455" }, titles: { color: "AA0000", align: "left" } } } } });
  const s = r.sheet("目次"), color = (t: string) => find(s, t).style.font?.color;
  assert.deepEqual([color("目次"), color("1. 章")], ["AA0000", "334455"]);
});

test("これから使うために空けてある名前は、デフォルトと同じ見た目にして知らせる。ほかの名前は知らせない", async () => {
  for (const name of ["cover", "default", "figures", "tables"]) {
    const r = await run(doc("# 章\n\nx", section(name, "# 別\n\ny")), { theme: { sections: { [name]: {} } } });
    assert.deepEqual(r.names, ["表紙", "目次", "1.章", "2.別"]);
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0]!, new RegExp(`行目: 「${name}」は、これから働きを付けるために空けてある名前です`));
  }
  assert.deepEqual((await run(doc("# 章\n\nx", section("constructor", "# 別\n\ny")), { theme: { sections: { constructor: {} } } })).warnings, []);
});

test("セクションの文字も、方眼1マスに入る大きさに限る", async () => {
  await assert.rejects(run(doc("# 章\n\nx"), { theme: { sections: { a: { text: { size: 12 } } } } }), /sections\.a\.text\.size: 文字が方眼1マスの高さに入りません/);
});

/** 雛形の「様式」を写して、名前と枠の文字を変えたシートを足す */
async function twoFrames(): Promise<Uint8Array> {
  const zip = unzipSync(new Uint8Array(await readFile(new URL("fixtures/customer.xlsx", import.meta.url))));
  const edit = (path: string, f: (s: string) => string) => { zip[path] = strToU8(f(strFromU8(zip[path]!))); };
  zip["xl/worksheets/sheet3.xml"] = strToU8(strFromU8(zip["xl/worksheets/sheet2.xml"]!).replace(/<oddFooter>.*?<\/oddFooter>/, "<oddFooter>&amp;C別の枠</oddFooter>").replace("<pageSetup ", '<pageSetup orientation="landscape" '));
  edit("xl/workbook.xml", (s) => s.replace("</sheets>", '<sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="別の様式" sheetId="3" r:id="rId9"/></sheets>'));
  edit("xl/_rels/workbook.xml.rels", (s) => s.replace("</Relationships>", '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet3.xml" Id="rId9"/></Relationships>'));
  return zipSync(zip);
}
const BARS = doc("# 章\n\nx", section("a", "文"), section("b", "文"), section("c", "文"));

test("ヘッダーとフッターはデフォルトを継承し、セクションごとに書き換えるか、なしにできる", async () => {
  const header = { left: "共通", center: "", right: "" }, footer = { left: "", center: "{{page}}", right: "" };
  const r = await run(BARS, { theme: { header, footer, sections: { a: {}, b: { header: { right: "個別 {{title}}" } }, c: { header: false, footer: "default" } } } });
  const [chapter, a, b, c] = ["1.章", "a", "b", "c"].map((n) => r.sheet(n));
  assert.match(chapter!.header!, /^&L.*共通$/);
  assert.equal(a!.header, chapter!.header);
  assert.match(b!.header!, /^&R[^L]*個別 甲$/);
  assert.equal(c!.header || undefined, undefined);
  for (const s of [a, b, c]) assert.equal(s!.footer, chapter!.footer);
  assert.equal(r.sheet("表紙").header || undefined, undefined);
});

test("表紙にもヘッダーとフッターを付けられる", async () => {
  const r = await run(BARS, { theme: { header: { left: "共通", center: "", right: "" }, cover: { header: "default", footer: { center: "社外秘" } }, sections: { a: {}, b: {}, c: {} } } });
  assert.equal(r.sheet("表紙").header, r.sheet("1.章").header);
  assert.match(r.sheet("表紙").footer!, /^&C.*社外秘$/);
  const t = await run(BARS, { theme: { excelTemplate: "customer.xlsx", cover: { footer: "default" }, sections: { a: {}, b: {}, c: {} } } });
  assert.equal(t.sheet("表紙").footer, t.sheet("1.章").footer);
});

test("雛形のページ枠を、セクションごとにほかのシートへ変えるか、なしにできる", async () => {
  const files = { "two.xlsx": await twoFrames() };
  const sections = { a: {}, b: { frame: "別の様式" }, c: { frame: false } };
  const r = await run(BARS, { theme: { excelTemplate: "two.xlsx", sections }, files });
  const [chapter, a, b, c] = ["1.章", "a", "b", "c"].map((n) => r.sheet(n));
  assert.equal(a!.footer, chapter!.footer);
  assert.match(b!.footer!, /別の枠/);
  assert.equal(b!.orientation, "landscape");
  assert.equal(chapter!.orientation, "portrait");
  assert.equal(c!.footer, chapter!.footer);
  // 枠の文字は4行目まで。なしにすると、本文が上から始まる
  assert.ok(find(a!, "文").at[0] >= 4);
  assert.ok(find(c!, "文").at[0] < 4);
  assert.match(r.xml("xl/workbook.xml"), /Print_Titles"[^>]*>'b'!\$1:\$4</);
  assert.doesNotMatch(r.xml("xl/workbook.xml"), /Print_Titles"[^>]*>'c'!/);
  const same = await run(BARS, { theme: { excelTemplate: "two.xlsx", sections: { ...sections, b: { frame: "別の様式", footer: "default" } } }, files });
  assert.equal(same.sheet("b").footer, chapter!.footer);
});

test("ないシートを frame に書くと、使えるシートの名前を出して止まる", async () => {
  await assert.rejects(run(BARS, { theme: { excelTemplate: "customer.xlsx", sections: { a: { frame: "ない" } } } }), /sections\.a\.frame の「ない」.*「様式」/);
  await assert.rejects(run(BARS, { theme: { sections: { a: { frame: "ない" } } } }), /excelTemplate に/);
  await assert.rejects(run(BARS, { theme: { sections: { a: { header: true } } } }), /sections\.a\.header: default、false、または/);
});
