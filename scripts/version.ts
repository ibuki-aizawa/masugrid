// npm version が package.json の版を変えた後、コミットの前に呼ばれる。src/version.ts の版もそろえる。
import { readFile, writeFile } from "node:fs/promises";

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const { version } = JSON.parse(await readFile(at("package.json"), "utf8")) as { version: string };
const before = await readFile(at("src/version.ts"), "utf8"), line = /(export const VERSION = ").*(";)/;
if (!line.test(before)) throw new Error("src/version.ts に VERSION の行がありません");
await writeFile(at("src/version.ts"), before.replace(line, `$1${version}$2`));
