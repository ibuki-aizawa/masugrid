// 見た目の決まり(テーマ)。変換のコードは、色や文字の大きさをここからだけ受け取る。
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { both, SpecError, type Lang } from "./error.ts";
import { problemsOf } from "./parts.ts";
import { WORDS } from "./words.ts";

/** スキーマの誤りの説明の、英語 */
const ENGLISH = new Map<string, string>();
const said = (ja: string, en: string) => { ENGLISH.set(ja, en); return ja; };

const color = z.string().regex(/^[0-9A-Fa-f]{6}$/, said("色は 1F4E79 のような6桁で書いてください", "write a color as 6 digits, like 1F4E79")).transform((s) => s.toUpperCase());
const line = z.enum(["hair", "dotted", "thin", "medium", "thick", "double"]);
const inches = z.number().min(0).max(3);

const heading = z.strictObject({
  size: z.number().min(6).max(40).describe("文字の大きさ(pt)"),
  bold: z.boolean(),
  color,
  fill: color.nullable().describe("塗りの色。なしは null"),
  line: line.nullable().describe("下線の種類。なしは null"),
  lineColor: color,
  rows: z.number().int().min(1).max(5).describe("見出しに使う最小の行数"),
  barColor: color.nullable().describe("左端に引く太い縦線の色。なしは null"),
  indent: z.number().int().min(0).max(5).describe("左端から文字までの字下げ"),
});

const alert = z.strictObject({
  color: color.nullable().describe("見出しの文字の色。null なら本文と同じ"),
  fill: color.nullable().describe("塗りの色。null なら引用と同じ"),
  barColor: color.nullable().describe("左の線の色。null なら引用と同じ。線の種類は quote.bar で決まる"),
});

const revisionColumn = z.strictObject({
  label: z.string().describe("見出し"),
  field: z.string().min(1).describe("原稿の revisions に書く項目の名前。no は、書かれていなければ上からの番号になる"),
  width: z.number().int().min(1).max(160).nullable().default(null).describe("幅(マスの数)。null なら中身に合わせる"),
  align: z.enum(["left", "center", "right"]).default("left"),
});

const table = z.strictObject({
  head: z.enum(["top", "left", "both"]).describe("見出しにする所。top は上の行、left は左の列、both は両方。left では、1行目も普通の行になる"),
  headFill: color.nullable(), headColor: color, headBold: z.boolean(), line, lineColor: color,
  sides: z.boolean().describe("縦の線を引く。false なら横の線だけにする"),
  stripe: color.nullable().describe("1行おきの塗り。なしは null"),
  headRows: z.number().int().min(1).max(3).describe("上の見出しの行に使う最小の行数"),
  headAlign: z.enum(["center", "column"]).describe("上の見出しの寄せ方。column は、その列の中身にそろえる。左の見出しは、いつも column と同じ"),
  indent: z.number().int().min(0).max(2).describe("左寄せのマスの字下げ"),
});

const text = z.strictObject({ font: z.string().min(1), size: z.number().min(8).max(14), color });
const headings = z.strictObject({ h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading });
const titles = z.strictObject({
  size: z.number().min(6).max(40).nullable(), color: color.nullable(), align: z.enum(["left", "center"]), line: line.nullable(), lineColor: color,
});
const code = z.strictObject({ fill: color.nullable(), line: line.nullable(), lineColor: color, inlineColor: color });
const quote = z.strictObject({ fill: color.nullable(), bar: line.nullable(), barColor: color });
const list = z.strictObject({ bullets: z.array(z.string().min(1)).min(1).describe("箇条書きの印。深さの順") });
const part = heading.partial();
const bar = z.strictObject({ left: z.string().default(""), center: z.string().default(""), right: z.string().default("") });
/** セクションや表紙のヘッダーとフッター。default はデフォルトと同じもの、false はなし */
const ownBar = z.union([z.literal("default"), z.literal(false), bar], { error: said("default、false、または left と center と right で書いてください", "write default, false, or left, center and right") });

const cells = (min: number, max: number) => z.number().int().min(min).max(max);
/** 図形の位置。マスの途中にも置ける */
const spot = z.number().min(0).max(200);
/** 表紙やページ枠に置くもの。box は文字や塗りや罫線、path は線、circle は丸。組み合わせと位置は、読んだあとで parts.ts が確かめる */
const partShape = z.strictObject({
  box: z.array(cells(0, 200)).length(4, said("[左, 上, 幅, 高さ] の4つの数で書いてください", "write 4 numbers: [left, top, width, height]")).describe("文字、塗り、罫線を置く範囲。[左, 上, 幅, 高さ] をマスの数で書く。左上のマスは 0, 0"),
  text: z.union([z.string(), z.array(z.string()).min(1)]).describe("文字。{{title}} などの差し込みを使える。リストにすると、step の分だけずらして1つずつ置く"),
  label: z.union([z.string(), z.array(z.string()).min(1)]).describe("範囲の上の1マスに置く、小さな見出し。文字は残りのマスに入る。リストの書き方は text と同じ"),
  font: z.string().min(1).describe("フォント"),
  size: z.number().min(6).max(96).describe("文字の大きさ(pt)"),
  bold: z.boolean().describe("太字にする"),
  color: color.describe("文字の色。dots、path、circle では、その色"),
  align: z.enum(["left", "center", "right"]).describe("文字の横の位置。省くと left"),
  valign: z.enum(["top", "center", "bottom"]).describe("文字の縦の位置。省くと center"),
  indent: cells(0, 20).describe("文字の字下げ"),
  vertical: z.boolean().describe("縦書きにする"),
  fill: color.describe("塗りの色。下にあるものは、罫線も含めて隠れる。circle では、丸の中の色"),
  line: line.describe("罫線の種類。範囲のまわりに引く"),
  lineColor: color.describe("罫線の色"),
  edges: z.array(z.enum(["left", "right", "top", "bottom", "inner"])).min(1).describe("罫線を引く辺。省くと4辺。inner は、repeat や step で並べたときの、となりとの間だけ"),
  repeat: z.array(cells(1, 200)).length(2, said("[横の数, 縦の数] で書いてください", "write [number across, number down]")).describe("並べて繰り返す数。[横の数, 縦の数]。step を省くと、すき間なく並べる"),
  step: z.array(z.number().min(-200).max(200)).length(2, said("[横, 縦] で書いてください", "write [across, down]")).describe("1つごとにずらすマスの数。[横, 縦]"),
  count: cells(1, 200).describe("step の分だけずらして置く数"),
  dots: z.string().min(1).describe("ドット絵。| のあとに、塗る所を #、空ける所を . か空白で書く。範囲いっぱいに広げる"),
  path: z.array(z.array(spot).length(2, said("[横, 縦] で書いてください", "write [across, down]"))).min(2).max(50).describe("線が通る点。[[横, 縦], ...] をマスの数で書く。1.5 のように、マスの途中にも置ける"),
  circle: z.array(spot).length(3, said("[中心の横, 中心の縦, 半径] で書いてください", "write [center across, center down, radius]")).describe("丸。[中心の横, 中心の縦, 半径] をマスの数で書く"),
  width: z.number().min(1).max(200).describe("path と circle の線の太さ(px)。省くと 2"),
  round: z.number().min(0).max(100).describe("path の曲がり角の丸み。半径をマスの数で書く"),
}).partial();
const partStyle = z.strictObject({
  font: partShape.shape.font, size: partShape.shape.size, color: partShape.shape.color, lineColor: partShape.shape.lineColor,
  label: z.strictObject({ font: partShape.shape.font, size: partShape.shape.size, color: partShape.shape.color, bold: partShape.shape.bold }).partial().describe("label の文字。省いた項目は、大きさが2つ下になるほかは、文字と同じ"),
}).partial();
const STYLE = "parts の項目を省いたときの値。ここにも書いていない項目は、text と同じになる";
const frame = z.strictObject({
  body: z.array(cells(0, 200)).length(3, said("[左, 上, 幅] の3つの数で書いてください", "write 3 numbers: [left, top, width]")).describe("本文を置く所。[左, 上, 幅] をマスの数で書く。上の数だけの行が、ページごとに繰り返す枠になる"),
  line: line.optional().describe("ページのまわりに引く線の種類。用紙の下端まで続く"),
  lineColor: color.optional().describe("ページのまわりの線の色"),
  edges: z.array(z.enum(["left", "right", "top", "bottom"])).min(1).optional().describe("ページのまわりの線を引く辺。省くと4辺"),
  style: partStyle.optional().describe(STYLE),
  parts: z.array(partShape).max(300).default([]).describe("枠に置くもの。書いた順に重ねる。書き方は cover.parts と同じ"),
});

const section = z.strictObject({
  title: z.string().min(1).nullable().describe("ページの上に置く題。セクションの先頭に見出しを書くと、その文字になる。なしは null"),
  numbering: z.boolean().describe("見出し番号。省くと文書と同じ"),
  toc: z.boolean().describe("中の見出しを目次に載せる"),
  depth: z.number().int().min(1).max(6).describe("{{ toc }} で作る目次に載せる、見出しの深さ。省くと sheets.tocDepth"),
  columns: z.array(z.strictObject({
    label: z.string().min(1).describe("表の見出し。同じ文字の列に使う"),
    width: revisionColumn.shape.width,
    align: z.enum(["left", "center", "right"]).optional().describe("省くと、原稿の表の指定に従う"),
  })).min(1).describe("表の列ごとの幅と寄せ方"),
  rows: z.number().int().min(0).max(200).describe("最後の表の行がこの数になるまで、下に空の行を足す。用紙の下端を越えては足さない"),
  text: text.partial().describe("このセクションだけ変える、text の項目。書かなかった項目は、文書全体と同じになる"),
  headings: z.strictObject({ h1: part, h2: part, h3: part, h4: part, h5: part, h6: part }).partial().describe("このセクションだけ変える、headings の項目"),
  titles: titles.partial().describe("このセクションだけ変える、titles の項目"),
  table: table.partial().describe("このセクションだけ変える、table の項目"),
  list: list.partial().describe("このセクションだけ変える、list の項目"),
  code: code.partial().describe("このセクションだけ変える、code の項目"),
  quote: quote.partial().describe("このセクションだけ変える、quote の項目"),
  header: ownBar.describe("このセクションのヘッダー。省くとデフォルトを継承する。false でなし"),
  footer: ownBar.describe("このセクションのフッター。書き方は header と同じ"),
  frame: z.union([z.literal("default"), z.literal(false), z.string().min(1)])
    .describe("ページ枠。省くとデフォルトを継承する。false で枠なし。frames に書いた名前か、雛形のほかのシートの名前を書くと、その枠になる"),
}).partial();
/** セクションごとに変えられる、テーマの項目 */
export const SECTION_PARTS = ["text", "headings", "titles", "table", "list", "code", "quote"] as const;

const block = z.strictObject({
  text: text.partial().describe("この囲みだけ変える、text の項目。書かなかった項目は、まわりと同じになる"),
  table: table.partial().describe("この囲みだけ変える、table の項目"),
  list: list.partial().describe("この囲みだけ変える、list の項目"),
  code: code.partial().describe("この囲みだけ変える、code の項目"),
  quote: quote.partial().describe("この囲みだけ変える、quote の項目"),
}).partial();
/** 囲みごとに変えられる、テーマの項目 */
export const BLOCK_PARTS = ["text", "table", "list", "code", "quote"] as const;

/** <section> の class のうち、決まった働きがある名前と、これから働きを付けるために空けてある名前 */
export const RESERVED: ReadonlyMap<string, "used" | "held"> = new Map([["toc", "used"], ["revisions", "used"], ["cover", "held"], ["default", "held"], ["figures", "used"], ["tables", "used"]]);

export const themeSchema = z.strictObject({
  name: z.string(),
  language: z.enum(["ja", "en"]).nullable().describe("表紙、目次、補足など、Masugrid が付ける言葉の言語。null なら原稿に合わせ、日本語の文字が1つもない原稿では英語になる"),
  page: z.strictObject({
    orientation: z.enum(["portrait", "landscape"]),
    columns: z.number().int().min(20).max(160).nullable().describe("横のマスの数。null なら縦40、横60"),
    cell: z.number().int().min(16).max(40).describe("方眼1マスの大きさ(px)。20px は 15pt"),
    margins: z.strictObject({ left: inches, right: inches, top: inches, bottom: inches }).describe("余白(インチ)"),
    gridlines: z.boolean().describe("画面に方眼の線を表示する。印刷には出ない"),
  }),
  sheets: z.strictObject({
    cover: z.boolean(), revisions: z.boolean(), toc: z.boolean(),
    tocDepth: z.number().int().min(1).max(6),
    splitByChapter: z.boolean().describe("章ごとにシートを分ける"),
  }),
  numbering: z.union([z.boolean(), z.literal("auto")]).describe("見出し番号。auto は、原稿に番号が書かれていなければ付ける"),
  text,
  headings,
  titles: titles.describe("改訂履歴、目次、図の一覧、表の一覧の題。大きさと色の null は h1 と同じ"),
  revisions: z.strictObject({
    columns: z.array(revisionColumn).min(1).nullable().describe("改訂履歴の列。null なら、版、日付、担当、改訂内容の4列で、見出しは labels.revisionColumns"),
    rows: z.number().int().min(0).max(200).describe("行がこの数になるまで、下に空の行を足す。用紙の下端を越えては足さない"),
  }),
  table,
  code,
  quote,
  alerts: z.strictObject({ note: alert, tip: alert, important: alert, warning: alert, caution: alert }).describe("[!NOTE] などのアラートの、種類ごとの色"),
  link: z.strictObject({ color, showUrl: z.boolean().describe("リンクの後ろに URL を書く") }),
  list,
  cover: z.strictObject({
    layout: z.enum(["center", "band", "side", "plain", "formal"]).describe("組み方。中央、色の帯に題、左端に色の柱、左寄せの余白、外枠と押印欄"),
    titleSize: z.number().min(10).max(60), subtitleSize: z.number().min(10).max(60), titleColor: color, subtitleColor: color,
    line: line.nullable(), lineColor: color,
    fill: color.describe("band の帯と side の柱の色"), accent: color.describe("帯や柱に添える色"),
    approval: z.array(z.string().min(1)).max(6).describe("原稿に approval がないときの、押印欄の見出し"),
    parts: z.array(partShape).min(1).max(300).nullable().describe("表紙に置くもの。書いた順に重ねる。書くと、layout や雛形の表紙の代わりになる。null なら使わない"),
    size: z.array(cells(1, 200)).length(2, said("[横, 縦] の2つの数で書いてください", "write 2 numbers: [across, down]")).nullable().describe("parts で作る表紙の大きさ。[横, 縦] のマスの数。1ページに収まるように印刷する。A4 の縦は [40, 57]、横は [60, 40] が目安。parts を書くときは必ず書く"),
    margins: z.strictObject({ left: inches, right: inches, top: inches, bottom: inches }).partial().nullable().describe("parts で作る表紙の余白(インチ)。書いていない辺は page.margins と同じ"),
    style: partStyle.nullable().describe(STYLE),
    header: ownBar.nullable().describe("表紙のヘッダー。default でデフォルトと同じ。null なら雛形の表紙のまま。雛形がなければ付けない"),
    footer: ownBar.nullable().describe("表紙のフッター。書き方は header と同じ"),
  }),
  mermaid: z.strictObject({ theme: z.string(), variables: z.record(z.string(), z.coerce.string()) }),
  labels: z.strictObject({
    cover: z.string().min(1), revisions: z.string().min(1), toc: z.string().min(1), figures: z.string().min(1), tables: z.string().min(1), body: z.string().min(1),
    figure: z.string().describe("{n} は番号、{text} は説明"),
    table: z.string().describe("{n} は番号、{text} は題名"),
    revisionColumns: z.array(z.string()).length(4).describe("改訂履歴の4列の見出し。列そのものを変えるときは revisions.columns を使う"),
    version: z.string(), documentId: z.string(),
    coverInfo: z.array(z.string().min(1)).length(4).describe("center 以外の表紙に並べる、文書番号、版、日付、作成者の見出し"),
  }),
  ctrf: z.strictObject({
    passed: z.string().min(1).describe("すべてのテストが通った項目"), failed: z.string().min(1).describe("通らないテストが1つでもある項目"),
    other: z.string().min(1).describe("まだ実施していない項目。skipped、pending などのテストも含む"),
  }).describe("テスト結果(CTRF)から、試験項目の表に入れる文字"),
  header: z.strictObject({ left: z.string(), center: z.string(), right: z.string() }).describe("{{title}} などの差し込みと、ページ番号の {{page}} を使える"),
  footer: z.strictObject({ left: z.string(), center: z.string(), right: z.string() }),
  sections: z.record(z.string(), section).describe("原稿の <section class=\"名前\"> ごとの見た目。キーは class に書いた名前"),
  blocks: z.record(z.string(), block).describe("原稿の <div class=\"名前\"> で囲んだ部分の見た目。キーは class に書いた名前"),
  frames: z.record(z.string().min(1), frame).describe("ページ枠。default がデフォルトの枠で、ほかの名前のものは、sections の frame から使う。同じ名前の雛形の枠より優先する"),
  excelTemplate: z.string().nullable().describe("表紙とページ枠の雛形にする xlsx。このテーマのファイルから見た相対パス"),
});
const checkedSchema = themeSchema.superRefine((t, c) => {
  const check = (size: number | undefined, path: string[]) => {
    if ((size ?? 0) * 1.35 > t.page.cell * 0.75) c.addIssue({ code: "custom", path, message: said("文字が方眼1マスの高さに入りません。小さくするか、page.cell を大きくしてください", "the text is taller than one cell. Make it smaller, or make page.cell larger") });
  };
  check(t.text.size, ["text", "size"]);
  for (const [name, s] of Object.entries(t.sections)) check(s.text?.size, ["sections", name, "text", "size"]);
  for (const [name, b] of Object.entries(t.blocks)) check(b.text?.size, ["blocks", name, "text", "size"]);
  for (const { path, message, en } of problemsOf(t)) c.addIssue({ code: "custom", path, message, params: { en } });
});
export type Theme = z.infer<typeof themeSchema>;
export type ThemePart = z.infer<typeof partShape>;
export type PartStyle = z.infer<typeof partStyle>;

const h = (size: number, color: string, line: "medium" | "thin" | null, rows: number) =>
  ({ size, bold: true, color, fill: null, line, lineColor: color, rows, barColor: null, indent: 0 });

const standard: Theme = {
  name: "standard",
  language: null,
  page: { orientation: "portrait", columns: null, cell: 20, margins: { left: 0.5, right: 0.5, top: 0.8, bottom: 0.7 }, gridlines: true },
  sheets: { cover: true, revisions: true, toc: true, tocDepth: 3, splitByChapter: true },
  numbering: "auto",
  text: { font: "ＭＳ ゴシック", size: 10, color: "000000" },
  headings: {
    h1: h(14, "1F4E79", "medium", 2), h2: h(12, "1F4E79", "thin", 2), h3: h(11, "000000", null, 1),
    h4: h(10.5, "000000", null, 1), h5: h(10.5, "000000", null, 1), h6: h(10.5, "000000", null, 1),
  },
  titles: { size: null, color: null, align: "center", line: null, lineColor: "000000" },
  revisions: { columns: null, rows: 0 },
  table: { head: "top", headFill: "DDEBF7", headColor: "000000", headBold: true, line: "thin", lineColor: "404040", sides: true, stripe: null, headRows: 1, headAlign: "center", indent: 0 },
  code: { fill: "F5F5F5", line: "thin", lineColor: "A6A6A6", inlineColor: "7F3F00" },
  quote: { fill: "F7F7F7", bar: "thick", barColor: "A6A6A6" },
  alerts: {
    note: { color: "1F5FA8", fill: "EEF4FB", barColor: "2F75C0" },
    tip: { color: "2E7031", fill: "EFF7EF", barColor: "4C9A50" },
    important: { color: "6B3FA0", fill: "F5F0FB", barColor: "8A5CC4" },
    warning: { color: "855900", fill: "FFF8E1", barColor: "E0A100" },
    caution: { color: "B3261E", fill: "FDF0EF", barColor: "D0362C" },
  },
  link: { color: "0563C1", showUrl: true },
  list: { bullets: ["・"] },
  cover: {
    layout: "center", titleSize: 24, subtitleSize: 18, titleColor: "000000", subtitleColor: "000000",
    line: "medium", lineColor: "1F4E79", fill: "1F4E79", accent: "5B9BD5", approval: [], parts: null, size: null, margins: null, style: null, header: null, footer: null,
  },
  mermaid: { theme: "neutral", variables: {} },
  labels: WORDS.ja.labels,
  ctrf: WORDS.ja.ctrf,
  header: { left: "{{title}} {{subtitle}}", center: "", right: "{{document_id}}" },
  footer: { left: "", center: "{{page}}", right: "" },
  sections: {},
  blocks: {},
  frames: {},
  excelTemplate: null,
};

type Json = Record<string, unknown>;
const isMap = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** 1 や true と書いても、そのまま文字として出す項目 */
const LETTERS = new Set(["text", "label", "dots"]);

/** failsafe で文字列として読んだ値を、テーマの型に戻す。色の 000000 や 1E4079 は、数に化けないよう文字列のまま残す */
export function coerce(v: unknown, key = ""): unknown {
  if (LETTERS.has(key) && (typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")))) return v;
  if (Array.isArray(v)) return v.map((x) => coerce(x));
  if (isMap(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, coerce(x, k)]));
  const isColor = /color|fill/i.test(key);
  if (v === "null" || v === "~" || (v === "" && isColor)) return null;
  if (isColor) return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
}

const plainAlert = { color: null, fill: null, barColor: null };

/** 白黒で印刷する前提のテーマ。色を使わず、線と太さで見分ける */
const mono: Json = {
  name: "mono",
  headings: {
    h1: { color: "000000", fill: "D9D9D9", line: null }, h2: { color: "000000", lineColor: "000000" },
  },
  table: { headFill: "D9D9D9", lineColor: "000000" },
  code: { fill: null, lineColor: "000000", inlineColor: "000000" },
  quote: { fill: null, bar: "double", barColor: "000000" },
  alerts: { note: plainAlert, tip: plainAlert, important: plainAlert, warning: plainAlert, caution: plainAlert },
  link: { color: "000000" },
  cover: { line: "double", lineColor: "000000" },
};

export const builtinThemes: Record<string, Json> = { standard, mono };

export function merge(base: Json, over: Json): Json {
  const out: Json = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isMap(v) && isMap(base[k]) ? merge(base[k] as Json, v) : v;
  return out;
}

/** 相対パスを、それが書かれていたファイルの場所からのパスに直す */
export function besides(file: string | undefined, path: string): string {
  if (!file || /^([\\/]|[a-z]:)/i.test(path)) return path;
  return file.slice(0, Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1) + path;
}

export type LoadFile = (path: string) => Promise<Uint8Array>;

/** 名前、YAML のパス、または差分のオブジェクトから、テーマを組み立てる。language は、テーマが言語を決めていないときに付ける言葉の言語 */
export async function resolveTheme(source: unknown, load: LoadFile, language: Lang = "ja"): Promise<Theme> {
  /** 重ねる順に並べた、standard との差分 */
  const collect = async (src: unknown, from: string | undefined, depth: number): Promise<Json[]> => {
    if (depth > 10) throw new SpecError("テーマの extends が循環しています", "The theme's extends goes round in a loop");
    if (src === undefined || src === "standard") return [];
    if (typeof src === "string") {
      if (Object.hasOwn(builtinThemes, src)) return [builtinThemes[src]!];
      const path = besides(from, src);
      let own: unknown;
      // JSON は YAML としても読めるので、.json のテーマも同じように使える
      try { own = coerce(parseYaml(new TextDecoder().decode(await load(path)), { schema: "failsafe" })); }
      catch (e) {
        const why = both(e), names = Object.keys(builtinThemes);
        throw new SpecError(`テーマ ${src} を読めません。組み込みのテーマは ${names.join("、")} です。\n${why.ja}`, `Can't read the theme ${src}. The built-in themes are ${names.join(" and ")}.\n${why.en}`);
      }
      return collect(own, path, depth + 1);
    }
    if (!isMap(src)) throw new SpecError("テーマは、名前か YAML のパスか、設定のまとまりで指定してください", "Give a theme as a name, the path of a YAML file, or a set of settings");
    const { extends: parent, $schema: _, ...own } = src;
    if (typeof own.excelTemplate === "string") own.excelTemplate = besides(from, own.excelTemplate);
    return [...await collect(parent, from, depth + 1), own];
  };
  const layers = await collect(source, undefined, 0);
  const wanted = layers.findLast((l) => l.language !== undefined)?.language;
  const { labels, ctrf } = WORDS[wanted === "ja" || wanted === "en" ? wanted : language];
  const result = checkedSchema.safeParse(layers.reduce(merge, { ...standard, labels, ctrf }));
  if (!result.success) {
    const { issues } = result.error, english = (i: typeof issues[number]) => (i.code === "custom" && i.params?.en as string) || (ENGLISH.get(i.message) ?? i.message);
    throw new SpecError(`テーマの設定に誤りがあります\n${issues.map((i) => `  ${i.path.join(".") || "(全体)"}: ${i.message}`).join("\n")}`,
      `The theme has mistakes\n${issues.map((i) => `  ${i.path.join(".") || "(root)"}: ${english(i)}`).join("\n")}`);
  }
  return result.data;
}
