import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertFile } from "../src/node.ts";
import { PNG } from "./helper.ts";

const main = fileURLToPath(new URL("../action/main.ts", import.meta.url));
const customer = fileURLToPath(new URL("fixtures/customer.xlsx", import.meta.url));

/** 外側に secret.*、中の repo に files を置く */
async function workspace(files: Record<string, string | Uint8Array>) {
  const outside = await mkdtemp(join(tmpdir(), "action-"));
  const root = join(outside, "repo");
  await mkdir(root);
  await writeFile(join(outside, "secret.png"), PNG);
  await writeFile(join(outside, "secret.yaml"), "himitsu: aikotoba\n");
  await cp(customer, join(outside, "secret.xlsx"));
  for (const [name, data] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), data);
  }
  return { outside, root };
}
async function act(root: string, inputs: Record<string, string>) {
  const output = join(await mkdtemp(join(tmpdir(), "output-")), "o");
  await writeFile(output, "");
  const { code, out } = await new Promise<{ code: number; out: string }>((done) => execFile(process.execPath, [main], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_WORKSPACE: root, GITHUB_OUTPUT: output, ...inputs },
  }, (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr })));
  const [, , body] = (await readFile(output, "utf8")).match(/^files<<(.+)\n([\s\S]*?)\n?\1\n$/)!;
  return { code, out, made: body!.split("\n").filter(Boolean) };
}

test("action は、フォルダー分けを保って Excel を作り、場所を出力に入れる", async () => {
  const { root } = await workspace({ "docs/a.md": "# 章\n\nx", "docs/b/a.md": "# 章\n\nx", "docs/memo.txt": "x", "docs/node_modules/x/README.md": "# x", "t.yaml": "extends: mono\n" });
  const r = await act(root, { MASUGRID_FILES: "docs/**/*\n\n docs/a.md ", MASUGRID_THEME: "t.yaml" });
  assert.deepEqual([r.code, r.made], [0, ["masugrid-out/docs/a.xlsx", "masugrid-out/docs/b/a.xlsx"]], r.out);
  assert.equal((await readFile(join(root, r.made[1]!))).subarray(0, 2).toString(), "PK");
});
test("action は、1つ失敗しても残りを変換し、最後に失敗で終わる", async () => {
  const { root } = await workspace({ "a,b.md": "# 章\n\n![x](nai%0A::error::x.png)\n", "b.md": "# 章\n\n<b>x</b>\n" });
  const r = await act(root, { MASUGRID_FILES: "*.md", MASUGRID_OUTPUT: "out" });
  assert.deepEqual([r.code, r.made], [1, ["out/b.xlsx"]]);
  assert.match(r.out, /^::error file=a%2Cb\.md,line=3::3 行目の画像を読めません: nai%250A/m);
  assert.match(r.out, /^::warning file=b\.md,line=3::/m);
});
test("action は、版が合わない原稿だけを失敗にし、版の決め方も伝える", async () => {
  const { root } = await workspace({ "a.md": '---\nmasugrid: "99.1"\n---\n\n# 章\n', "b.md": "# 章\n\nx\n" });
  const r = await act(root, { MASUGRID_FILES: "*.md" });
  assert.deepEqual([r.code, r.made], [1, ["masugrid-out/b.xlsx"]]);
  assert.match(r.out, /^::error file=a\.md::この原稿は Masugrid 99\.1 向けです.*npx masugrid@99\.1 .*v99\.1\.0 のようなタグ/m);
});
test("action は、英語の原稿には英語で伝え、原稿を読む前のエラーは両方の言語で伝える", async () => {
  const { root } = await workspace({ "a.md": "# A\n\n![x](nai.png)\n", "b.md": '# A\n\n<img src="a">\n', "c.md": '---\nmasugrid: "99.1"\n---\n\n# A\n' });
  const r = await act(root, { MASUGRID_FILES: "*.md" });
  assert.match(r.out, /^::error file=a\.md,line=3::Line 3: can't read the image: nai\.png/m);
  assert.match(r.out, /^::warning file=b\.md,line=3::Line 3: HTML was ignored/m);
  assert.match(r.out, /^::error file=c\.md::.*99\.1.*such as v99\.1\.0 after the @/m);
  assert.match((await act(root, { MASUGRID_FILES: "nai/*.md" })).out, /^::error::files に当てはまる.*%0ANo Markdown matches files: nai/m);
});
test("action は、当てはまる Markdown がなければ失敗する", async () => {
  const { root } = await workspace({ "a.md": "# 章" });
  for (const files of ["", "docs/*.md", "a.md\ndocs/*.md"]) {
    const r = await act(root, { MASUGRID_FILES: files });
    assert.deepEqual([r.code, r.made], [1, []]);
    assert.match(r.out, /^::error::files に/m);
  }
});
test("action は、リポジトリの外のファイルを読まない", async () => {
  const { outside, root } = await workspace({
    "image.md": "# 章\n\n![x](../secret.png)\n",
    "absolute.md": "", "link.md": "# 章\n\n![x](link.png)\n",
    "theme.md": "---\ntheme: ../secret.yaml\n---\n# 章\n",
    "extends.md": "---\ntheme: e.yaml\n---\n# 章\n", "e.yaml": "extends: ../secret.yaml\n",
    "template.md": "---\ntheme: x.yaml\n---\n# 章\n", "x.yaml": "excelTemplate: ../secret.xlsx\n",
    "ok/ok.md": "# 章\n\n![x](../in.png)\n", "in.png": PNG,
  });
  await writeFile(join(root, "absolute.md"), `# 章\n\n![x](${join(outside, "secret.png")})\n`);
  await writeFile(join(outside, "secret.md"), "# himitsu\n");
  await symlink(join(outside, "secret.png"), join(root, "link.png"));
  await symlink(join(outside, "secret.md"), join(root, "source.md"));
  const r = await act(root, { MASUGRID_FILES: "**/*.md\n../secret.md" });
  assert.deepEqual([r.code, r.made], [1, ["masugrid-out/ok/ok.xlsx"]], r.out);
  assert.equal(r.out.match(/使ってよいフォルダーの外/g)?.length, 8, r.out);
  assert.doesNotMatch(r.out, /aikotoba/);
  assert.equal((await act(root, { MASUGRID_FILES: "ok/*.md", MASUGRID_THEME: "../secret.yaml" })).code, 1);
});
test("action は、リポジトリの外に書かない", async () => {
  const { outside, root } = await workspace({ "a.md": "# 章\n\nx" });
  await mkdir(join(outside, "other"));
  await symlink(join(outside, "other"), join(root, "link"));
  for (const out of ["../other", "link", "link/deep"]) assert.equal((await act(root, { MASUGRID_FILES: "a.md", MASUGRID_OUTPUT: out })).code, 1);
  assert.deepEqual([existsSync(join(outside, "other/a.xlsx")), existsSync(join(outside, "other/deep"))], [false, false]);
});
test("rootDir を渡さなければ、これまでどおり原稿の外のファイルも読める", async () => {
  const { root } = await workspace({});
  const md = "---\ntheme:\n  excelTemplate: ../secret.xlsx\n---\n# 章\n\n![x](../secret.png)\n";
  assert.ok((await convertFile(md, { baseDir: root })).length);
  await assert.rejects(convertFile(md, { baseDir: root, rootDir: root }), /使ってよいフォルダーの外/);
});
