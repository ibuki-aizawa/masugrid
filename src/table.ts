// Markdown の表から、セルの結合と、何行目までが見出しかを読み取る。
import type { Table, TableCell } from "mdast";
import { toString } from "mdast-util-to-string";
import { SpecError, type Warn } from "./error.ts";

/** 結合した範囲。結合していないセルは 1 × 1。位置は表の中での行と列 */
export interface Area { row: number; col: number; rows: number; cols: number }
export interface TableShape {
  /** 表の行。行数と列数がそろい、結合で消えるセルは undefined */
  cells: (TableCell | undefined)[][];
  /** 各セルが属する範囲。cells と同じ並び */
  areas: Area[][];
  /** 見出しの行数 */
  heads: number;
}

const LEFT = "<<", UP = "^^";

/** 区切りの行を2つ書いたときに、2つめを探す範囲。データの中の「---」の行を取り違えないため */
const MAX_HEADS = 4;

/** headless は、上の見出しを使わない表。Markdown の決まりで書いただけの、空の1行目を除く */
export function readTable(n: Table, warn: Warn = () => {}, headless = false): TableShape {
  const count = n.children[0]!.children.length;
  let rows = n.children.map((r) => Array.from({ length: count }, (_, i) => r.children[i]));
  if (headless && rows.length > 1 && rows[0]!.every((c) => !c?.children.length)) rows = rows.slice(1);
  const lineOf = (row: number) => rows[row]!.find((c) => c)?.position?.start.line ?? n.position?.start.line;

  let heads = 1;
  if (rows[0]!.some((c) => mark(c) === LEFT)) {
    const rule = rows.findIndex((r, i) => i > 0 && i <= MAX_HEADS && r.every((c) => c && /^(-{2,}|:-+:?|-+:)$/.test(toString(c))));
    if (rule > 0) { heads = rule; rows = rows.filter((_, i) => i !== rule); }
  }

  const areas: Area[][] = [];
  for (const [y, row] of rows.entries()) {
    areas.push([]);
    for (const [x, cell] of row.entries()) {
      const m = mark(cell);
      const from = m === LEFT ? areas[y]![x - 1] : m === UP ? areas[y - 1]?.[x] : undefined;
      // 結合を知らずに書いた演算子の表などでも、変換を止めない
      if (m && !from) warn(`${lineOf(y)} 行目: 「${m}」の${m === LEFT ? "左" : "上"}に、結合する相手のセルがないため、文字のまま出しました。文字として出すときは「\\${m}」と書いてください`, `Line ${lineOf(y)}: there is no cell ${m === LEFT ? "to the left of" : "above"} "${m}" to merge with, so it is shown as text. To show it as text, write "\\${m}"`);
      const area = from ?? { row: y, col: x, rows: 1, cols: 1 };
      area.rows = Math.max(area.rows, y - area.row + 1);
      area.cols = Math.max(area.cols, x - area.col + 1);
      areas[y]!.push(area);
    }
  }
  for (const a of new Set(areas.flat())) {
    for (let y = a.row; y < a.row + a.rows; y++) for (let x = a.col; x < a.col + a.cols; x++) {
      if (areas[y]![x] !== a) throw new SpecError(`${lineOf(y)} 行目: 結合した範囲が長方形になりません。「${LEFT}」と「${UP}」の位置を見直してください`, `Line ${lineOf(y)}: the merged cells don't form a rectangle. Check where "${LEFT}" and "${UP}" are`);
    }
  }

  // 見出しのセルとつながっている行も、見出しにする
  for (let y = 0; y < heads; y++) for (const a of areas[y]!) heads = Math.max(heads, a.row + a.rows);
  return { cells: rows.map((r, y) => r.map((c, x) => (areas[y]![x]!.row === y && areas[y]![x]!.col === x ? c : undefined))), areas, heads };
}

/** 左の何列目までが見出しか。1列目の見出しと << でつながる列も、見出しにする。右端まで続く結合は、表の中の小見出しとみなして数えない */
export function sideHeads(areas: Area[][], from: number): number {
  const count = areas[0]!.length;
  let heads = 1;
  for (let x = 0; x < heads; x++) for (const row of areas.slice(from)) {
    const end = row[x]!.col + row[x]!.cols;
    if (end < count) heads = Math.max(heads, end);
  }
  return heads;
}

/** セルに「<<」か「^^」だけが書かれていれば、その記号。「\<<」や `<<` は、ふつうの文字として扱う */
function mark(cell: TableCell | undefined): string | undefined {
  const [only, ...rest] = cell?.children ?? [];
  if (rest.length || only?.type !== "text" || (only.value !== LEFT && only.value !== UP)) return undefined;
  const { start, end } = only.position ?? {};
  return start?.offset === undefined || end?.offset === undefined || end.offset - start.offset === 2 ? only.value : undefined;
}
