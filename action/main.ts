// GitHub Actions から呼ばれる入口。入力は環境変数で受け取り、結果は注釈と出力で返す。
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { builtinThemes, SpecError, VersionError } from "../src/index.ts";
import { convertFile, insideRoot } from "../src/node.ts";

const env = process.env;
const root = env.GITHUB_WORKSPACE || process.cwd();
const slash = (path: string) => path.split(sep).join("/");
const show = (path: string) => slash(relative(root, path));

/** 原稿やファイル名の中の改行を置き換える。続きの行が、GitHub への命令として読まれるのを防ぐ */
const text = (s: string) => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

function annotate(kind: "warning" | "error", message: string, file?: string) {
  const hit = message.match(/^(?:(\d+) 行目|Line (\d+):)/), line = hit?.[1] ?? hit?.[2];
  const at = file === undefined ? "" : ` file=${text(file).replaceAll(":", "%3A").replaceAll(",", "%2C")}${line ? `,line=${line}` : ""}`;
  console.log(`::${kind}${at}::${text(message)}`);
}
/** 版が合わないとき、ワークフローで版を決める書き方も添える。タグは v0.4.0 のように3つの数字 */
const pin = (e: unknown) => {
  if (!(e instanceof VersionError)) return "";
  const tag = `v${[...e.wanted.split("."), "0", "0"].slice(0, 3).join(".")}`;
  return e.spoken === "en" ? `\nTo change the version this workflow uses, put a tag such as ${tag} after the @ in uses:` : `\nこのワークフローで使う版を変えるには、uses: の @ の後ろを ${tag} のようなタグにします`;
};
/** 原稿を読む前のエラーは、どちらの言語の人にも分かるように両方で書く */
const explain = (e: unknown) => e instanceof SpecError && !e.spoken ? `${e.ja}\n${e.en}` : e instanceof SpecError || (e as { code?: string }).code !== undefined ? (e as Error).message : String((e as Error).stack ?? e);

/** 実行環境に入っている Chrome の場所。GitHub の Ubuntu、Windows、macOS には最初から入っている */
async function installedChrome(): Promise<string | undefined> {
  const { default: puppeteer } = await import("puppeteer");
  try { return await puppeteer.executablePath("chrome"); } catch { return undefined; }
}

async function findSources(patterns: string, outDir: string): Promise<string[]> {
  const found = new Set<string>();
  for (const pattern of patterns.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    let hit = false;
    for await (const f of glob(pattern, { cwd: root, exclude: ["**/node_modules/**", "**/.git/**"] })) {
      const path = resolve(root, f);
      if (!/\.(md|markdown)$/i.test(path) || path.startsWith(outDir + sep)) continue;
      found.add(path);
      hit = true;
    }
    if (!hit) throw new SpecError(`files に当てはまる Markdown がありません: ${pattern}`, `No Markdown matches files: ${pattern}`);
  }
  if (!found.size) throw new SpecError("files に、変換する Markdown を指定してください", "Set files to the Markdown to convert");
  return [...found].sort();
}

const made: string[] = [];
try {
  const outDir = resolve(root, env.MASUGRID_OUTPUT || "masugrid-out");
  const theme = env.MASUGRID_THEME || undefined;
  const sources = await findSources(env.MASUGRID_FILES ?? "", outDir);
  const browser = { executablePath: env.MASUGRID_BROWSER || await installedChrome() };
  const taken = new Map<string, string>();
  for (const source of sources) {
    const name = show(source);
    try {
      const input = await insideRoot(root, source);
      // リポジトリの中と同じフォルダー分けで置くので、同じ名前の仕様書があっても上書きしない
      const output = join(outDir, relative(root, source).replace(/\.[^.]+$/, ".xlsx"));
      const other = taken.get(output);
      if (other) throw new SpecError(`${other} と同じ出力先になります: ${show(output)}`, `Has the same output file as ${other}: ${show(output)}`);
      taken.set(output, name);
      const data = await convertFile(await readFile(input, "utf8"), {
        baseDir: dirname(source), rootDir: root,
        // 原稿の中のパスは原稿の場所から、入力の theme はリポジトリの一番上から探す
        theme: theme && !Object.hasOwn(builtinThemes, theme) ? resolve(root, theme) : theme,
        browser,
        onWarning: (m) => annotate("warning", m, name),
      });
      let folder = dirname(output);
      while (!existsSync(folder)) folder = dirname(folder);
      await insideRoot(root, folder); // 途中にリンクがあっても、リポジトリの外には書かない
      await mkdir(dirname(output), { recursive: true });
      await rm(output, { force: true }); // 出力先がリンクでも、リンク先を書き換えない
      await writeFile(output, data);
      made.push(show(output));
      console.log(text(`${name} → ${show(output)}`));
    } catch (e) {
      // 1つ失敗しても、残りは変換する
      annotate("error", explain(e) + pin(e), name);
      process.exitCode = 1;
    }
  }
} catch (e) {
  annotate("error", explain(e));
  process.exitCode = 1;
}
if (env.GITHUB_OUTPUT) {
  const end = randomUUID();
  await appendFile(env.GITHUB_OUTPUT, `files<<${end}\n${made.join("\n")}\n${end}\n`);
}
