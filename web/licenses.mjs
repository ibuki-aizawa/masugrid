// まとめて配るライブラリの、著作権表示とライセンスの一覧を作る。変換のページと実行ファイルで使う。
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** inputs は、中に入れたファイルの、root からの相対パス */
export async function licenses(root, inputs) {
  const packages = new Map();
  const embedded = new Set();
  for (const input of inputs) {
    // Mermaid は、ほかのライブラリを中に取り込んだ形で配られている。取り込み元はコメントに残っている
    for (const [, name, version] of (await readFile(join(root, input), "utf8")).matchAll(/node_modules\/\.pnpm\/((?:@[^+/]+\+)?[^@/]+)@(\d[\w.-]*?)(?=[_(/])/g))
      embedded.add(`${name.replace("+", "/")}@${version}`);
    const dir = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
    if (!dir || packages.has(dir)) continue;
    packages.set(dir, JSON.parse(await readFile(join(root, dir, "package.json"), "utf8")));
  }
  const url = (p) => (typeof p.repository === "string" ? p.repository : p.repository?.url ?? p.homepage ?? "")
    .replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/^(?:github:)?([\w.-]+\/[\w.-]+)$/, "https://github.com/$1").replace(/\.git$/, "");
  // package.json から読めないものは、配布物から写した文面を web/licenses に置いてある
  const written = async (id) => (await readFile(join(root, "web/licenses", `${id.replace("/", "+")}.txt`), "utf8").catch(() => {
    throw new Error(`${id} のライセンスを web/licenses/${id.replace("/", "+")}.txt に置いてください`);
  })).trim();
  const sections = [];
  for (const [dir, p] of [...packages].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
    const names = (await readdir(join(root, dir))).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f) && !/\.(js|ts)$/i.test(f));
    const texts = await Promise.all(names.map((f) => readFile(join(root, dir, f), "utf8")));
    // 古い書き方の package.json と、package.json に種類がないもの
    const license = p.license ?? p.licenses?.map((l) => l.type).join(" OR ") ?? (/^(?:The )?MIT License/i.test(texts[0] ?? "") ? "MIT" : undefined);
    if (!license) throw new Error(`${p.name} のライセンスが分かりません`);
    if (!names.length && license === "Apache-2.0") texts.push("文面は、この一覧の先頭にある Masugrid の Apache License 2.0 と同じです。");
    else if (!names.length) {
      if (license !== "MIT") { sections.push(await written(`${p.name}@${p.version}`)); continue; }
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
  const listed = [...packages.values()];
  for (const id of [...embedded].sort()) {
    const [, name, version] = /^(.+)@(.+)$/.exec(id);
    const same = listed.filter((p) => p.name === name);
    if (same.some((p) => p.version === version)) continue;
    // 取り込まれた版と入っている版が少し違うとき。メジャーが同じなら、ライセンスも同じとみなす
    const near = same.find((p) => p.version.split(".")[0] === version.split(".")[0]);
    sections.push(near ? `${name} ${version}\nライセンスと著作権表示は、上の ${name} ${near.version} と同じです。` : await written(id));
  }
  const own = await readFile(join(root, "LICENSE"), "utf8");
  return {
    count: sections.length,
    text: `\ufeff${[
      `Masugrid\nライセンス: Apache-2.0\n入手先: https://github.com/ibuki-aizawa/masugrid\n\n${own.trim()}`,
      ...sections,
    ].join(`\n\n${"=".repeat(78)}\n\n`)}\n`,
  };
}
