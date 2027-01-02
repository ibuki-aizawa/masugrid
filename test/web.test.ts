import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, extname, join, normalize } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import puppeteer from "puppeteer";
import { readTemplate } from "../src/index.ts";
import { xlsxName } from "../web/filename.ts";

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };

test("文書名から、保存できるファイル名を作る", () => {
  assert.equal(xlsxName("備品貸出管理システム v1.0"), "備品貸出管理システム v1.0.xlsx");
  assert.equal(xlsxName('入出力 A/B: "x" <y>|z*?\\'), "入出力 A_B_ _x_ _y__z___.xlsx");
  assert.equal(xlsxName(" 基本\n設計書\t\u0007 "), "基本 設計書.xlsx");
  assert.equal(xlsxName("../設計書..."), "_._設計書.xlsx");
  assert.equal(xlsxName("設計書\u202excod"), "設計書xcod.xlsx");
  assert.equal(xlsxName("長".repeat(300)), `${"長".repeat(60)}.xlsx`);
  assert.equal(xlsxName(`${"a".repeat(178)}😀`), `${"a".repeat(178)}.xlsx`); // 文字の途中で切らない
  for (const title of ["", " \n ", "\u202e"]) assert.equal(xlsxName(title), undefined);
});

test("日本語と英語のページは、同じ部品でできている", async () => {
  const [ja, en] = await Promise.all(["web/index.html", "web/en/index.html"].map((f) => readFile(f, "utf8"))) as [string, string];
  const parts = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(parts(en), parts(ja));
  for (const pattern of [/http-equiv="Content-Security-Policy" content="[^"]+"/, /<link rel="alternate" hreflang="ja" href="[^"]+">\n<link rel="alternate" hreflang="en" href="[^"]+">/, /<link rel="icon"[^\n]+/]) assert.equal(en.match(pattern)![0], ja.match(pattern)![0]);
  assert.match(ja, /<html lang="ja">[^]+<a class="top-lang" href="en\/"/);
  assert.match(en, /<html lang="en">[^]+<a class="top-lang" href="\.\.\/"/);
});

test("Web の変換画面は、見本をコマンド版と同じマスの Excel にし、よそと通信しない", { skip: !process.env.TEST_BROWSER && "TEST_BROWSER=1 のときだけ、本物のブラウザーで試す", timeout: 90_000 }, async (t) => {
  await promisify(execFile)(process.execPath, ["web/build.mjs"]);
  const gallery: Record<string, string | Uint8Array | undefined> = {
    "index.json": JSON.stringify({ format: 1, themes: [{ id: "red", name: "赤い見出し" }, { id: "../bad", name: "通さない" }, { id: "gone", name: "消えたテーマ" }, { id: "book", name: "枠のテーマ", template: "template.xlsx" }] }),
    "themes/book/theme.yaml": "name: 枠のテーマ\nexcelTemplate: template.xlsx\n",
    "themes/book/template.xlsx": await readFile("examples/themes/customer.xlsx"),
    "themes/red/theme.yaml": "name: 赤い見出し\nheadings:\n  h1: { color: C00000, fill: FFEEEE }\n",
  };
  let studio: string | undefined;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://x").pathname;
    const path = url.replace(/^\/masugrid\//, "").replace(/(^|\/)$/, "$1index.html");
    const data = url === "/masugrid-studio/" ? studio : url.startsWith("/masugrid-themes/")
      ? gallery[url.slice("/masugrid-themes/".length)]
      : await readFile(join("web/dist", normalize(`/${path}`))).catch(() => undefined);
    res.writeHead(data ? 200 : 404, { "content-type": TYPES[url.endsWith("/") ? ".html" : extname(path)] ?? "application/octet-stream" }).end(data);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const dir = await mkdtemp(join(tmpdir(), "web-"));
  const browser = await puppeteer.launch({ args: ["--no-sandbox"], env: { ...process.env, LC_ALL: "C.UTF-8" } });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 }); // コマンド版が図を描くときと同じ細かさ
  const outside: string[] = [], errors: string[] = [];
  page.on("request", (r) => { if (!/^(data|blob):/.test(r.url()) && !([`${origin}/masugrid/`, `${origin}/masugrid-themes/`].some((u) => r.url().startsWith(u)) && r.method() === "GET")) outside.push(r.url()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (["error", "warn"].includes(m.type())) errors.push(m.text()); });
  const cdp = await browser.target().createCDPSession();
  await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir });

  const convert = async () => {
    await page.click("#convert");
    await page.waitForFunction(() => !(document.getElementById("convert") as HTMLButtonElement).disabled);
    return page.$eval("#message", (e) => e.textContent);
  };
  const write = (text: string) => page.$eval("#source", (e, v) => { (e as HTMLTextAreaElement).value = v; }, text);

  const output = join(dir, "備品貸出管理システム.xlsx"); // 見本の title
  const save = async () => {
    await rm(output, { force: true });
    await page.click("#download");
    for (let i = 0; i < 50 && !(await readdir(dir)).includes(basename(output)); i++) await wait(100);
    return unzipSync(await readFile(output));
  };
  /** ボタンの文字と、保存する名前 */
  const names = () => page.$eval("#download", (e) => [e.textContent, (e as HTMLAnchorElement).download]);
  const mode = () => page.$eval("html", (e) => [(e as HTMLElement).dataset.mode, getComputedStyle(document.body).backgroundColor]);

  // 暗い画面でも、できる Excel は図の画像まで同じで、プレビューは白い紙のまま
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.goto(`${origin}/masugrid/`, { waitUntil: "networkidle0" });
  assert.deepEqual(await mode(), ["dark", "rgb(12, 22, 30)"]);
  assert.equal(await convert(), "変換しました。");
  assert.equal(await page.$eval("#stage .sheet", (e) => getComputedStyle(e).backgroundColor), "rgb(255, 255, 255)");
  const dark = await save();
  await page.click("#mode"); // ボタンで選んだ明るさは、開き直しても残る
  await page.goto(`${origin}/masugrid/`, { waitUntil: "networkidle0" });
  assert.deepEqual(await mode(), ["light", "rgb(230, 237, 242)"]);
  await page.click("#mode"); // 端末と同じ明るさに戻すと、また端末の設定に合わせる
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await page.waitForFunction(() => document.documentElement.dataset.mode === "light");
  assert.deepEqual(await mode(), ["light", "rgb(230, 237, 242)"]);

  assert.equal(await convert(), "変換しました。");
  assert.deepEqual(await names(), ["備品貸出管理システム.xlsx をダウンロード", "備品貸出管理システム.xlsx"]);
  const light = await save();
  const changed = Object.keys(dark).filter((name) => !light[name] || !Buffer.from(dark[name]!).equals(light[name]));
  assert.deepEqual(changed.filter((name) => name !== "docProps/core.xml"), []); // 作った時刻が入るファイルだけは変わる
  const sheets = async (path: string) => readTemplate(new Uint8Array(await readFile(path)), () => {}).sheets
    .map(({ name, cells, merges, colPx, pictures }) => ({ name, cells: [...cells], merges, colPx, pictures: pictures.length }));
  assert.deepEqual(await sheets(output), await sheets("examples/spec.xlsx"));

  await write("# 章\n\n```mermaid\nflowchart LR\n A --> \n```\n");
  assert.match((await convert())!, /^3 行目の Mermaid を図にできません/);

  // 版は選べないので、合わない原稿でも変換し、注意だけを出す。ほかの誤りで止まったときも、注意は残す
  const said = () => page.$$eval("#notes li", (list) => list.map((e) => e.textContent));
  await write('---\nmasugrid: "99.1"\n---\n\n# 章\n\n本文\n');
  assert.equal(await convert(), "変換しました。注意が 1 件あります。");
  assert.match((await said())[0]!, /^この原稿は Masugrid 99\.1 向けです.*npx masugrid@99\.1/);
  await write('---\nmasugrid: "99.1"\n---\n\n<section class="x">\n\n# 章\n');
  assert.doesNotMatch((await convert())!, /^変換しました/);
  assert.equal((await said()).length, 1);

  // 「# 文書名」の書き方でも文書名を使い、文書名がなければ原稿の出どころの名前にする
  await write("# 画面/帳票 設計書\n\n## 章\n\n本文\n");
  assert.equal(await convert(), "変換しました。");
  assert.deepEqual(await names(), ["画面_帳票 設計書.xlsx をダウンロード", "画面_帳票 設計書.xlsx"]);
  await write("# 章\n\n本文\n");
  assert.equal(await convert(), "変換しました。");
  assert.deepEqual(await names(), ["サンプル.xlsx をダウンロード", "サンプル.xlsx"]);
  await writeFile(join(dir, "受入試験.md"), "# 章\n\n本文\n");
  await (await page.$("input#picker"))!.uploadFile(join(dir, "受入試験.md"));
  await page.waitForFunction(() => !(document.getElementById("picker") as HTMLInputElement).value);
  assert.equal(await convert(), "変換しました。");
  assert.deepEqual(await names(), ["受入試験.xlsx をダウンロード", "受入試験.xlsx"]);

  // 足りない画像は、選び足すと変換できる
  await write("# 章\n\n![画面](img/a.png)\n");
  assert.match((await convert())!, /a\.png.*「ファイルを開く」/s);
  await writeFile(join(dir, "a.png"), await readFile("examples/images/screen.png"));
  await writeFile(join(dir, "my.yaml"), "extends: standard\n");
  await (await page.$("input#picker"))!.uploadFile(join(dir, "a.png"), join(dir, "my.yaml"));
  await page.waitForFunction(() => document.querySelectorAll("#files li").length === 3);
  assert.equal(await page.$eval("#theme", (e) => (e as HTMLSelectElement).value), "my.yaml");
  assert.equal(await convert(), "変換しました。");

  // ギャラリーのテーマ
  const options = () => page.$$eval("#theme optgroup option", (os) => os.map((o) => o.textContent));
  assert.deepEqual(await options(), ["赤い見出し", "消えたテーマ", "枠のテーマ"]);
  await write("# 章\n\n本文\n");
  await page.select("#theme", "gallery:red");
  assert.equal(await convert(), "変換しました。");
  const heading = () => page.$$eval("#stage .cell", (cells) => cells.map((c) => [(c as HTMLElement).innerText, (c as HTMLElement).style.background] as const).find(([text]) => text === "1. 章")?.[1]);
  await page.click("#tabs button:last-child");
  assert.equal(await heading(), "rgb(255, 238, 238)");
  await page.goto(`${origin}/masugrid/?theme=red`);
  await page.waitForFunction(() => document.getElementById("message")!.textContent === "変換しました。");
  assert.equal(await page.$eval("#theme", (e) => (e as HTMLSelectElement).value), "gallery:red");
  assert.deepEqual({ outside, errors }, { outside: [], errors: [] });

  // Excel テンプレートの付いたテーマは、表紙と枠ごと使い、Studio にも渡す
  await write("---\ntitle: 枠の題\nvariables: { project_code: P-1 }\n---\n\n# 章\n\n本文\n");
  await page.select("#theme", "gallery:book");
  assert.equal(await convert(), "変換しました。");
  await page.click("#tabs button:first-child");
  assert.ok(await page.$eval("#stage", (e) => e.querySelectorAll("img").length === 1 && e.textContent!.includes("P-1")));

  // Studio には原稿とテーマをこのタブの中だけで渡し、戻ると原稿とテーマが残っている
  studio = "<!doctype html><title>Studio</title><link rel=icon href=data:,>";
  const manuscript = "---\ntitle: 題\n---\n\n# 章\n\n渡す本文\n";
  await write(manuscript);
  await page.select("#theme", "gallery:red");
  const offered = () => page.$eval("#to-studio", (e) => (e as HTMLElement).checkVisibility());
  assert.equal(await offered(), true);
  await page.focus("#studio");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.title === "Studio");
  assert.equal(page.url(), `${origin}/masugrid-studio/#from=playground`);
  const handed = JSON.parse((await page.evaluate(() => sessionStorage.getItem("masugrid-handoff")))!) as Record<string, string>;
  assert.deepEqual([handed.version, handed.text, handed.name, JSON.parse(handed.theme!).headings.h1.color, handed.notes], [1, manuscript, "赤い見出し", "C00000", []]);
  await page.goBack({ waitUntil: "networkidle0" });
  assert.deepEqual(await page.evaluate(() => [(document.getElementById("source") as HTMLTextAreaElement).value, (document.getElementById("theme") as HTMLSelectElement).value, history.state]), [manuscript, "gallery:red", null]);
  outside.length = 0; // Studio のページを開いた分

  // 英語のページは、同じプログラムで英語の言葉を出し、英語のサンプルを変換する
  const japanese = () => page.evaluate(() => {
    const found: string[] = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement!.closest(".top-lang, #write, #theme optgroup, script")) found.push(node.textContent!);
    for (const e of document.querySelectorAll("[aria-label], [title], [alt], [placeholder], [label]")) for (const name of ["aria-label", "title", "alt", "placeholder", "label"]) found.push(e.getAttribute(name) ?? "");
    return found.filter((text) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(text));
  });
  await page.goto(`${origin}/masugrid/en/`, { waitUntil: "networkidle0" });
  assert.deepEqual(await options(), ["赤い見出し", "消えたテーマ", "枠のテーマ"]);
  assert.equal(await convert(), "Converted.");
  assert.deepEqual(await names(), ["Download Equipment Lending System.xlsx", "Equipment Lending System.xlsx"]);
  assert.deepEqual(await page.$$eval("#tabs button", (list) => list.slice(0, 4).map((e) => e.textContent)), ["Cover", "Revision history", "Contents", "1.Introduction"]);
  assert.deepEqual(await japanese(), []);
  await page.click("#sample-customer");
  await page.waitForFunction(() => document.querySelectorAll("#files li").length === 4);
  assert.equal(await convert(), "Converted.");
  assert.deepEqual(await japanese(), []);
  await write(" ");
  await page.click("#convert");
  assert.equal(await page.$eval("#message", (e) => e.textContent), "The document is empty. Paste some Markdown or open a file.");
  await write("# Chapter\n\n![Screen](img/b.png)\n");
  assert.match((await convert())!, /b\.png.*Use “Open files” to add this file too\.$/s);
  await page.select("#theme", "standard");
  await write("# Chapter\n\nText\n");
  assert.equal(await convert(), "Converted.");
  await page.focus("#studio");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.title === "Studio");
  assert.equal(page.url(), `${origin}/masugrid-studio/#from=playground`);
  await page.goto(`${origin}/masugrid/`, { waitUntil: "networkidle0" });
  outside.length = 0;

  // ギャラリーを読めないときは、その分だけが使えない
  await page.select("#theme", "gallery:gone");
  assert.match((await convert())!, /^ギャラリーのテーマを読み込めません/);
  assert.equal(await offered(), false); // 変換した Excel があるときだけ、Studio を案内する
  gallery["index.json"] = undefined;
  await page.goto(`${origin}/masugrid/`, { waitUntil: "networkidle0" });
  assert.deepEqual(await options(), []);
  assert.equal(await convert(), "変換しました。");
  await page.goto(`${origin}/masugrid/?theme=red`, { waitUntil: "networkidle0" });
  assert.match((await page.$eval("#message", (e) => e.textContent))!, /^選んだテーマをギャラリーから読み込めません/);
  assert.deepEqual(outside, []);
});
