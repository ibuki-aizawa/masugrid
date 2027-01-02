import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SpecError, VERSION, VersionError } from "../src/index.ts";
import { fits } from "../src/version.ts";
import { run } from "./helper.ts";

const theme = { footer: { left: "{{project_code}}|{{ system-name }}", right: "{{version}} {{page}}" } };
const footer = async (front: string, over: object = theme) => {
  const r = await run(`---\n${front}\n---\n\n# 章\n\nx\n`, { theme: over });
  const xml = r.xml("xl/worksheets/sheet3.xml");
  return { warnings: r.warnings, text: /<oddFooter>(.*?)<\/oddFooter>/s.exec(xml)?.[1] ?? "" };
};
const OLD = "を差し込みに使うのは非推奨で、次のメジャーバージョンで使えなくなります。variables の中に移してください";

test("variables の値を、ヘッダーとフッターに差し込む。値は書いたとおりの文字のまま", async () => {
  const r = await footer("title: 甲\nversion: 1.10\nvariables:\n  project_code: 0042\n  system-name: A&B");
  assert.deepEqual(r.warnings, []);
  assert.match(r.text, /0042\|A&amp;&amp;B/);
  assert.match(r.text, /1\.10 &amp;P/);
});
test("variables の外に書いた項目は、差し込みに使ったときだけ、まとめて1つの注意を出す", async () => {
  const r = await footer("title: 甲\nproject_code: PJ-1\nsystem-name: 乙\ntags: x\nlayout: post");
  assert.match(r.text, /PJ-1\|乙/);
  assert.deepEqual(r.warnings, [`front matter の直下に書いた project_code、system-name ${OLD}`]);
  // ほかのツールのための項目があるだけの原稿には、何も言わない
  const other = await footer("title: 甲\ndate: 2027-01-02\ntheme: standard\ntags: [a]\nlayout: post\nslug: kou", { footer: { left: "{{title}} {{date}} {{theme}}" } });
  assert.deepEqual(other.warnings, []);
});
test("同じ名前が両方にあれば、variables の値を使う", async () => {
  const r = await footer("project_code: 外\nvariables: { project_code: 中, system-name: 乙 }");
  assert.match(r.text, /中\|乙/);
  assert.deepEqual(r.warnings, []);
});
test("決まった項目を variables に書いても使わず、注意を出す。文字ではない値は空にする", async () => {
  const r = await footer("title: 甲\nvariables:\n  version: 77\n  project_code: [a, b]\n  system-name: 乙");
  assert.doesNotMatch(r.text, /77/);
  assert.deepEqual(r.warnings, [
    "{{project_code}} に入れる文字が front matter の variables にありません。空にしました",
    "front matter の variables に書いた version は使いません。variables の外に書いてください",
  ]);
  for (const v of ["variables:", "variables: x", "variables: [a]"]) assert.equal((await footer(`title: 甲\n${v}`, {})).warnings.length, 0, v);
});

test("版は、書いた桁までを比べる", () => {
  for (const [wanted, version, ok] of [
    ["0.4", "0.4.0", true], ["0.4", "0.4.12", true], ["0.4", "0.5.0", false], ["0.4", "0.40.0", false], ["0.40", "0.4.0", false], ["0.4.1", "0.4.1", true], ["0.4.1", "0.4.2", false],
    ["0.4.1", "0.4.10", false], ["0", "0.9.9", true], ["1", "1.8.0", true], ["1", "10.0.0", false], ["1.2", "1.3.0", false], ["0.5", "0.5.0-rc.1", true],
  ] as const) assert.equal(fits(wanted, version), ok, `${wanted} と ${version}`);
});
test("動いている版と src/version.ts は、package.json の版と同じ", async () => {
  assert.equal(VERSION, JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version);
});
test("npm version で、src/version.ts の版も変わる", async () => {
  const dir = await mkdtemp(join(tmpdir(), "version-")), root = new URL("..", import.meta.url);
  for (const d of ["src", "scripts"]) await mkdir(join(dir, d));
  for (const f of ["src/version.ts", "scripts/version.ts"]) await cp(new URL(f, root), join(dir, f));
  await writeFile(join(dir, "package.json"), '{ "version": "1.2.3", "type": "module" }');
  await new Promise<void>((done, fail) => execFile(process.execPath, [join(dir, "scripts/version.ts")], (e) => (e ? fail(e) : done())));
  assert.match(await readFile(join(dir, "src/version.ts"), "utf8"), /VERSION = "1\.2\.3";/);
});

const now = VERSION.split(".").slice(0, 2).join(".");
test("masugrid の版が合えば、何も言わずに変換する", async () => {
  for (const v of [now, `"${now}"`, VERSION, "", "''"]) assert.deepEqual((await run(`---\nmasugrid: ${v}\n---\n\n# 章\n\nx\n`)).warnings, [], v);
});
test("masugrid の版が合わなければ、本文やテーマの誤りより先に止め、その版での変換のしかたを伝える", async () => {
  const md = '---\nmasugrid: "99.1"\ntheme: nai.yaml\n---\n\n<section class="x">\n\n# 章\n';
  await assert.rejects(run(md), (e) => {
    assert.ok(e instanceof VersionError && e instanceof SpecError);
    assert.equal(e.message, `この原稿は Masugrid 99.1 向けです(いま動いているのは ${VERSION})。\nnpx masugrid@99.1 を使うと、99.1 で変換できます。${VERSION} で変換するには、front matter の masugrid を "${now}" に変えてください`);
    return true;
  });
});
test("版を選べない画面では、注意を出して変換を続ける", async () => {
  const r = await run('---\nmasugrid: "99.1"\n---\n\n# 章\n\nx\n', { versionMismatch: "warn" });
  assert.deepEqual(r.warnings, [`この原稿は Masugrid 99.1 向けです(いま動いているのは ${VERSION})。見た目が変わっていないか確かめてください。npx masugrid@99.1 を使うと、99.1 で変換できます`]);
  assert.ok(r.names.includes("1.章"));
});
test("masugrid の値を読めなければ、止めるか、注意を出す", async () => {
  for (const [v, shown] of [["^0.4", ": ^0.4"], ["'>=0.4'", ": >=0.4"], ["v0.4", ": v0.4"], ["latest", ": latest"], ["0.4.x", ": 0.4.x"], ["1.2.3.4", ": 1.2.3.4"], ["[0.4]", ""]] as const) {
    const md = `---\nmasugrid: ${v}\n---\n\n# 章\n\nx\n`, why = `front matter の masugrid を読めません${shown}。"0.4" や "0.4.1" のように、数字と点だけで書いてください`;
    await assert.rejects(run(md), { message: why });
    assert.deepEqual((await run(md, { versionMismatch: "warn" })).warnings, [why]);
  }
});
