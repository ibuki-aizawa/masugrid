// Node で動かすときの部品。ファイルの読み込みと、公式の mermaid-cli による図の描画。
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { convert, SpecError, type ConvertOptions, type Diagram, type DiagramSource } from "./index.ts";
import { pngSize } from "./image.ts";
import type { Theme } from "./theme.ts";

export interface BrowserOptions { executablePath?: string; noSandbox?: boolean }

const SCALE = 2; // 印刷でぼけないように、2倍の細かさで描く

export async function renderDiagrams(
  sources: DiagramSource[], theme: Theme["mermaid"], browserOptions: BrowserOptions = {},
): Promise<Diagram[]> {
  if (!sources.length) return [];
  // 図がない文書では、ブラウザーなしでも使えるようにここで読み込む
  const [{ default: puppeteer }, { renderMermaid }] = await Promise.all([import("puppeteer"), import("@mermaid-js/mermaid-cli")]);
  const { executablePath, noSandbox } = browserOptions;
  const browser = await puppeteer.launch({
    executablePath, headless: executablePath ? true : "shell", args: noSandbox ? ["--no-sandbox"] : [],
  }).catch((e: Error) => {
    // puppeteer の版ごとに使う Chrome が決まっているので、版も添える。付けないと、別の版が入って動かないことがある
    const version = e.message.match(/\(ver\. ([\d.]+)\)/)?.[1];
    throw new SpecError(`Mermaid の描画に使うブラウザーを起動できません。--browser で Chrome の場所を指定するか、npx puppeteer browsers install chrome-headless-shell${version ? `@${version}` : ""} を実行してください。\n${e.message}`);
  });
  try {
    const out: Diagram[] = [];
    for (const { code, line } of sources) {
      try {
        const { data, title, desc } = await renderMermaid(browser, code, "png", {
          viewport: { width: 1200, height: 800, deviceScaleFactor: SCALE },
          mermaidConfig: { theme: theme.theme as "neutral", themeVariables: theme.variables },
        });
        const { width, height } = pngSize(data);
        const kind = code.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*%%.*$/gm, "").trim().split(/\s/)[0] ?? "";
        out.push({ data, width: width / SCALE, height: height / SCALE, title: title ?? "", alt: desc || title || `Mermaid の図 (${kind})` });
      } catch (e) {
        throw new SpecError(`${line} 行目の Mermaid を図にできません: ${(e as Error).message}`);
      }
    }
    return out;
  } finally {
    await browser.close();
  }
}

export interface NodeOptions extends Omit<ConvertOptions, "loadFile" | "renderDiagrams"> { baseDir: string; browser?: BrowserOptions }

/** ファイルと Chrome を使って変換する。baseDir は、画像やテーマの相対パスの起点 */
export function convertFile(markdown: string, { baseDir, browser, ...rest }: NodeOptions): Promise<Uint8Array> {
  return convert(markdown, {
    ...rest,
    loadFile: async (path) => new Uint8Array(await readFile(resolve(baseDir, path))),
    renderDiagrams: (sources, theme) => renderDiagrams(sources, theme, browser),
  });
}
