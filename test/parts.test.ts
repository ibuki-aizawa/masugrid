// テーマの cover.parts と frames。Excel の雛形を使わずに、表紙とページ枠を YAML で作る。
import assert from "node:assert/strict";
import { test } from "node:test";
import { unzlibSync } from "fflate";
import { circle, draw, path, type Point } from "../src/figure.ts";
import { resolveTheme, type TemplateSheet } from "../src/index.ts";
import { find, run, texts } from "./helper.ts";

const MD = "---\ntitle: 架空 & システム\nversion: 1.10\n---\n\n# はじめに\n\n本文\n";
const yaml = (theme: string, md = MD) => run(md, { theme: "t.yaml", files: { "t.yaml": theme } });
const cover = async (parts: string) => (await yaml(`cover:\n  size: [40, 57]\n  parts:\n${parts.replace(/^/gm, "    ")}`)).sheet("表紙");
const at = (s: TemplateSheet, r: number, c: number) => s.cells.get(`${r},${c}`)?.style;

test("表紙の部品を、書いた範囲に置き、差し込みを埋める", async () => {
  const s = await cover(`- { box: [1, 4, 38, 2], text: "{{title}}", size: 16, bold: true, align: center }
- { box: [3, 10, 2, 20], text: 縦, vertical: true }
- { box: [5, 40, 4, 3], label: 版, text: "{{version}}", line: thin, lineColor: FF0000 }`);
  assert.deepEqual([s.colPx.length, s.rowPx.length, s.gridlines], [40, 57, true]);
  const title = find(s, "架空 & システム");
  assert.deepEqual([title.at, title.style.font?.size, title.style.font?.bold, title.style.h], [[4, 1], 16, true, "center"]);
  assert.ok(s.merges.some((m) => m.row === 4 && m.col === 1 && m.rows === 2 && m.cols === 38));
  assert.equal(find(s, "縦").style.rotation, 255);
  assert.deepEqual([find(s, "版").at, find(s, "1.10").at], [[40, 5], [41, 5]]);
  assert.equal(at(s, 40, 5)?.border?.top?.line, "thin");
  assert.equal(at(s, 42, 8)?.border?.bottom?.line, "thin");
  assert.equal(at(s, 41, 5)?.border?.top, undefined);
});
test("並べた文字は、数や true に見えても、書いたまま1つずつ置く", async () => {
  const s = await cover(`- { box: [2, 1, 8, 1], step: [8, 0], text: [1, 002, true], line: thin, edges: [inner] }
- { box: [0, 10, 2, 2], repeat: [3, 2], fill: 00FF00 }`);
  assert.deepEqual(texts(s).map((t) => [t.text, t.at[1]]), [["1", 2], ["002", 10], ["true", 18]]);
  assert.deepEqual([2, 10, 18].map((c) => at(s, 1, c)?.border?.left?.line), [undefined, "thin", "thin"]);
  assert.deepEqual([at(s, 13, 5)?.fill, at(s, 14, 5)?.fill, at(s, 13, 6)?.fill], ["00FF00", undefined, undefined]);
});
test("塗りは下の線を隠し、ドット絵は範囲いっぱいに広げる", async () => {
  const s = await cover(`- { box: [0, 0, 4, 4], repeat: [3, 3], line: hair }
- { box: [2, 2, 8, 8], fill: FFFFFF }
- box: [20, 20, 6, 4]
  color: 2F7D4F
  dots: |
    #.#
    .#`);
  assert.equal(at(s, 4, 4)?.border?.left, undefined);
  assert.equal(at(s, 0, 4)?.border?.left?.line, "hair");
  const on = (r: number, c: number) => at(s, r, c)?.fill === "2F7D4F";
  assert.deepEqual([on(20, 20), on(21, 21), on(20, 22), on(20, 25), on(22, 22), on(22, 20)], [true, true, false, true, true, false]);
});
test("線と丸は画像にして、書いた位置に貼る", async () => {
  const s = await cover(`- { path: [[40, 22.5], [2.5, 22.5], [2.5, 57]], width: 20, round: 4, color: F5B301 }
- { circle: [2.5, 30, 0.75], step: [0, 5], count: 3, fill: FFFFFF }`);
  assert.deepEqual(s.pictures.map((p) => [p.row, p.col, p.offsetX, p.offsetY]), [[22, 2, 0, 0], [29, 1, 15, 5], [34, 1, 15, 5], [39, 1, 15, 5]]);
  assert.deepEqual([s.pictures[1]!.width, s.pictures[1]!.height], [30, 30]);
});
test("線の画像は、角の内側と外側を丸め、書いた太さで塗る", () => {
  const points: Point[] = [[200, 50], [50, 50], [50, 200]];
  const pixels = (d: { data: Uint8Array; width: number }) => {
    const view = new DataView(d.data.buffer, d.data.byteOffset), w = view.getUint32(16), n = d.data[25] === 3 ? 1 : 4;
    let i = 8; const idat: Uint8Array[] = [];
    while (i < d.data.length) { const size = view.getUint32(i); if (String.fromCharCode(...d.data.subarray(i + 4, i + 8)) === "IDAT") idat.push(d.data.subarray(i + 8, i + 8 + size)); i += size + 12; }
    const raw = unzlibSync(idat[0]!), k = w / d.width;
    return (x: number, y: number) => raw[Math.floor(y * k) * (w * n + 1) + 1 + Math.floor(x * k) * n + n - 1]!;
  };
  for (const order of [points, [...points].reverse()]) {
    const d = draw(path(order, 20, 40, "F5B301"), { width: 300, height: 300 }), alpha = pixels(d);
    assert.deepEqual([d.x, d.y, d.width, d.height], [40, 40, 160, 160]);
    // 左上の角は空き、線の中心は塗られ、内側の角も丸い
    assert.deepEqual([alpha(2, 2), alpha(100, 10), alpha(10, 100), alpha(100, 25), alpha(21.7, 21.7), alpha(40, 40)], [0, 255, 255, 0, 255, 0]);
  }
  const ring = pixels(draw(circle(50, 50, 20, 4, "000000"), { width: 300, height: 300 }));
  assert.deepEqual([ring(20, 20), ring(2, 20), ring(20, 38), ring(1, 1)], [0, 255, 255, 0]);
});

const FRAME = `frames:
  default:
    body: [1, 3, 38]
    line: double
    edges: [right]
    parts:
      - { box: [0, 0, 20, 1], text: "{{sheet}}" }
  控え:
    body: [0, 1, 40]
    parts:
      - { box: [0, 0, 20, 1], text: 控えの枠 }
`;
test("ページ枠を印刷のたびに繰り返し、まわりの線を用紙の下端まで引く。ヘッダーとフッターはテーマのまま", async () => {
  const r = await yaml(FRAME, `${MD}\n${"段落\n\n".repeat(80)}`);
  assert.match(r.xml("xl/workbook.xml"), /Print_Titles" localSheetId="\d">'1\.はじめに'!\$1:\$3</);
  const s = r.sheet("1.はじめに"), last = s.rowPx.length - 1;
  assert.equal(find(s, "1.はじめに").at[0], 0);
  assert.deepEqual([at(s, 0, 39)?.border?.right?.line, at(s, last, 39)?.border?.right?.line, at(s, last, 0)?.border?.left], ["double", "double", undefined]);
  assert.match(s.footer!, /&P/);
  assert.ok(!texts(s).some((c) => c.text.includes("{{")));
});
test("セクションの frame に、frames の名前を書ける。ない名前は、使える名前を出して止まる", async () => {
  const md = `${MD}\n<section class="memo">\n\n# 控え\n\nx\n\n</section>\n`;
  const r = await yaml(`${FRAME}sections:\n  memo: { frame: 控え }\n`, md);
  find(r.sheet(r.names.at(-1)!), "控えの枠");
  await assert.rejects(yaml(`${FRAME}sections:\n  memo: { frame: なし }\n`, md), /「なし」という名前の枠.*「default」、「控え」/s);
});
test("雛形と両方を書いたら、YAML で書いたほうを使い、書いていないほうは雛形のまま", async () => {
  const size = "cover:\n  size: [40, 57]\n  parts:\n    - { box: [0, 0, 9, 1], text: YAML の表紙 }\n";
  const a = await yaml(`excelTemplate: customer.xlsx\n${size}`);
  find(a.sheet("表紙"), "YAML の表紙");
  assert.match(a.sheet("1.はじめに").footer!, /&P \/ &N/);
  const b = await yaml(`excelTemplate: customer.xlsx\n${FRAME}`);
  assert.equal(b.sheet("表紙").pictures.length, 1);
  assert.equal(at(b.sheet("1.はじめに"), 0, 39)?.border?.right?.line, "double");
  // 引き継いだ表紙は、null で外せる
  const c = await run(MD, { theme: "t.yaml", files: { "base.yaml": size, "t.yaml": "extends: base.yaml\ncover: { parts: null }\n" } });
  assert.ok(!texts(c.sheet("表紙")).some((t) => t.text === "YAML の表紙"));
});
test("部品の書き間違いは、場所と直し方を出して止まる", async () => {
  const bad = (parts: unknown[], more = {}) => resolveTheme({ cover: { size: [40, 57], parts, ...more } }, async () => new Uint8Array());
  const box = [0, 0, 4, 2];
  for (const [part, said] of [
    [{ text: "x" }, /cover\.parts\.0.*どれか1つ/s],
    [{ box, circle: [1, 1, 1] }, /どれか1つ/],
    [{ box, text: "x", round: 1 }, /round.*box と一緒には/s],
    [{ path: [[0, 0], [9, 9]], text: "x" }, /path と一緒には/],
    [{ box }, /text、label、fill、line、dots/],
    [{ box: [38, 0, 4, 1], text: "x" }, /40×57 マスの範囲からはみ出して/],
    [{ box, fill: "FFFFFF", step: [0, 20], count: 4 }, /4個目が、/],
    [{ box, text: ["a", "b"] }, /step: \[横, 縦\]/],
    [{ box, text: ["a", "b"], step: [0, 1] }, /同じ部品の、ほかの文字/],
    [{ box, text: ["a", "b"], label: ["a"], step: [0, 2] }, /数が合いません\(2、1\)/],
    [{ box, edges: ["left"], fill: "FFFFFF" }, /line で書いて/],
    [{ box: [0, 0, 4, 1], label: "a", text: "b" }, /高さを2以上/],
    [{ box, dots: "#####" }, /5×1.*4×2/s],
    [{ path: [[0, 0], [9, 0], [1, 0]] }, /折り返しています/],
    [{ path: [[1, 1], [1, 1]] }, /すぐ前の点と同じ/],
    [{ circle: [0, 1, 1] }, /はみ出して/],
    [{ box: [0, 0, 4], text: "x" }, /\[左, 上, 幅, 高さ\]/],
  ] as const) await assert.rejects(bad([part]), said, JSON.stringify(part));
  await assert.rejects(bad([{ box, text: "a" }, { box, text: "b" }]), /cover\.parts\.1.*1番目の部品の文字と重なって/s);
  await assert.rejects(bad([{ box, text: "a" }], { size: null }), /cover\.size.*\[40, 57\]/s);
  const frame = (f: object) => resolveTheme({ frames: { default: f } }, async () => new Uint8Array());
  await assert.rejects(frame({ body: [1, 3, 40] }), /frames\.default\.body.*40 マスからはみ出して/s);
  await assert.rejects(frame({ body: [0, 3, 10] }), /20 マス以上/);
  await assert.rejects(frame({ body: [0, 1, 40], parts: [{ box, text: "x" }] }), /40×1 マスの範囲/);
  await assert.rejects(frame({ body: [0, 1, 40], edges: ["left"] }), /line で書いて/);
});
