// 実行ファイルでは puppeteer の代わりに使う。Chrome を同梱せず、PC に入っている Edge か Chrome で描く。
export * from "puppeteer-core";
import { existsSync } from "node:fs";
import core, { type LaunchOptions } from "puppeteer-core";
import { SpecError } from "../src/index.ts";

const { env } = process;
const installed = ["Microsoft\\Edge", "Google\\Chrome"].flatMap((name) =>
  [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].flatMap((dir) =>
    dir ? [`${dir}\\${name}\\Application\\${name.startsWith("M") ? "msedge" : "chrome"}.exe`] : []));

export default {
  async launch({ executablePath = installed.find((path) => existsSync(path)), ...rest }: LaunchOptions) {
    if (!executablePath) throw new SpecError("Mermaid の描画に使う Edge も Chrome も見つかりません。どちらかを入れるか、--browser で場所を指定してください。", "Neither Edge nor Chrome was found for drawing Mermaid diagrams. Install one of them, or give its location with --browser.");
    return core.launch({ ...rest, executablePath, headless: true }).catch((e: Error) => {
      throw new SpecError(`Mermaid の描画に使うブラウザーを起動できません: ${executablePath}\n--browser で、ほかの Edge か Chrome の場所を指定してください。\n${e.message}`, `Can't start the browser that draws Mermaid diagrams: ${executablePath}\nGive the location of another Edge or Chrome with --browser.\n${e.message}`);
    });
  },
};
