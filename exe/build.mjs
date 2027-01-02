// Node.js なしで動く実行ファイルを exe/dist に作る。bun exe/build.mjs で、動かしている OS 向けのものができる。
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const modules = join(root, "node_modules");
const { version, description } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
await mkdir(join(root, "exe/dist"), { recursive: true });

// ---- mermaid-cli がページに読み込ませるファイル。実行ファイルの中からは読めないので、files.ts が一時フォルダーに出す
const walk = async (path) => (await stat(join(modules, path))).isDirectory()
  ? (await Promise.all((await readdir(join(modules, path))).sort().map((f) => walk(`${path}/${f}`)))).flat() : [path];
const font = "@fontsource/open-sans";
const files = (await Promise.all([
  "@mermaid-js/mermaid-cli/dist/index.html", "@mermaid-js/mermaid-cli/src/browser",
  ...(await Promise.all(["mermaid", "@mermaid-js/mermaid-zenuml", "@mermaid-js/layout-tidy-tree"].map((m) => walk(`${m}/dist`)))).flat()
    .filter((f) => /\.esm\.mjs$|\/chunks\/[^/]*\.esm\//.test(f)),
  "@fortawesome/fontawesome-free/css", "@fortawesome/fontawesome-free/webfonts", "@fontsource-variable/recursive/index.css", "@fontsource-variable/recursive/files",
  `${font}/400.css`, `${font}/400-italic.css`, ...(await walk(`${font}/files`)).filter((f) => f.includes("-400-")), "katex/dist/katex.css", "katex/dist/fonts",
].map(walk))).flat().filter((f) => !f.endsWith(".map") && !f.includes(".spec."));
const data = await Promise.all(files.map((f) => readFile(join(modules, f))));
const list = Buffer.from(JSON.stringify(files.map((f, i) => [f, data[i].length])));
const length = Buffer.alloc(4);
length.writeUInt32LE(list.length);
await writeFile(join(root, "exe/dist/pack.txt"), gzipSync(Buffer.concat([length, list, ...data]), { level: 9 }).toString("base64"));

// ---- 実行ファイル
const windows = process.platform === "win32";
const outfile = join(root, "exe/dist", windows ? "masugrid.exe" : "masugrid");
const result = await Bun.build({
  entrypoints: [join(root, "src/cli.ts")], target: "bun",
  compile: { outfile, aot: !process.env.NO_AOT, ...(windows && { windows: { title: "Masugrid", publisher: "Ibuki Aizawa", version: `${version}.0`, description } }) },
  plugins: [{
    name: "masugrid",
    setup(b) {
      b.onResolve({ filter: /^puppeteer$/ }, () => ({ path: join(root, "exe/browser.ts") }));
      b.onResolve({ filter: /^puppeteer-core$/ }, () => ({ path: join(modules, "puppeteer-core/lib/puppeteer/puppeteer-core.js") }));
      b.onResolve({ filter: /^import-meta-resolve$/ }, () => ({ path: join(root, "exe/files.ts") }));
      b.onLoad({ filter: /mermaid-cli[\\/]src[\\/]index\.js$/ }, async ({ path }) => {
        const before = await readFile(path, "utf8");
        const contents = before.replace('const __dirname = url.fileURLToPath(new url.URL(".", import.meta.url));', 'import { cliDir as __dirname } from "import-meta-resolve";');
        if (contents === before) throw new Error("mermaid-cli の書き方が変わりました。exe/build.mjs の置き換えを直してください");
        return { loader: "js", contents };
      });
      // 実行ファイルの中に package.json はないので、版と名前を埋め込む
      b.onLoad({ filter: /[\\/]src[\\/]cli\.ts$/ }, async ({ path }) => {
        const before = await readFile(path, "utf8");
        const contents = before.replace(/const pkg = .*/, `const pkg = ${JSON.stringify({ version, bin: { masugrid: "" } })};`);
        if (contents === before) throw new Error("src/cli.ts の書き方が変わりました。exe/build.mjs の置き換えを直してください");
        return { loader: "ts", contents };
      });
    },
  }],
});
if (!result.success) throw new AggregateError(result.logs, "実行ファイルを作れませんでした");
console.log(`${outfile}: ${((await stat(outfile)).size / 1024 / 1024).toFixed(0)} MB、図の部品 ${files.length} 個`);
