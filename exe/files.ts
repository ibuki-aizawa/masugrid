// 実行ファイルでは import-meta-resolve の代わりに使う。mermaid-cli がページに読み込ませるファイルを、
// 図を描くときだけ一時フォルダーに出し、終わったら消す。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import pack from "./dist/pack.txt" with { type: "text" };

const root = mkdtempSync(join(tmpdir(), "masugrid-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const data = gunzipSync(Buffer.from(pack, "base64"));
let at = 4 + data.readUInt32LE(0);
for (const [name, size] of JSON.parse(data.toString("utf8", 4, at)) as [string, number][]) {
  const to = join(root, name);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, data.subarray(at, at += size));
}

/** mermaid-cli の __dirname の代わり */
export const cliDir = join(root, "@mermaid-js/mermaid-cli/src/");
/** パッケージの名前だけのときは、その dist の中のファイルを返す(mermaid-cli は、置いてあるフォルダーだけを使う) */
export const resolve = (name: string): string =>
  pathToFileURL(name.startsWith("./") ? join(cliDir, name) : join(root, /^(@[^/]+\/)?[^/]+$/.test(name) ? `${name}/dist/index` : name)).href;
