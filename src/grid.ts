// 方眼1枚分の組み立て。行を上から順に使い、図や表の途中で切れないように改ページを決める。
import type { Border, Cell, Layout, Link, Picture, Run, SheetData, Style } from "./xlsx.ts";

export interface Rect { row: number; col: number; rows: number; cols: number }

export class Grid {
  readonly cells = new Map<string, Cell>();
  readonly merges: Rect[] = [];
  readonly pictures: Picture[] = [];
  readonly links: Link[] = [];
  readonly breaks: number[] = [];
  /** 次に書く行 */
  row = 0;
  #pageStart = 0;
  readonly name: string;
  readonly layout: Layout;
  /** 1ページに置ける行数。繰り返す行は含まない */
  readonly pageRows: number;
  /** 途中で改ページしても、ページの下端まで行を使う。ページ枠の高さをそろえるため */
  fullPages = false;
  /** このシートだけ変える、標準の文字 */
  font: Style["font"];

  constructor(name: string, layout: Layout, pageRows: number) {
    this.name = name;
    this.layout = layout;
    this.pageRows = pageRows;
    this.row = this.#pageStart = layout.titleRows;
  }

  get pages(): number { return this.breaks.length + 1; }
  /** いま書いているページの、シート内での番号(0 始まり) */
  get page(): number { return this.breaks.length; }
  get atPageTop(): boolean { return this.row === this.#pageStart; }

  pageBreak(): void {
    if (this.atPageTop) return;
    this.fillPage();
    this.breaks.push(this.row);
    this.#pageStart = this.row;
  }

  /** 最後の改ページのあとに何も書かれていなければ取り消す。白紙のページを作らないため */
  trim(): void {
    if (!this.breaks.length || !this.atPageTop) return;
    this.breaks.pop();
    this.#pageStart = this.breaks.at(-1) ?? this.layout.titleRows;
  }

  fillPage(): void {
    if (this.fullPages) this.row = Math.max(this.row, this.#pageStart + this.pageRows);
  }

  /** rows 行がこのページに入らなければ改ページする。新しいページの先頭に来たら true */
  need(rows: number): boolean {
    let turned = false;
    // 1ページより長いものは、どこから始めても切れる
    while (this.row - this.#pageStart >= this.pageRows) {
      this.#pageStart += this.pageRows;
      this.breaks.push(this.#pageStart);
      turned = true;
    }
    if (this.atPageTop) return turned;
    if (this.row - this.#pageStart + rows <= this.pageRows) return false;
    this.pageBreak();
    return true;
  }

  /** rows 行が、改ページせずにこのページに入るか */
  fits(rows: number): boolean { return this.row - this.#pageStart + rows <= this.pageRows; }

  /** 段落の間の空き。ページの先頭では空けない */
  gap(rows = 1): void {
    if (!this.atPageTop) this.row += rows;
  }

  /** 範囲を結合して値を入れる。書式は結合した全部のマスに付ける(罫線が欠けないように) */
  put(r: Rect, value: string | Run[] | undefined, style: Style): void {
    const { border, ...rest } = style;
    const inner = this.font ? { ...rest, font: { ...this.font, ...rest.font } } : rest;
    for (let y = 0; y < r.rows; y++) for (let x = 0; x < r.cols; x++) {
      const edges = border && edgesAt(border, r, y, x);
      this.cells.set(`${r.row + y},${r.col + x}`, { style: edges ? { ...inner, border: edges } : inner });
    }
    this.cells.get(`${r.row},${r.col}`)!.value = value;
    if (r.rows > 1 || r.cols > 1) this.merges.push(r);
  }

  /** すでに書いた範囲に、塗りと外枠を重ねる */
  frame(r: Rect, style: Pick<Style, "fill" | "border">): void {
    for (let y = 0; y < r.rows; y++) for (let x = 0; x < r.cols; x++) {
      const key = `${r.row + y},${r.col + x}`;
      const cell = this.cells.get(key) ?? { style: {} };
      const edges = style.border && edgesAt(style.border, r, y, x);
      const border = edges ? { ...cell.style.border, ...edges } : cell.style.border;
      this.cells.set(key, { ...cell, style: { ...cell.style, fill: cell.style.fill ?? style.fill, border } });
    }
  }

  data(firstPage: number, header?: string, footer?: string): SheetData {
    return {
      name: this.name, rowCount: Math.max(this.row, 1), cells: this.cells, merges: this.merges,
      pictures: this.pictures, links: this.links, breaks: this.breaks, firstPage, header, footer, layout: this.layout,
    };
  }
}

/** 範囲の外枠のうち、このマスに当たる辺だけを返す */
function edgesAt(b: Border, r: Rect, y: number, x: number): Border | undefined {
  const e: Border = {};
  if (x === 0 && b.left) e.left = b.left;
  if (x === r.cols - 1 && b.right) e.right = b.right;
  if (y === 0 && b.top) e.top = b.top;
  if (y === r.rows - 1 && b.bottom) e.bottom = b.bottom;
  return Object.keys(e).length ? e : undefined;
}
