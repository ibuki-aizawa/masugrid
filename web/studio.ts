// 原稿と選んだテーマを持って、隣の Masugrid Studio へ移る。同じ GitHub Pages に置いてあるので、どこにも送らずに渡せる。
// 渡すものは sessionStorage(このタブの中だけ)に置き、Studio が受け取るとすぐに消す。アドレスには原稿を入れない。
import { parse as parseYaml } from "yaml";
import { SpecError, type LoadFile } from "../src/index.ts";
import { parseSpec } from "../src/parse.ts";
import { builtinThemes, coerce, merge, resolveTheme } from "../src/theme.ts";
import { t } from "./lang.ts";

const KEY = "masugrid-handoff"; // Studio の web/handoff.ts と合わせる
type Json = Record<string, unknown>;

/** Studio に渡すもの。theme は、ほかのテーマのファイルを読まなくても済むようにまとめた設定(JSON) */
export interface Handoff { version: 1; text: string; name: string; theme: string; template?: string; notes: string[] }

/** extends をたどり、組み込みのテーマとの違いだけにまとめる */
async function settle(source: unknown, load: LoadFile, depth = 0): Promise<Json> {
  if (depth > 10) throw new SpecError(t("テーマの extends が循環しています", "The theme's extends form a loop"));
  if (source === undefined) return { extends: "standard" };
  if (typeof source === "string") {
    if (Object.hasOwn(builtinThemes, source)) return { extends: source };
    return settle(coerce(parseYaml(new TextDecoder().decode(await load(source)), { schema: "failsafe" })), load, depth + 1);
  }
  if (typeof source !== "object" || source === null || Array.isArray(source)) throw new SpecError(t("テーマの形が違います", "The theme isn't in the right format"));
  const { extends: parent, $schema: _, ...own } = source as Json;
  return merge(await settle(parent, load, depth + 1), own);
}

const base64 = (data: Uint8Array) => {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
};

/** theme は画面で選んだ値。空なら原稿の指定に従う。label は、画面に出ているテーマの名前 */
export async function pack(text: string, theme: string, label: string, load: LoadFile): Promise<Handoff> {
  const out: Handoff = { version: 1, text, name: t("標準", "Standard"), theme: JSON.stringify({ extends: "standard" }), notes: [] };
  let source: unknown = theme || undefined;
  if (!theme) try { source = parseSpec(text).theme; } catch { /* 原稿の書き間違いは、Studio の画面に出る */ }
  const called = theme ? label : typeof source === "string" ? source.replace(/^.*[\\/]/, "") : t("原稿のテーマ", "Theme in the document");
  try {
    const own = await settle(source, load);
    await resolveTheme(own, load); // 誤りがあれば、ここで分かる
    const builtin = typeof source === "string" && Object.hasOwn(builtinThemes, source);
    if (source !== undefined) out.name = source === "standard" ? t("標準", "Standard") : builtin ? source as string : typeof own.name === "string" && own.name ? own.name : called.replace(/\.(ya?ml|json)$/i, "");
    out.theme = JSON.stringify(own);
    if (typeof own.excelTemplate === "string") {
      try { out.template = base64(await load(own.excelTemplate)); } catch { out.notes.push(t(`雛形の ${own.excelTemplate} がないので、表紙とページ枠は引き継いでいません`, `The template ${own.excelTemplate} is missing, so its cover and page frame were not brought over`)); }
    }
  } catch (e) {
    console.warn(e);
    out.notes.push(t(`テーマ「${called}」を読めないので、標準のテーマから始めます`, `The theme “${called}” can't be read, so you start from the standard theme`));
  }
  return out;
}

/** address の Studio へ移る。渡せなければ、移らずに false を返す */
export function openStudio(handoff: Handoff, address: string): boolean {
  const put = (h: Handoff) => { try { sessionStorage.setItem(KEY, JSON.stringify(h)); return true; } catch { return false; } };
  // 置ける大きさに限りがあるので、入りきらなければ、雛形をあきらめて原稿を優先する
  const { template, ...rest } = handoff;
  if (!put(handoff) && !(template && put({ ...rest, notes: [...rest.notes, t("雛形の xlsx が大きいので、表紙とページ枠は引き継いでいません", "The xlsx template is large, so its cover and page frame were not brought over")] }))) return false;
  location.href = address;
  return true;
}

// ---- 戻るボタンで帰ってきたとき

/** 帰ってきたときに元へ戻すもの。ふつうはブラウザーがページごと残すので、残らなかったときだけ使う */
export interface Kept { text: string; theme: string; output: string; files: [string, Blob][] }
const MAX_FILES = 5_000_000;

/** この履歴に付けて残す。ほかのページからは読めず、タブを閉じると消える */
export async function keep(k: Kept): Promise<void> {
  const fit = k.files.reduce((n, [, b]) => n + b.size, 0) <= MAX_FILES;
  const files = await Promise.all((fit ? k.files : []).map(async ([name, b]) => [name, b.type, await b.arrayBuffer()] as const));
  for (const list of [files, []]) try { history.replaceState({ kept: { ...k, files: list } }, ""); return; } catch { /* 大きすぎるときは、ファイルを除いて残す */ }
}
export function takeKept(): Kept | undefined {
  const kept = (history.state as { kept?: Omit<Kept, "files"> & { files: [string, string, ArrayBuffer][] } } | null)?.kept;
  if (!kept) return undefined;
  history.replaceState(null, "");
  return { ...kept, files: kept.files.map(([name, type, data]) => [name, new Blob([data], { type })]) };
}
