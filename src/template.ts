// お客様指定などの xlsx を雛形として読む。表紙はそのまま写し、本文のシートからは
// {{body}} より上の行をページ枠として、方眼の大きさと印刷の設定と一緒に受け取る。
import { strFromU8, unzipSync } from "fflate";
import { SpecError, type Warn } from "./error.ts";
import { pngSize } from "./image.ts";
import type { Border, Cell, Edge, Font, Line, Picture, Run, Style } from "./xlsx.ts";

export interface TemplateSheet {
  name: string;
  cells: Map<string, Cell>;
  merges: { row: number; col: number; rows: number; cols: number }[];
  pictures: Picture[];
  colPx: number[]; rowPx: number[];
  orientation: "portrait" | "landscape"; paper: number;
  margins?: { left: number; right: number; top: number; bottom: number };
  header?: string; footer?: string; gridlines: boolean;
}

// ---- 小さな XML の読み取り。xlsx の中身に要る分だけで、接頭辞は無視する

interface Node { tag: string; attrs: Record<string, string>; kids: Node[]; text: string }
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, x?: string, d?: string, n?: string) =>
  x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(Number(d)) : ENT[n!] ?? m);

function parseXml(xml: string): Node {
  const root: Node = { tag: "", attrs: {}, kids: [], text: "" };
  const stack = [root];
  for (const m of xml.matchAll(/<!--[\s\S]*?-->|<[?!][^>]*>|<\/[^>]+>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g)) {
    const top = stack.at(-1)!;
    if (m[1]) {
      const node: Node = { tag: m[1].replace(/^.*:/, ""), attrs: {}, kids: [], text: "" };
      for (const a of m[2]!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]!] = decode(a[2] ?? a[3] ?? "");
      top.kids.push(node);
      if (!m[3]) stack.push(node);
    } else if (m[0].startsWith("</")) stack.pop();
    else if (!m[0].startsWith("<")) top.text += decode(m[0]);
  }
  return root;
}
const kid = (n: Node | undefined, ...path: string[]): Node | undefined =>
  path.reduce<Node | undefined>((x, tag) => x?.kids.find((k) => k.tag === tag), n);
const kids = (n: Node | undefined, tag: string): Node[] => n?.kids.filter((k) => k.tag === tag) ?? [];
function* deep(n: Node, tag: string): Generator<Node> { for (const k of n.kids) { if (k.tag === tag) yield k; yield* deep(k, tag); } }

/** r:id のような、ほかの部品への参照。接頭辞はファイルを作ったソフトによって違う */
const relId = (n: Node, name: "id" | "embed") => Object.entries(n.attrs).find(([k]) => k.endsWith(`:${name}`) && !k.startsWith("xmlns"))?.[1] ?? "";

// ---- 色

const INDEXED = ("000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF" +
  "800000008000000080808000800080008080C0C0C08080809999FF993366FFFFCCCCFFFF660066FF80800066CCCCCCFF" +
  "000080FF00FFFFFF0000FFFF8000808000000080800000FF00CCFFCCFFFFCCFFCCFFFF9999CCFFFF99CCCC99FFFFCC99" +
  "3366FF33CCCC99CC00FFCC00FF9900FF6600666699969696003366339966003300333300993300993366333399333333").match(/.{6}/g)!;

/** 明るさの調整。HSL の明度だけを動かすのと同じ結果になる */
function tint(hex: string, t: number): string {
  if (!t) return hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  const nl = t < 0 ? l * (1 + t) : l * (1 - t) + t;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const nc = (1 - Math.abs(2 * nl - 1)) * s;
  return [r, g, b].map((v) => {
    const x = d === 0 ? nl : nl + ((v - l) / d) * nc;
    return Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0").toUpperCase();
  }).join("");
}

// ----

export interface Template { sheets: TemplateSheet[] }

const EMU = 9525;

export function readTemplate(data: Uint8Array, warn: Warn): Template {
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(data); } catch { throw new SpecError("Excel の雛形を読めません。パスワードのない .xlsx にしてください", "Can't read the Excel template. Use an .xlsx file with no password"); }
  const xml = (path: string): Node | undefined => (zip[path] ? parseXml(strFromU8(zip[path])).kids[0] : undefined);
  const rels = (part: string): Map<string, string> => {
    const dir = part.slice(0, part.lastIndexOf("/") + 1);
    const node = xml(`${dir}_rels/${part.slice(dir.length)}.rels`);
    return new Map(kids(node, "Relationship").map((r) => [r.attrs.Id!, new URL(r.attrs.Target!, `file:///${dir}`).pathname.slice(1)]));
  };
  const book = xml("xl/workbook.xml");
  if (!book) throw new SpecError("Excel の雛形を読めません。.xlsx 形式のブックではないようです", "Can't read the Excel template. It doesn't seem to be an .xlsx workbook");
  const bookRels = rels("xl/workbook.xml");
  const part = (end: string) => [...bookRels.values()].find((p) => p.endsWith(end));

  const palette: string[] = [];
  const scheme = kid(xml(part("theme1.xml") ?? ""), "themeElements", "clrScheme");
  for (const tag of ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"]) {
    const c = kid(scheme, tag)?.kids[0];
    palette.push((c?.attrs.lastClr ?? c?.attrs.val ?? "000000").toUpperCase());
  }
  const colorOf = (n: Node | undefined): string | undefined => {
    if (!n || n.attrs.auto) return undefined;
    const { rgb, theme, indexed } = n.attrs;
    const base = rgb ? rgb.slice(-6).toUpperCase() : theme ? palette[Number(theme)] : indexed ? INDEXED[Number(indexed)] : undefined;
    return base && tint(base, Number(n.attrs.tint ?? 0));
  };
  const on = (n: Node | undefined) => n !== undefined && n.attrs.val !== "0" && n.attrs.val !== "false" && n.attrs.val !== "none";
  const fontOf = (n: Node | undefined): Font => ({
    name: (kid(n, "name") ?? kid(n, "rFont"))?.attrs.val, size: Number(kid(n, "sz")?.attrs.val ?? 11),
    bold: on(kid(n, "b")), italic: on(kid(n, "i")), strike: on(kid(n, "strike")), underline: on(kid(n, "u")),
    color: colorOf(kid(n, "color")) ?? "000000",
  });

  const css = xml(part("styles.xml") ?? "");
  const fonts = kids(kid(css, "fonts"), "font").map(fontOf);
  const fills = kids(kid(css, "fills"), "fill").map((f) => {
    const p = kid(f, "patternFill");
    return p && p.attrs.patternType !== "none" && p.attrs.patternType !== "gray125" ? colorOf(kid(p, "fgColor")) : undefined;
  });
  const borders = kids(kid(css, "borders"), "border").map((b): Border => {
    const edge = (tag: string): Edge | undefined => {
      const e = kid(b, tag);
      return e?.attrs.style && e.attrs.style !== "none" ? { line: e.attrs.style as Line, color: colorOf(kid(e, "color")) ?? "000000" } : undefined;
    };
    return { left: edge("left"), right: edge("right"), top: edge("top"), bottom: edge("bottom") };
  });
  const styles = kids(kid(css, "cellXfs"), "xf").map((x): Style => {
    const a = kid(x, "alignment")?.attrs ?? {};
    return {
      font: fonts[Number(x.attrs.fontId ?? 0)], fill: fills[Number(x.attrs.fillId ?? 0)], border: borders[Number(x.attrs.borderId ?? 0)],
      h: (a.horizontal ?? "general") as Style["h"], v: (a.vertical ?? "bottom") as Style["v"],
      wrap: a.wrapText === "1" || a.wrapText === "true", rotation: a.textRotation ? Number(a.textRotation) : undefined, indent: a.indent ? Number(a.indent) : undefined,
    };
  });

  const strings = kids(xml(part("sharedStrings.xml") ?? ""), "si").map(richText);
  function richText(si: Node): string | Run[] {
    const runs = kids(si, "r");
    if (!runs.length) return kid(si, "t")?.text ?? "";
    return runs.map((r) => ({ ...(kid(r, "rPr") ? fontOf(kid(r, "rPr")) : {}), text: kid(r, "t")?.text ?? "" }));
  }

  // 列幅は「標準フォントの数字いくつ分か」で書かれているので、その数字の幅を見積もって px に直す
  const digit = Math.round((fonts[0]?.size ?? 11) * 96 / 72 * (/calibri/i.test(fonts[0]?.name ?? "") ? 0.5 : 0.55));
  const px = (w: number) => Math.trunc(((256 * w + Math.trunc(128 / digit)) / 256) * digit);

  const areas = new Map<number, string>();
  for (const d of kids(kid(book, "definedNames"), "definedName")) if (d.attrs.name === "_xlnm.Print_Area") areas.set(Number(d.attrs.localSheetId), d.text);

  const sheets = kids(kid(book, "sheets"), "sheet").map((s, index): TemplateSheet | undefined => {
    const rid = relId(s, "id");
    const path = bookRels.get(rid);
    const ws = path ? xml(path) : undefined;
    if (!path || ws?.tag !== "worksheet") return undefined;
    const cells = new Map<string, Cell>();
    const heights = new Map<number, number>();
    let maxRow = 0, maxCol = 0;
    for (const row of kids(kid(ws, "sheetData"), "row")) {
      const r = Number(row.attrs.r) - 1;
      if (row.attrs.ht) heights.set(r, Math.round(Number(row.attrs.ht) * 96 / 72));
      for (const c of kids(row, "c")) {
        const at = parseRef(c.attrs.r!);
        const raw = kid(c, "v")?.text;
        const value = c.attrs.t === "s" ? strings[Number(raw)] : c.attrs.t === "inlineStr" ? richText(kid(c, "is")!) : raw;
        const style = styles[Number(c.attrs.s ?? 0)] ?? {};
        cells.set(`${at.row},${at.col}`, { value, style });
        const b = style.border;
        if (value || style.fill || b?.left || b?.right || b?.top || b?.bottom) { maxRow = Math.max(maxRow, at.row); maxCol = Math.max(maxCol, at.col); }
      }
    }
    const merges = kids(kid(ws, "mergeCells"), "mergeCell").map((m) => {
      const [a, b] = m.attrs.ref!.split(":").map(parseRef) as [Pos, Pos];
      maxRow = Math.max(maxRow, b.row); maxCol = Math.max(maxCol, b.col);
      return { row: a.row, col: a.col, rows: b.row - a.row + 1, cols: b.col - a.col + 1 };
    });
    const area = /\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(areas.get(index) ?? "");
    if (area) { maxCol = parseRef(area[3]! + area[4]!).col; maxRow = Math.max(maxRow, Number(area[4]) - 1); }

    const fmt = kid(ws, "sheetFormatPr")?.attrs ?? {};
    const colPx: number[] = Array.from({ length: maxCol + 1 }, () => (fmt.defaultColWidth ? px(Number(fmt.defaultColWidth)) : 8 * digit + 8));
    for (const c of kids(kid(ws, "cols"), "col")) if (c.attrs.width) {
      for (let i = Number(c.attrs.min) - 1; i < Math.min(Number(c.attrs.max), maxCol + 1); i++) colPx[i] = c.attrs.hidden === "1" ? 0 : px(Number(c.attrs.width));
    }
    const rowPx = Array.from({ length: maxRow + 1 }, (_, r) => heights.get(r) ?? Math.round(Number(fmt.defaultRowHeight ?? 15) * 96 / 72));

    const pictures: Picture[] = [];
    const drawing = kid(ws, "drawing");
    const dpath = drawing && rels(path).get(relId(drawing, "id"));
    const dnode = dpath ? xml(dpath) : undefined;
    if (dpath && dnode) {
      const images = rels(dpath);
      let skipped = [...deep(dnode, "sp"), ...deep(dnode, "graphicFrame"), ...deep(dnode, "cxnSp")].length;
      for (const anchor of dnode.kids) {
        const pic = kid(anchor, "pic");
        const from = kid(anchor, "from");
        if (!pic || !from) continue;
        const ext = kid(anchor, "ext") ?? kid(pic, "spPr", "xfrm", "ext");
        const blip = [...deep(pic, "blip")][0];
        const file = (blip && images.get(relId(blip, "embed"))) ?? "";
        const kind = /\.(png|jpe?g|gif)$/i.exec(file)?.[1]?.toLowerCase();
        if (!kind || !ext || !zip[file]) { skipped++; continue; }
        const size = kind === "png" ? pngSize(zip[file]) : undefined;
        pictures.push({
          row: Number(kid(from, "row")?.text), col: Number(kid(from, "col")?.text), offsetX: Number(kid(from, "colOff")?.text ?? 0) / EMU, offsetY: Number(kid(from, "rowOff")?.text ?? 0) / EMU,
          width: Number(ext.attrs.cx) / EMU || size?.width || 1, height: Number(ext.attrs.cy) / EMU || size?.height || 1,
          data: zip[file], ext: kind === "png" || kind === "gif" ? kind : "jpeg", alt: kid(pic, "nvPicPr", "cNvPr")?.attrs.descr ?? "",
          ...(anchor.tag === "twoCellAnchor" && (anchor.attrs.editAs ?? "twoCell") === "twoCell" && { cling: true }),
        });
      }
      if (skipped) warn(`雛形のシート「${s.attrs.name}」にある図形、テキストボックス、グラフなど ${skipped} 個は写せません。セルか PNG の画像にしてください`, `The template sheet "${s.attrs.name}" has ${skipped} shapes, text boxes or charts that can't be copied. Use cells or PNG images instead`);
    }
    if (kids(ws, "conditionalFormatting").length || kid(ws, "dataValidations")) warn(`雛形のシート「${s.attrs.name}」の条件付き書式と入力規則は写しません`, `Conditional formatting and data validation on the template sheet "${s.attrs.name}" are not copied`);

    const setup = kid(ws, "pageSetup")?.attrs ?? {};
    const m = kid(ws, "pageMargins")?.attrs;
    return {
      name: s.attrs.name!, cells, merges, pictures, colPx, rowPx,
      orientation: setup.orientation === "landscape" ? "landscape" : "portrait", paper: Number(setup.paperSize ?? 9),
      margins: m && { left: Number(m.left), right: Number(m.right), top: Number(m.top), bottom: Number(m.bottom) },
      header: kid(ws, "headerFooter", "oddHeader")?.text, footer: kid(ws, "headerFooter", "oddFooter")?.text,
      gridlines: kid(ws, "sheetViews", "sheetView")?.attrs.showGridLines !== "0",
    };
  });
  return { sheets: sheets.filter((s) => s !== undefined) };
}

interface Pos { row: number; col: number }
function parseRef(ref: string): Pos {
  const [, letters, digits] = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref)!;
  return { row: Number(digits) - 1, col: [...letters!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 };
}
