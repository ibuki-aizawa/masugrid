// テーマの cover.parts と frames から、表紙とページ枠を組み立てる。できあがりは Excel の雛形を読んだものと同じ形で、そのあとの扱いも同じになる。
import { circle, doublesBack, draw, path, type Layer, type Point } from "./figure.ts";
import type { TemplateSheet } from "./template.ts";
import type { PartStyle, Theme, ThemePart } from "./theme.ts";
import type { Border, Cell, Edge, Style } from "./xlsx.ts";

type Side = "left" | "right" | "top" | "bottom";
type Where = (string | number)[];
export interface Problem { path: Where; message: string; en: string }
type Say = (path: Where, ...message: readonly [ja: string, en: string]) => void;
/** path と circle で使える項目。box で使えないのは path、circle、width、round */
const KEYS = { path: ["path", "width", "round", "color"], circle: ["circle", "width", "color", "fill", "step", "count", "repeat"] } as const;
const SIDES: Side[] = ["left", "right", "top", "bottom"];

class Board {
  readonly cells = new Map<string, Cell & { style: { border?: Border } }>();
  readonly merges: TemplateSheet["merges"] = [];
  readonly pictures: TemplateSheet["pictures"] = [];
  /** 文字を入れたマスと、それを置いた部品の番号 */
  readonly #letters = new Map<string, number>();
  readonly theme: Theme;
  readonly cols: number;
  readonly rows: number;
  readonly style: PartStyle;
  readonly say: Say;
  /** 誤りを探すだけのときは、画像を描かない */
  readonly dry: boolean;
  constructor(theme: Theme, cols: number, rows: number, style: PartStyle | null | undefined, say: Say, dry: boolean) {
    this.theme = theme; this.cols = cols; this.rows = rows; this.style = style ?? {}; this.say = say; this.dry = dry;
  }

  cell(row: number, col: number): Cell {
    const key = `${row},${col}`;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, c = { style: {} });
    return c;
  }

  /** マスのまわりに線を引く。前に引いた線のうち、引かない辺のものは残す */
  edges(row: number, col: number, rows: number, cols: number, edge: Edge, sides: readonly Side[]): void {
    const set = (r: number, c: number, side: Side) => { const { style } = this.cell(r, c); style.border = { ...style.border, [side]: edge }; };
    for (let r = row; r < row + rows; r++) { if (sides.includes("left")) set(r, col, "left"); if (sides.includes("right")) set(r, col + cols - 1, "right"); }
    for (let c = col; c < col + cols; c++) { if (sides.includes("top")) set(row, c, "top"); if (sides.includes("bottom")) set(row + rows - 1, c, "bottom"); }
  }

  /** 塗る。範囲の内側にある線は消し、まわりの線は残す */
  fill(row: number, col: number, rows: number, cols: number, color: string): void {
    for (let r = row; r < row + rows; r++) for (let c = col; c < col + cols; c++) {
      const { style } = this.cell(r, c), b = style.border;
      style.fill = color;
      if (b) style.border = { left: c > col ? undefined : b.left, right: c < col + cols - 1 ? undefined : b.right, top: r > row ? undefined : b.top, bottom: r < row + rows - 1 ? undefined : b.bottom };
    }
  }

  letters(n: number, row: number, col: number, rows: number, cols: number, value: string, style: Style): void {
    for (let r = row; r < row + rows; r++) for (let c = col; c < col + cols; c++) {
      const key = `${r},${c}`, other = this.#letters.get(key);
      if (other !== undefined) return this.say([n, "box"], `文字を置く範囲が、${other === n ? "同じ部品の、ほかの文字" : `${other + 1}番目の部品の文字`}と重なっています。範囲か step を直してください`, `the text area overlaps ${other === n ? "other text in the same part" : `the text of part ${other + 1}`}. Change the area or step`);
      this.#letters.set(key, n);
      this.cell(r, c);
    }
    const cell = this.cell(row, col);
    cell.value = value;
    Object.assign(cell.style, style);
    if (rows * cols > 1) this.merges.push({ row, col, rows, cols });
  }

  /** 並べる位置。i と j は、横と縦の何番目か */
  spots(p: ThemePart, n: number, size?: [number, number]): { dx: number; dy: number; i: number; j: number }[] {
    const lists = [p.text, p.label].filter((v) => Array.isArray(v)).map((v) => v.length);
    if (new Set(p.count === undefined ? lists : [...lists, p.count]).size > 1) this.say([n], `text と label と count の数が合いません(${[...lists, ...(p.count === undefined ? [] : [p.count])].join("、")})。同じ数にしてください`, `text, label and count have different numbers of items (${[...lists, ...(p.count === undefined ? [] : [p.count])].join(", ")}). Make them the same`);
    const total = lists.length ? Math.min(...lists) : p.count;
    if (total !== undefined && p.repeat) this.say([n, "repeat"], "count や、リストにした text とは一緒に使えません。どちらかにしてください", "can't be used with count or with a list of text. Use one or the other");
    const step = p.step ?? (p.repeat ? size : undefined);
    if (!step) {
      if ((total ?? 1) > 1 || p.repeat) this.say([n, "step"], "ずらすマスの数を、step: [横, 縦] で書いてください", "set how many cells to move each one, as step: [across, down]");
      return [{ dx: 0, dy: 0, i: 0, j: 0 }];
    }
    const [dx, dy] = step as [number, number];
    if (!dx && !dy) this.say([n, "step"], "横か縦のどちらかは、0以外にしてください", "across or down must be other than 0");
    if (size && !(Number.isInteger(dx) && Number.isInteger(dy))) this.say([n, "step"], "box は、マスの途中にはずらせません。整数で書いてください", "a box can't be moved to the middle of a cell. Use whole numbers");
    if (total !== undefined) return Array.from({ length: total }, (_, k) => ({ dx: k * dx, dy: k * dy, i: dx ? k : 0, j: dy ? k : 0 }));
    const [nx, ny] = p.repeat ?? [1, 1];
    return Array.from({ length: nx! * ny! }, (_, k) => ({ dx: (k % nx!) * dx, dy: Math.floor(k / nx!) * dy, i: k % nx!, j: Math.floor(k / nx!) }));
  }

  part(p: ThemePart, n: number): void {
    const kinds = (["box", "path", "circle"] as const).filter((k) => p[k]);
    if (kinds.length !== 1) return this.say([n], "box、path、circle のどれか1つを書いてください", "use one of box, path or circle");
    const kind = kinds[0]!, used = Object.keys(p).filter((k) => p[k as keyof ThemePart] !== undefined);
    const odd = used.filter((k) => (kind === "box" ? k === "width" || k === "round" : !(KEYS[kind] as readonly string[]).includes(k)));
    if (odd.length) return this.say([n, odd[0]!], `${kind} と一緒には使えません`, `can't be used with ${kind}`);
    if (kind === "box") this.box(p, n); else this.figure(p, n);
  }

  box(p: ThemePart, n: number): void {
    const { theme, style } = this, [x, y, w, h] = p.box as [number, number, number, number];
    if (!w || !h) return this.say([n, "box"], "幅と高さは、1以上にしてください", "width and height must be 1 or more");
    if (p.text === undefined && p.label === undefined && !p.fill && !p.line && !p.dots) return this.say([n], "text、label、fill、line、dots のどれかを書いてください", "use at least one of text, label, fill, line or dots");
    if (!p.line && (p.edges || p.lineColor)) return this.say([n], "罫線の種類を、line で書いてください", "set the border style with line");
    if (p.label !== undefined && p.text !== undefined && h < 2) return this.say([n, "box"], "label と text の両方を入れるには、高さを2以上にしてください", "to hold both label and text, the height must be 2 or more");
    if (p.dots && (p.text !== undefined || p.label !== undefined)) return this.say([n, "dots"], "text や label とは分けて、別の部品にしてください", "make this a separate part from text and label");
    const dots = p.dots?.replace(/\s+$/, "").split(/\r?\n/), across = Math.max(0, ...(dots ?? []).map((l) => l.length));
    if (dots && (across > w || dots.length > h)) return this.say([n, "dots"], `絵の大きさ(${across}×${dots.length})が、box の大きさ(${w}×${h})に入りません`, `the drawing (${across}×${dots.length}) doesn't fit in the box (${w}×${h})`);
    const font = { name: p.font ?? style.font ?? theme.text.font, size: p.size ?? style.size ?? theme.text.size, bold: p.bold ?? false, color: p.color ?? style.color ?? theme.text.color };
    const small = style.label ?? {}, place: Style = { h: p.align ?? "left", v: p.valign ?? "center", indent: p.indent, rotation: p.vertical ? 255 : undefined };
    const spots = this.spots(p, n, [w, h]), pick = (v: string | string[] | undefined, k: number) => (Array.isArray(v) ? v[k] : v);
    for (const [k, { dx, dy, i, j }] of spots.entries()) {
      const [row, col] = [y + dy, x + dx], text = pick(p.text, k), label = pick(p.label, k);
      if (row < 0 || col < 0 || row + h > this.rows || col + w > this.cols) return this.say([n, "box"], `${spots.length > 1 ? `${k + 1}個目が、` : ""}${this.range}からはみ出しています`, `${spots.length > 1 ? `item ${k + 1} ` : ""}goes outside ${this.area}`);
      dots?.forEach((l, r) => [...l].forEach((ch, c) => { if (!/[\s.]/.test(ch)) { const [u, v] = [Math.floor(w / across), Math.floor(h / dots.length)]; this.fill(row + r * v, col + c * u, v, u, font.color); } }));
      if (p.fill) this.fill(row, col, h, w, p.fill);
      const head = label === undefined ? 0 : text === undefined ? h : 1;
      if (label !== undefined) this.letters(n, row, col, head, w, label, { ...place, font: { ...font, size: Math.max(6, font.size - 2), bold: false, ...small } });
      if (text !== undefined) this.letters(n, row + head, col, h - head, w, text, { ...place, font, wrap: h - head > 1 && !p.vertical });
      if (p.line) {
        const sides = p.edges?.flatMap((e) => (e === "inner" ? [...(i ? ["left" as const] : []), ...(j ? ["top" as const] : [])] : [e])) ?? SIDES;
        this.edges(row, col, h, w, { line: p.line, color: p.lineColor ?? style.lineColor ?? theme.text.color }, sides);
      }
    }
  }

  /** 線と丸。画像にして貼る */
  figure(p: ThemePart, n: number): void {
    const color = p.color ?? this.style.color ?? this.theme.text.color, width = p.width ?? 2, px = this.theme.page.cell;
    const inside = (x: number, y: number, r = 0) => x - r >= 0 && y - r >= 0 && x + r <= this.cols && y + r <= this.rows;
    const paste = (layers: Layer[], cling: boolean) => {
      if (this.dry) return;
      const d = draw(layers, { width: this.cols * px, height: this.rows * px }), col = Math.floor(d.x / px), row = Math.floor(d.y / px);
      // 列の幅は、開く環境で少し変わる。長い線は右下もマスに留めて、端がずれないようにする
      this.pictures.push({ row, col, offsetX: d.x - col * px, offsetY: d.y - row * px, width: d.width, height: d.height, data: d.data, ext: "png", alt: "", ...(cling && { cling }) });
    };
    if (p.path) {
      const points = p.path as Point[];
      for (const [i, [x, y]] of points.entries()) {
        if (!inside(x, y)) return this.say([n, "path", i], `${this.range}からはみ出しています`, `goes outside ${this.area}`);
        const a = points[i - 1], c = points[i + 1];
        if (a && a[0] === x && a[1] === y) return this.say([n, "path", i], "すぐ前の点と同じ場所です", "this is the same point as the one before it");
        if (a && c && doublesBack(a, [x, y], c)) return this.say([n, "path", i], "線が、来た方へ折り返しています。別の path に分けてください", "the line turns back on itself. Split it into another path");
      }
      return paste(path(points.map(([x, y]): Point => [x * px, y * px]), width, (p.round ?? 0) * px, color), true);
    }
    const [x, y, r] = p.circle as [number, number, number];
    if (!r) return this.say([n, "circle"], "半径は、0より大きくしてください", "the radius must be more than 0");
    for (const [k, { dx, dy }] of this.spots(p, n).entries()) {
      if (!inside(x + dx, y + dy, r)) return this.say([n, "circle"], `${k ? `${k + 1}個目が、` : ""}${this.range}からはみ出しています`, `${k ? `item ${k + 1} ` : ""}goes outside ${this.area}`);
      paste(circle((x + dx) * px, (y + dy) * px, r * px, width, color, p.fill), false);
    }
  }

  get range(): string { return `${this.cols}×${this.rows} マスの範囲`; }
  get area(): string { return `the ${this.cols}×${this.rows} cells`; }

  sheet(name: string, rows = this.rows): TemplateSheet {
    const { cell, orientation, gridlines } = this.theme.page;
    const { cells, merges, pictures } = this;
    return { name, cells, merges, pictures, colPx: Array<number>(this.cols).fill(cell), rowPx: Array<number>(rows).fill(cell), orientation, paper: 9, gridlines };
  }
}

function build(theme: Theme, say: Say, dry: boolean): { cover?: TemplateSheet; frames: TemplateSheet[] } {
  const { cover: look, page, labels } = theme;
  let cover: TemplateSheet | undefined;
  if (look.parts && !look.size) say(["cover", "size"], "parts で作る表紙の大きさを、size: [横, 縦] のマスの数で書いてください。A4 の縦は [40, 57]、横は [60, 40] が目安です", "set the size of the cover made with parts as size: [across, down], in cells. For A4, try [40, 57] for portrait and [60, 40] for landscape");
  else if (look.parts) {
    const b = new Board(theme, look.size![0]!, look.size![1]!, look.style, (at, ...m) => say(["cover", "parts", ...at], ...m), dry);
    look.parts.forEach((p, n) => b.part(p, n));
    cover = { ...b.sheet(labels.cover), margins: { ...page.margins, ...look.margins } };
  }
  const cols = page.columns ?? (page.orientation === "landscape" ? 60 : 40);
  const frames = Object.entries(theme.frames).flatMap(([name, f]) => {
    const [left, top, width] = f.body as [number, number, number];
    const wrong: readonly [ja: string, en: string] | undefined = left + width > cols ? [`本文の右端が、ページの ${cols} マスからはみ出しています`, `the right edge of the body goes outside the ${cols} cells of the page`]
      : width < 20 ? ["本文の幅は、20 マス以上にしてください", "the body must be at least 20 cells wide"] : undefined;
    if (wrong) { say(["frames", name, "body"], ...wrong); return []; }
    if (!f.line && (f.edges || f.lineColor)) say(["frames", name], "線の種類を、line で書いてください", "set the line style with line");
    const b = new Board(theme, cols, top, f.style, (at, ...m) => say(["frames", name, "parts", ...at], ...m), dry);
    // まわりの線は部品より先に引く。部品で、上の辺だけを細くするようなことができる
    if (f.line) b.edges(0, 0, top + 1, cols, { line: f.line, color: f.lineColor ?? f.style?.lineColor ?? theme.text.color }, f.edges ?? SIDES);
    f.parts.forEach((p, n) => b.part(p, n));
    b.cell(top, left).value = "{{body}}";
    b.merges.push({ row: top, col: left, rows: 1, cols: width });
    return [{ ...b.sheet(name, top + 1), margins: page.margins }];
  });
  return { cover, frames };
}

/** cover.parts と frames の誤り。テーマを読むときに確かめる */
export function problemsOf(theme: Theme): Problem[] {
  const out: Problem[] = [];
  build(theme, (path, message, en) => out.push({ path, message, en }), true);
  return out;
}

/** cover.parts と frames で作る、表紙とページ枠 */
export const drawnSheets = (theme: Theme): { cover?: TemplateSheet; frames: TemplateSheet[] } => build(theme, () => {}, false);
