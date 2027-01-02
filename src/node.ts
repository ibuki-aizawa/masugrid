// Node で動かすときの部品。ファイルの読み込みと、公式の mermaid-cli による図の描画。
import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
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
    if (e instanceof SpecError) throw e; // 実行ファイル(exe/browser.ts)の、入れ方の案内
    // puppeteer の版ごとに使う Chrome が決まっているので、版も添える。付けないと、別の版が入って動かないことがある
    const version = e.message.match(/\(ver\. ([\d.]+)\)/)?.[1];
    throw new SpecError(`Mermaid の描画に使うブラウザーを起動できません。--browser(GitHub Actions では browser)で Chrome の場所を指定するか、npx puppeteer browsers install chrome-headless-shell${version ? `@${version}` : ""} を実行してください。\n${e.message}`, `Can't start the browser that draws Mermaid diagrams. Give the location of Chrome with --browser (browser in GitHub Actions), or run npx puppeteer browsers install chrome-headless-shell${version ? `@${version}` : ""}.\n${e.message}`);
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
        out.push({ data, width: width / SCALE, height: height / SCALE, title: title ?? "", alt: desc || title || "" });
      } catch (e) {
        throw new SpecError(`${line} 行目の Mermaid を図にできません: ${(e as Error).message}`, `Line ${line}: can't draw this Mermaid diagram: ${(e as Error).message}`);
      }
    }
    return out;
  } finally {
    await browser.close();
  }
}

/** path の本当の場所を返す。シンボリックリンクをたどった先が root の外なら止める */
export async function insideRoot(root: string, path: string): Promise<string> {
  const [base, real] = await Promise.all([realpath(root), realpath(path)]);
  const rest = relative(base, real);
  if (rest === ".." || rest.startsWith(`..${sep}`) || isAbsolute(rest)) throw new SpecError(`使ってよいフォルダーの外にあるため、使えません: ${path}`, `This file is outside the folder that can be used: ${path}`);
  return real;
}

export interface NodeOptions extends Omit<ConvertOptions, "loadFile" | "renderDiagrams"> {
  /** 画像やテーマの相対パスの起点 */
  baseDir: string;
  /** 原稿やテーマから読んでよいフォルダー。この外のファイルは読まない。省略すると制限しない */
  rootDir?: string;
  browser?: BrowserOptions;
}

/** ファイルと Chrome を使って変換する */
export function convertFile(markdown: string, { baseDir, rootDir, browser, ...rest }: NodeOptions): Promise<Uint8Array> {
  return convert(markdown, {
    ...rest,
    loadFile: async (path) => {
      const file = resolve(baseDir, path);
      return new Uint8Array(await readFile(rootDir === undefined ? file : await insideRoot(rootDir, file)));
    },
    renderDiagrams: (sources, theme) => renderDiagrams(sources, theme, browser),
  });
}
