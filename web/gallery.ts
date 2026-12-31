// テーマのギャラリー(masugrid-themes)から、一覧と、選ばれたテーマの YAML を読む。
// 同じ GitHub Pages の隣に置いてあるので、通信先をこのサイトだけに限ったまま読める。
import { SpecError } from "../src/index.ts";

const BASE = new URL("../masugrid-themes/", document.baseURI);
const MAX_BYTES = 20_000;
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

/** 選ばれたテーマの YAML。一度読んだものは、つながらなくなっても使える */
export async function loadTheme(value: string): Promise<Uint8Array> {
  const id = value.slice(PREFIX.length);
  let data = loaded.get(id);
  if (!data) {
    try { data = new Uint8Array(await (await get(`themes/${id}/theme.yaml`)).arrayBuffer()); }
    catch (e) { throw new SpecError(`ギャラリーのテーマを読み込めません。通信を確かめるか、ほかのテーマを選んでください。\n${(e as Error).message}`); }
    if (data.length > MAX_BYTES) throw new SpecError("ギャラリーのテーマが大きすぎます。ほかのテーマを選んでください。");
    loaded.set(id, data);
  }
  return data;
}
