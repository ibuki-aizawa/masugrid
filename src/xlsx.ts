// 必要な部分だけの xlsx 書き出し。セル、結合、書式、画像、リンク、印刷設定を扱う。
import { strToU8, zipSync, type Zippable } from "fflate";

export interface Font { name?: string; size?: number; bold?: boolean; italic?: boolean; strike?: boolean; underline?: boolean; color?: string }
export type Line = "thin" | "medium" | "thick" | "hair" | "dotted" | "double";
export interface Edge { line: Line; color: string }
export interface Border { left?: Edge; right?: Edge; top?: Edge; bottom?: Edge }
export interface Style {
  font?: Font; fill?: string; border?: Border;
  h?: "general" | "left" | "center" | "right"; v?: "top" | "center" | "bottom"; wrap?: boolean;
  rotation?: number; indent?: number;
}
export interface Run extends Font { text: string }
export interface Cell { value?: string | Run[]; style: Style }
export interface Picture {
  row: number; col: number; offsetX: number; offsetY?: number; width: number; height: number; // 位置はセル、大きさは px
  data: Uint8Array; ext: "png" | "jpeg" | "gif"; alt: string;
  cling?: boolean; // 右下もセルに留める。列の幅は開く環境で少し変わるので、端から端まで引いた線などが、セルとずれないようにする
}
export interface Link { row: number; col: number; rows: number; cols: number; url?: string; location?: string }
export interface SheetData {
  name: string; rowCount: number;
  cells: Map<string, Cell>; // "行,列"。どちらも 0 始まり
  merges: { row: number; col: number; rows: number; cols: number }[];
  pictures: Picture[]; links: Link[]; breaks: number[]; firstPage: number;
  header?: string; footer?: string;
  layout: Layout;
}
/** シートのマスの大きさと印刷の設定 */
export interface Layout {
  columns: number; cellW: number; cellH: number; // px
  colPx?: number[]; rowPx?: number[]; // そろっていない列と行だけ、個別に指定する
  titleRows: number; // 印刷のときに毎ページの先頭に繰り返す行の数
  gridlines: boolean; orientation: "portrait" | "landscape"; paper: number;
  margins: { left: number; right: number; top: number; bottom: number }; // インチ
}
export interface BookOptions { font: Font; title: string; author: string; /** 画像の名前。後ろに番号が付く */ picture?: string }

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function esc(s: string): string {
  return s
    // XML に書けない制御文字は落とす
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function colName(col: number): string {
  let s = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export const ref = (row: number, col: number) => `${colName(col)}${row + 1}`;
const area = (r: { row: number; col: number; rows: number; cols: number }) =>
  r.rows === 1 && r.cols === 1 ? ref(r.row, r.col) : `${ref(r.row, r.col)}:${ref(r.row + r.rows - 1, r.col + r.cols - 1)}`;

/** 同じ XML を1つにまとめ、番号で参照する */
class Pool {
  readonly items: string[] = [];
  readonly #index = new Map<string, number>();
  constructor(...initial: string[]) { for (const i of initial) this.add(i); }
  add(xml: string): number {
    let i = this.#index.get(xml);
    if (i === undefined) { i = this.items.length; this.items.push(xml); this.#index.set(xml, i); }
    return i;
  }
  xml(tag: string): string { return `<${tag} count="${this.items.length}">${this.items.join("")}</${tag}>`; }
}

function fontXml(f: Font, nameTag: "name" | "rFont"): string {
  const flags = `${f.bold ? "<b/>" : ""}${f.italic ? "<i/>" : ""}${f.strike ? "<strike/>" : ""}`;
  const color = `<color rgb="FF${esc(f.color ?? "000000")}"/>`;
  const size = `<sz val="${f.size}"/>`;
  const u = f.underline ? "<u/>" : "";
  const name = `<${nameTag} val="${esc(f.name!)}"/>`;
  // 要素の順番はスキーマで決まっていて、スタイルと文字単位の書式で異なる
  return nameTag === "name" ? `${flags}${u}${size}${color}${name}` : `${name}${flags}${color}${size}${u}`;
}

class Styles {
  // 列幅は標準スタイルの数字の幅で決まる。Calibri 11 は 7px と分かっているので固定する
  readonly fonts = new Pool('<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>');
  readonly fills = new Pool('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>');
  readonly borders = new Pool("<border><left/><right/><top/><bottom/><diagonal/></border>");
  readonly xfs = new Pool('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
  readonly #base: Font;
  constructor(base: Font) { this.#base = base; }

  id(s: Style): number {
    const font = this.fonts.add(`<font>${fontXml({ ...this.#base, ...s.font }, "name")}</font>`);
    const fill = s.fill ? this.fills.add(`<fill><patternFill patternType="solid"><fgColor rgb="FF${esc(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const b = s.border;
    const side = (name: "left" | "right" | "top" | "bottom") =>
      b?.[name] ? `<${name} style="${esc(b[name].line)}"><color rgb="FF${esc(b[name].color)}"/></${name}>` : `<${name}/>`;
    const border = b ? this.borders.add(`<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`) : 0;
    const align = `<alignment horizontal="${esc(s.h ?? "left")}" vertical="${esc(s.v ?? "center")}"${s.rotation ? ` textRotation="${s.rotation}"` : ""}${s.wrap ? ' wrapText="1"' : ""}${s.indent ? ` indent="${s.indent}"` : ""}/>`;
    // numFmt 49 は文字列。編集しても「1-2」などが日付に化けない
    return this.xfs.add(`<xf numFmtId="49" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`);
  }

  xml(): string {
    return `${HEAD}<styleSheet xmlns="${NS}">${this.fonts.xml("fonts")}${this.fills.xml("fills")}${this.borders.xml("borders")}` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `${this.xfs.xml("cellXfs")}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const t = (s: string) => `<t xml:space="preserve">${esc(s)}</t>`;

function stringXml(value: string | Run[], cellFont: Font): string {
  if (typeof value === "string") return `<si>${t(value)}</si>`;
  return `<si>${value.map(({ text, ...f }) => `<r><rPr>${fontXml({ ...cellFont, ...f }, "rFont")}</rPr>${t(text)}</r>`).join("")}</si>`;
}

const EMU = 9525; // 1px (96dpi)

export function writeXlsx(sheets: SheetData[], book: BookOptions): Uint8Array {
  const files: Zippable = {};
  const put = (path: string, xml: string) => { files[path] = strToU8(xml); };
  const styles = new Styles(book.font);
  const strings = new Pool();
  const baseStyle = styles.id({});
  let stringCount = 0, media = 0, drawings = 0;
  const types: string[] = [];
  const imageExts = new Set<string>();

  sheets.forEach((s, si) => {
    const n = si + 1;
    const o = s.layout;
    const rels: string[] = [];
    const rel = (type: string, target: string, external = false) => {
      rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${RNS}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ""}/>`);
      return `rId${rels.length}`;
    };

    const byRow = new Map<number, [number, Cell][]>();
    for (const [key, cell] of s.cells) {
      const [r, c] = key.split(",").map(Number) as [number, number];
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r)!.push([c, cell]);
    }
    o.rowPx?.forEach((_, r) => { if (!byRow.has(r)) byRow.set(r, []); });
    const rows = [...byRow].sort((a, b) => a[0] - b[0]).map(([r, cells]) => {
      const xml = cells.sort((a, b) => a[0] - b[0]).map(([c, cell]) => {
        const style = styles.id(cell.style);
        if (cell.value === undefined || cell.value.length === 0) return `<c r="${ref(r, c)}" s="${style}"/>`;
        stringCount++;
        const idx = strings.add(stringXml(cell.value, { ...book.font, ...cell.style.font }));
        return `<c r="${ref(r, c)}" s="${style}" t="s"><v>${idx}</v></c>`;
      }).join("");
      return `<row r="${r + 1}" ht="${(o.rowPx?.[r] ?? o.cellH) * 0.75}" customHeight="1">${xml}</row>`;
    }).join("");

    const links = s.links.map((l) => l.url
      ? `<hyperlink ref="${area(l)}" r:id="${rel("hyperlink", l.url, true)}"/>`
      : `<hyperlink ref="${area(l)}" location="${esc(l.location!)}"/>`).join("");

    let drawing = "";
    if (s.pictures.length) {
      const d = ++drawings;
      const drels: string[] = [];
      const anchors = s.pictures.map((p, i) => {
        const file = `image${++media}.${p.ext}`;
        files[`xl/media/${file}`] = [p.data, { level: 0 }];
        imageExts.add(p.ext);
        drels.push(`<Relationship Id="rId${i + 1}" Type="${RNS}/image" Target="../media/${file}"/>`);
        const mark = (at: number, n: number, px: (i: number) => number): [number, number] => { let i = 0; while (i < n && at >= px(i)) at -= px(i++); return [i, Math.round(at * EMU)]; };
        const before = (n: number, px: (i: number) => number) => Array.from({ length: n }, (_, i) => px(i)).reduce((a, b) => a + b, 0), wide = (i: number) => o.colPx?.[i] ?? o.cellW, high = (i: number) => o.rowPx?.[i] ?? o.cellH;
        const [col, colOff] = mark(before(p.col, wide) + p.offsetX + p.width, o.colPx?.length ?? o.columns, wide), [row, rowOff] = mark(before(p.row, high) + (p.offsetY ?? 0) + p.height, Math.max(s.rowCount, p.row + 1), high);
        const kind = p.cling ? "twoCellAnchor" : "oneCellAnchor";
        return `<xdr:${kind}><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>${Math.round(p.offsetX * EMU)}</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>${Math.round((p.offsetY ?? 0) * EMU)}</xdr:rowOff></xdr:from>` +
          (p.cling ? `<xdr:to><xdr:col>${col}</xdr:col><xdr:colOff>${colOff}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${rowOff}</xdr:rowOff></xdr:to>` : `<xdr:ext cx="${Math.round(p.width * EMU)}" cy="${Math.round(p.height * EMU)}"/>`) +
          `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="${book.picture ?? "図"} ${i + 1}" descr="${esc(p.alt)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
          `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
          `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(p.width * EMU)}" cy="${Math.round(p.height * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:${kind}>`;
      }).join("");
      put(`xl/drawings/drawing${d}.xml`, `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RNS}">${anchors}</xdr:wsDr>`);
      put(`xl/drawings/_rels/drawing${d}.xml.rels`, `${HEAD}<Relationships xmlns="${REL}">${drels.join("")}</Relationships>`);
      types.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
      drawing = `<drawing r:id="${rel("drawing", `../drawings/drawing${d}.xml`)}"/>`;
    }

    const chars = (px: number) => Math.round((px / 7) * 256) / 256;
    const width = chars(o.cellW);
    const m = o.margins;
    // 横は必ず1ページに収める。縦は、1ページのシートなら1、改ページのあるシートなら 0(自動)にする。
    // 縦にページ数を指定すると、Excel は手動の改ページを無視する
    // 要素の順番はスキーマで決まっている
    put(`xl/worksheets/sheet${n}.xml`, `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${RNS}">` +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      `<dimension ref="A1:${ref(Math.max(0, s.rowCount - 1), o.columns - 1)}"/>` +
      `<sheetViews><sheetView${o.gridlines ? "" : ' showGridLines="0"'}${si === 0 ? ' tabSelected="1"' : ""} workbookViewId="0"/></sheetViews>` +
      `<sheetFormatPr defaultColWidth="${width}" defaultRowHeight="${o.cellH * 0.75}" customHeight="1"/>` +
      `<cols>${o.colPx
        ? o.colPx.map((px, i) => `<col min="${i + 1}" max="${i + 1}" width="${chars(px)}" style="${baseStyle}"${px ? "" : ' hidden="1"'} customWidth="1"/>`).join("")
        : `<col min="1" max="${o.columns}" width="${width}" style="${baseStyle}" customWidth="1"/>`}</cols>` +
      `<sheetData>${rows}</sheetData>` +
      (s.merges.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((r) => `<mergeCell ref="${area(r)}"/>`).join("")}</mergeCells>` : "") +
      (links ? `<hyperlinks>${links}</hyperlinks>` : "") +
      '<printOptions horizontalCentered="1"/>' +
      `<pageMargins left="${m.left}" right="${m.right}" top="${m.top}" bottom="${m.bottom}" header="0.3" footer="0.3"/>` +
      `<pageSetup paperSize="${o.paper}" firstPageNumber="${s.firstPage}" fitToWidth="1" fitToHeight="${s.breaks.length ? 0 : 1}" orientation="${o.orientation}" useFirstPageNumber="1"/>` +
      (s.header || s.footer ? `<headerFooter>${s.header ? `<oddHeader>${esc(s.header)}</oddHeader>` : ""}${s.footer ? `<oddFooter>${esc(s.footer)}</oddFooter>` : ""}</headerFooter>` : "") +
      (s.breaks.length ? `<rowBreaks count="${s.breaks.length}" manualBreakCount="${s.breaks.length}">${s.breaks.map((b) => `<brk id="${b}" max="16383" man="1"/>`).join("")}</rowBreaks>` : "") +
      `${drawing}</worksheet>`);
    if (rels.length) put(`xl/worksheets/_rels/sheet${n}.xml.rels`, `${HEAD}<Relationships xmlns="${REL}">${rels.join("")}</Relationships>`);
    types.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
  });

  const quoted = (s: string) => `'${s.replaceAll("'", "''")}'`;
  const names = sheets.map((s, i) => {
    const name = (kind: string, value: string) => `<definedName name="_xlnm.${kind}" localSheetId="${i}">${esc(`${quoted(s.name)}!${value}`)}</definedName>`;
    const { columns, titleRows } = s.layout;
    return name("Print_Area", `$A$1:$${colName(columns - 1)}$${Math.max(1, s.rowCount)}`) + (titleRows ? name("Print_Titles", `$1:$${titleRows}`) : "");
  }).join("");
  put("xl/workbook.xml", `${HEAD}<workbook xmlns="${NS}" xmlns:r="${RNS}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews>` +
    `<sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>` +
    `<definedNames>${names}</definedNames></workbook>`);
  const k = sheets.length;
  put("xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="${REL}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RNS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}` +
    `<Relationship Id="rId${k + 1}" Type="${RNS}/styles" Target="styles.xml"/><Relationship Id="rId${k + 2}" Type="${RNS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  put("xl/styles.xml", styles.xml());
  put("xl/sharedStrings.xml", `${HEAD}<sst xmlns="${NS}" count="${stringCount}" uniqueCount="${strings.items.length}">${strings.items.join("")}</sst>`);
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  put("docProps/core.xml", `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${esc(book.title)}</dc:title><dc:creator>${esc(book.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`);
  put("_rels/.rels", `${HEAD}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${RNS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  put("[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    [...imageExts].map((e) => `<Default Extension="${e}" ContentType="image/${e}"/>`).join("") +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    `${types.join("")}</Types>`);
  // 先頭に置くと、中身を読まずに種類を判定する道具でも xlsx と分かる
  const { "[Content_Types].xml": contentTypes, ...rest } = files;
  return zipSync({ "[Content_Types].xml": contentTypes!, ...rest });
}
