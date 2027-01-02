#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { builtinThemes, SpecError, type Lang } from "./index.ts";
import { convertFile } from "./node.ts";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string; bin: Record<string, string> };
/** コマンドの説明の言語。PC が日本語なら、注意とエラーもいつも日本語。ほかの言語の PC では、注意とエラーは原稿に合わせる */
const ui: Lang = Intl.DateTimeFormat().resolvedOptions().locale.startsWith("ja") ? "ja" : "en";
const name = Object.keys(pkg.bin)[0], themes = Object.keys(builtinThemes);
const HELP = {
  ja: `使い方: ${name} <仕様書.md> [-o 出力.xlsx]

  -o, --output <file>   出力先。省略すると、入力と同じ場所に .xlsx で作る
  -t, --theme <theme>   テーマの名前(${themes.join("、")})か、YAML の場所。原稿の theme より優先する
      --ctrf <file>     テスト結果(CTRF の JSON)の場所。原稿の ctrf より優先する
      --browser <path>  Mermaid の描画に使う Chrome / Edge の場所
      --no-sandbox      ブラウザーのサンドボックスを使わない(コンテナの root で動かすとき)
  -h, --help            この説明
  -v, --version         版

テーマは、原稿の front matter の theme: でも指定できます。`,
  en: `Usage: ${name} <spec.md> [-o output.xlsx]

  -o, --output <file>   Output file. By default, an .xlsx file next to the input
  -t, --theme <theme>   Theme name (${themes.join(", ")}) or the path of a YAML file. Overrides theme in the manuscript
      --ctrf <file>     Test results (CTRF JSON). Overrides ctrf in the manuscript
      --browser <path>  Chrome or Edge used to draw Mermaid diagrams
      --no-sandbox      Turn off the browser sandbox (for running as root in a container)
  -h, --help            Show this help
  -v, --version         Show the version

You can also set the theme with theme: in the front matter of the manuscript.`,
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" }, theme: { type: "string", short: "t" }, ctrf: { type: "string" }, browser: { type: "string" }, "no-sandbox": { type: "boolean" },
      help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) console.log(HELP[ui]);
  else if (values.version) console.log(pkg.version);
  else {
    const [input, ...extra] = positionals;
    if (!input || extra.length) throw new SpecError(HELP.ja, HELP.en).speak(ui);
    const output = values.output ?? `${input.slice(0, input.length - extname(input).length)}.xlsx`;
    if (output === input) throw new SpecError("入力と出力が同じファイルです", "The input and output are the same file").speak(ui);
    const data = await convertFile(await readFile(input, "utf8"), {
      baseDir: dirname(input),
      // 原稿の中のパスは原稿の場所から、コマンドに渡したパスは今いる場所から探す
      theme: values.theme && !Object.hasOwn(builtinThemes, values.theme) ? resolve(values.theme) : values.theme,
      ctrf: values.ctrf && resolve(values.ctrf),
      browser: { executablePath: values.browser, noSandbox: values["no-sandbox"] },
      messages: ui === "ja" ? ui : undefined,
      onWarning: (m, language) => console.error(language === "ja" ? `注意: ${m}` : `Warning: ${m}`),
    });
    await writeFile(output, data);
    console.log(output);
  }
} catch (e) {
  const known = e instanceof SpecError || (e as { code?: string }).code !== undefined;
  console.error(known ? (e as Error).message : e);
  process.exitCode = 1;
}
