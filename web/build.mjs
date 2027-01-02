// GitHub Pages に置く静的なファイルを web/dist に作る。
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { licenses } from "./licenses.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "web/dist");
await rm(out, { recursive: true, force: true });
for (const dir of ["sample", "en/sample"]) await mkdir(join(out, dir), { recursive: true });

const { metafile } = await build({
  absWorkingDir: root, entryPoints: ["web/main.ts", "web/mode.ts"], outdir: out, chunkNames: "chunks/[name]-[hash]",
  bundle: true, splitting: true, format: "esm", minify: true, target: ["es2023", "safari16.4"], metafile: true, logLevel: "warning",
  legalComments: "none", // 著作権の表示は、下で licenses.txt にまとめる
});

for (const [from, to] of [
  ["web/index.html", "index.html"], ["web/style.css", "style.css"], ["web/og.png", "og.png"], ["docs/standard.png", "standard.png"], ["docs/customer.png", "customer.png"],
  ["examples/spec.md", "sample/spec.md"], ["examples/images/screen.png", "sample/screen.png"],
  ["examples/themes/customer.yaml", "sample/customer.yaml"], ["examples/themes/customer.xlsx", "sample/customer.xlsx"],
  // 英語のページ。プログラムと見た目は日本語のページと同じものを使う
  ...["index.html", "og.png", "standard.png", "customer.png"].map((name) => [`web/en/${name}`, `en/${name}`]),
  ["examples/en/spec.md", "en/sample/spec.md"], ["examples/en/images/screen.png", "en/sample/screen.png"],
  ...["english.yaml", "customer.yaml", "customer.xlsx"].map((name) => [`examples/en/themes/${name}`, `en/sample/${name}`]),
]) await cp(join(root, from), join(out, to));

// 更新したあとに、ブラウザーに残った古い main.js などを新しいページで使わないように、中身から決まる版を付けて読む
for (const [file, base] of [["index.html", ""], ["en/index.html", "../"]]) {
  let html = await readFile(join(out, file), "utf8");
  for (const name of ["mode.js", "style.css", "main.js"]) {
    const version = createHash("sha256").update(await readFile(join(out, name))).digest("hex").slice(0, 10);
    const linked = html.replace(`="${base}${name}"`, `="${base}${name}?v=${version}"`);
    if (linked === html) throw new Error(`${file} が ${name} を読み込んでいません`);
    html = linked;
  }
  await writeFile(join(out, file), html);
}

// まとめて配るライブラリの、著作権表示とライセンス
const { text, count } = await licenses(root, Object.keys(metafile.inputs));
await writeFile(join(out, "licenses.txt"), text);

const size = Object.entries(metafile.outputs).reduce((n, [, o]) => n + o.bytes, 0);
console.log(`${out}: JavaScript ${(size / 1024 / 1024).toFixed(1)} MB、ライブラリ ${count} 個`);
