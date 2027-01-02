import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const cli = new URL("../src/cli.ts", import.meta.url).pathname;
const exec = (...args: string[]) => execIn({}, ...args);
/** lang は PC の言語 */
const execIn = ({ lang }: { lang?: string }, ...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) =>
  execFile(process.execPath, [cli, ...args], { env: lang ? { ...process.env, LC_ALL: lang, LANG: lang } : process.env }, (e, out, err) => done({ code: e ? Number(e.code) : 0, out, err })));

test("入力と同じ場所に xlsx を作り、テーマは今いる場所から探す", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec-"));
  const md = join(dir, "a.md");
  await writeFile(md, "# 章\n\nx");
  await writeFile(join(dir, "t.yaml"), "extends: mono\n");
  const r = await exec(md, "-t", join(dir, "t.yaml"));
  assert.deepEqual([r.code, r.out.trim(), r.err], [0, join(dir, "a.xlsx"), ""]);
  assert.equal((await readFile(join(dir, "a.xlsx"))).subarray(0, 2).toString(), "PK");
});
test("誤りは、説明だけを出して 1 で終わる", async () => {
  for (const args of [[], ["nai.md"], ["--nai"]]) {
    const r = await exec(...args);
    assert.equal(r.code, 1);
    assert.doesNotMatch(r.err, /\n\s+at /);
  }
});
test("PC が日本語なら、いつも日本語で知らせる。ほかの言語の PC では、使い方は英語になり、注意とエラーは原稿に合わせる", async () => {
  const [ja, en] = ["ja_JP.UTF-8", "en_US.UTF-8"];
  assert.match((await execIn({ lang: ja }, "-h")).out, /^使い方: masugrid/);
  assert.match((await execIn({ lang: en }, "-h")).out, /^Usage: masugrid/);
  assert.match((await execIn({ lang: en })).err, /^Usage: masugrid/);
  assert.match((await execIn({ lang: en }, "a.xlsx", "-o", "a.xlsx")).err, /^The input and output are the same file/);
  const dir = await mkdtemp(join(tmpdir(), "spec-"));
  const file = async (name: string, text: string) => { await writeFile(join(dir, name), text); return join(dir, name); };
  const [english, japanese] = [await file("e.md", '# A\n\n<img src="a">\n'), await file("j.md", '# 章\n\n<img src="a">\n')];
  assert.match((await execIn({ lang: en }, english)).err, /^Warning: Line 3: HTML was ignored/);
  assert.match((await execIn({ lang: en }, japanese)).err, /^注意: 3 行目: HTML は無視しました/);
  assert.match((await execIn({ lang: ja }, english)).err, /^注意: 3 行目: HTML は無視しました/);
});
test("原稿の masugrid の版が合わなければ、Excel を作らずに 1 で終わる", async () => {
  const md = join(await mkdtemp(join(tmpdir(), "spec-")), "a.md");
  await writeFile(md, '---\nmasugrid: "99.1"\n---\n\n# 章\n\nx');
  const r = await exec(md);
  assert.deepEqual([r.code, r.out], [1, ""]);
  assert.match(r.err, /^この原稿は Masugrid 99\.1 向けです.*\nnpx masugrid@99\.1 を使うと/);
  await assert.rejects(readFile(md.replace(".md", ".xlsx")), { code: "ENOENT" });
});
test("Mermaid の書き間違いは、行番号つきで止まる", { skip: !process.env.TEST_BROWSER && "TEST_BROWSER=1 のときだけ、本物のブラウザーで試す" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec-"));
  await writeFile(join(dir, "a.md"), "# 章\n\n```mermaid\nflowchart LR\n A --> \n```\n");
  const r = await exec(join(dir, "a.md"), "--no-sandbox");
  assert.equal(r.code, 1);
  assert.match(r.err, /3 行目の Mermaid/);
});
