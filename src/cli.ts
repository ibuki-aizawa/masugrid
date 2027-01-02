#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { builtinThemes, SpecError } from "./index.ts";
import { convertFile } from "./node.ts";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string; bin: Record<string, string> };
const HELP = `使い方: ${Object.keys(pkg.bin)[0]} <仕様書.md> [-o 出力.xlsx]

  -o, --output <file>   出力先。省略すると、入力と同じ場所に .xlsx で作る
  -t, --theme <theme>   テーマの名前(${Object.keys(builtinThemes).join("、")})か、YAML の場所。原稿の theme より優先する
      --ctrf <file>     テスト結果(CTRF の JSON)の場所。原稿の ctrf より優先する
      --browser <path>  Mermaid の描画に使う Chrome / Edge の場所
      --no-sandbox      ブラウザーのサンドボックスを使わない(コンテナの root で動かすとき)
  -h, --help            この説明
  -v, --version         版

テーマは、原稿の front matter の theme: でも指定できます。`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" }, theme: { type: "string", short: "t" }, ctrf: { type: "string" }, browser: { type: "string" }, "no-sandbox": { type: "boolean" },
      help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) console.log(HELP);
  else if (values.version) console.log(pkg.version);
  else {
    const [input, ...extra] = positionals;
    if (!input || extra.length) throw new SpecError(HELP);
    const output = values.output ?? `${input.slice(0, input.length - extname(input).length)}.xlsx`;
    if (output === input) throw new SpecError("入力と出力が同じファイルです");
    const data = await convertFile(await readFile(input, "utf8"), {
      baseDir: dirname(input),
      // 原稿の中のパスは原稿の場所から、コマンドに渡したパスは今いる場所から探す
      theme: values.theme && !Object.hasOwn(builtinThemes, values.theme) ? resolve(values.theme) : values.theme,
      ctrf: values.ctrf && resolve(values.ctrf),
      browser: { executablePath: values.browser, noSandbox: values["no-sandbox"] },
      onWarning: (m) => console.error(`注意: ${m}`),
    });
    await writeFile(output, data);
    console.log(output);
  }
} catch (e) {
  const known = e instanceof SpecError || (e as { code?: string }).code !== undefined;
  console.error(known ? (e as Error).message : e);
  process.exitCode = 1;
}
