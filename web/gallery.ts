// テーマのギャラリー(masugrid-themes)から、一覧と、選ばれたテーマの YAML と Excel テンプレートを読む。
// 同じ GitHub Pages の隣に置いてあるので、通信先をこのサイトだけに限ったまま読める。
import { SpecError } from "../src/index.ts";
import { root, t } from "./lang.ts";

const BASE = new URL("../masugrid-themes/", root());
/** テーマを作るファイルの名前と、大きさの上限。ギャラリーの決まりと同じ */
const FILES: Record<string, number> = { "theme.yaml": 20_000, "template.xlsx": 2_000_000 };
/** テーマの選択肢の値に付ける印。開いたファイルの名前と重ならない */
export const PREFIX = "gallery:";

export type GalleryTheme = { id: string; name: string };

async function get(path: string): Promise<Response> {
  const r = await fetch(new URL(path, BASE));
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}

export async function listThemes(): Promise<GalleryTheme[]> {
  const index = await (await get("index.json")).json() as { format?: unknown; themes?: unknown };
  if (index.format !== 1 || !Array.isArray(index.themes)) throw new Error("index.json の形が違います");
  // 場所は id から決める。一覧に書かれた住所は使わない
  return index.themes.filter((t): t is GalleryTheme => /^[a-z][a-z0-9-]*$/.test(t?.id) && typeof t.name === "string");
}

const loaded = new Map<string, Uint8Array>();

/** 選ばれているのがギャラリーのテーマで、path がそのファイルなら、読み込むもの。ほかのファイルは undefined */
export function fromGallery(theme: string, path: string): Promise<Uint8Array> | undefined {
  if (!theme.startsWith(PREFIX)) return undefined;
  const file = path === theme ? "theme.yaml" : path;
  return Object.hasOwn(FILES, file) ? loadTheme(`themes/${theme.slice(PREFIX.length)}/${file}`, FILES[file]!) : undefined;
}

/** 一度読んだものは、つながらなくなっても使える */
async function loadTheme(path: string, max: number): Promise<Uint8Array> {
  let data = loaded.get(path);
  if (!data) {
    try { data = new Uint8Array(await (await get(path)).arrayBuffer()); }
    catch (e) { throw new SpecError(`${t("ギャラリーのテーマを読み込めません。通信を確かめるか、ほかのテーマを選んでください。", "Can't load the theme from the gallery. Check your connection or choose another theme.")}\n${(e as Error).message}`); }
    if (data.length > max) throw new SpecError(t("ギャラリーのテーマが大きすぎます。ほかのテーマを選んでください。", "The theme in the gallery is too large. Choose another theme."));
    loaded.set(path, data);
  }
  return data;
}
