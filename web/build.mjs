// GitHub Pages に置く静的なファイルを web/dist に作る。
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "web/dist");
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "sample"), { recursive: true });

const { metafile } = await build({
  absWorkingDir: root, entryPoints: ["web/main.ts", "web/mode.ts"], outdir: out, chunkNames: "chunks/[name]-[hash]",
  bundle: true, splitting: true, format: "esm", minify: true, target: ["es2023", "safari16.4"], metafile: true, logLevel: "warning",
  legalComments: "none", // 著作権の表示は、下で licenses.txt にまとめる
});

for (const [from, to] of [
  ["web/index.html", "index.html"], ["web/style.css", "style.css"], ["web/og.png", "og.png"], ["docs/standard.png", "standard.png"], ["docs/customer.png", "customer.png"],
  ["examples/spec.md", "sample/spec.md"], ["examples/images/screen.png", "sample/screen.png"],
  ["examples/themes/customer.yaml", "sample/customer.yaml"], ["examples/themes/customer.xlsx", "sample/customer.xlsx"],
]) await cp(join(root, from), join(out, to));

// 更新したあとに、ブラウザーに残った古い main.js などを新しいページで使わないように、中身から決まる版を付けて読む
let html = await readFile(join(out, "index.html"), "utf8");
for (const name of ["mode.js", "style.css", "main.js"]) {
  const version = createHash("sha256").update(await readFile(join(out, name))).digest("hex").slice(0, 10);
  const linked = html.replace(`="${name}"`, `="${name}?v=${version}"`);
  if (linked === html) throw new Error(`index.html が ${name} を読み込んでいません`);
  html = linked;
}
await writeFile(join(out, "index.html"), html);

// ---- まとめて配るライブラリの、著作権表示とライセンス

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const packages = new Map();
const embedded = new Set();
for (const input of Object.keys(metafile.inputs)) {
  // Mermaid は、ほかのライブラリを中に取り込んだ形で配られている。取り込み元はコメントに残っている
  for (const [, name, version] of (await readFile(join(root, input), "utf8")).matchAll(/node_modules\/\.pnpm\/((?:@[^+/]+\+)?[^@/]+)@(\d[\w.-]*?)(?=[_(/])/g))
    embedded.add(`${name.replace("+", "/")}@${version}`);
  const dir = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
  if (!dir || packages.has(dir)) continue;
  packages.set(dir, JSON.parse(await readFile(join(root, dir, "package.json"), "utf8")));
}
const url = (p) => (typeof p.repository === "string" ? p.repository : p.repository?.url ?? p.homepage ?? "")
  .replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/^(?:github:)?([\w.-]+\/[\w.-]+)$/, "https://github.com/$1").replace(/\.git$/, "");
const sections = [];
for (const [dir, p] of [...packages].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
  const names = (await readdir(join(root, dir))).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f) && !/\.(js|ts)$/i.test(f));
  const texts = await Promise.all(names.map((f) => readFile(join(root, dir, f), "utf8")));
  // 古い書き方の package.json と、package.json に種類がないもの
  const license = p.license ?? p.licenses?.map((l) => l.type).join(" OR ") ?? (/^(?:The )?MIT License/i.test(texts[0] ?? "") ? "MIT" : undefined);
  if (!license) throw new Error(`${p.name} のライセンスが分かりません`);
  if (!names.length) {
    if (license !== "MIT") throw new Error(`${p.name} (${license}) にライセンスの文面がありません`);
    const notice = /^\s*(Copyright .+)$/im.exec(await readFile(join(root, dir, (await readdir(join(root, dir))).find((f) => /^readme/i.test(f))), "utf8"))?.[1];
    if (!notice) throw new Error(`${p.name} の著作権表示が見つかりません`);
    texts.push(`${notice.trim()}\n\n${MIT}`);
  }
  sections.push([
    `${p.name} ${p.version}`, `ライセンス: ${license}`, url(p) && `入手先: ${url(p)}`,
    // EPL-2.0 3.1: 実行できる形で配るときは、ソースの入手方法を伝える
    p.name === "elkjs" && `このライブラリは EPL-2.0 で配布しています。変更は加えていません。\nソースコードは、上の入手先(版 ${p.version})と https://www.npmjs.com/package/elkjs/v/${p.version} から入手できます。`,
    p.name === "dompurify" && "MPL-2.0 と Apache-2.0 のうち、Apache-2.0 を選んで使っています。",
    "", ...texts.map((t) => t.trim()),
  ].filter((x) => x !== false && x !== undefined).join("\n"));
}
// package.json から読めないものは、配布物から写した文面を web/licenses に置いてある
const listed = new Set([...packages.values()].map((p) => `${p.name}@${p.version}`));
for (const id of [...embedded].filter((id) => !listed.has(id)).sort()) {
  sections.push((await readFile(join(root, "web/licenses", `${id}.txt`), "utf8").catch(() => {
    throw new Error(`Mermaid に取り込まれている ${id} のライセンスを web/licenses/${id}.txt に置いてください`);
  })).trim());
}
const own = await readFile(join(root, "LICENSE"), "utf8");
await writeFile(join(out, "licenses.txt"), `\ufeff${[
  `Masugrid\nライセンス: Apache-2.0\n入手先: https://github.com/ibuki-aizawa/masugrid\n\n${own.trim()}`,
  ...sections,
].join(`\n\n${"=".repeat(78)}\n\n`)}\n`);

const size = Object.entries(metafile.outputs).reduce((n, [, o]) => n + o.bytes, 0);
console.log(`${out}: JavaScript ${(size / 1024 / 1024).toFixed(1)} MB、ライブラリ ${sections.length} 個`);
