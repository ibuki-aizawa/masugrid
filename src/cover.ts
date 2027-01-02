// 雛形を使わない表紙。テーマの cover.layout ごとに、方眼の上の置き方を決める。
import type { Grid } from "./grid.ts";
import type { Theme } from "./theme.ts";
import type { Border, Style } from "./xlsx.ts";

export interface CoverInput {
  theme: Theme;
  columns: number; rows: number;
  title: string; subtitle: string; client: string; author: string; version: string; date: string; documentId: string; documentIdLine: string;
  approval: string[];
  /** 文字を収めるのに要る行数 */
  lines: (text: string, cols: number, size?: number) => number;
  /** 表と同じ枠 */
  box: () => Border | undefined;
  /** 日付を手で書く行の文字 */
  stampDate: { wide: string; narrow: string };
}

const MARGIN = 2;
const STAMP_ROWS = 4;

export function drawCover(g: Grid, c: CoverInput): void {
  const { cover: look } = c.theme;
  if (look.layout === "center") center(g, c);
  else if (look.layout === "formal") formal(g, c);
  else left(g, c, look.layout);
  g.row = Math.max(g.row, c.rows);
}

/** 文字を置き、次の行を返す */
function put(g: Grid, c: CoverInput, row: number, col: number, cols: number, value: string, style: Style): number {
  const rows = c.lines(value, cols, style.font?.size);
  g.put({ row, col, rows, cols }, value, { wrap: true, ...style });
  return row + rows;
}

function titleRows(c: CoverInput, cols: number): number {
  const { titleSize, subtitleSize } = c.theme.cover;
  return c.lines(c.title, cols, titleSize) + (c.subtitle ? 1 + c.lines(c.subtitle, cols, subtitleSize) : 0);
}

function putTitle(g: Grid, c: CoverInput, row: number, col: number, cols: number, style: Style): number {
  const look = c.theme.cover;
  const next = put(g, c, row, col, cols, c.title, { font: { size: look.titleSize, bold: true, color: look.titleColor }, ...style });
  return c.subtitle ? put(g, c, next + 1, col, cols, c.subtitle, { font: { size: look.subtitleSize, color: look.subtitleColor }, ...style }) : next;
}

/** 中央に題、右下に押印欄 */
function center(g: Grid, c: CoverInput): void {
  const { theme, columns, rows } = c;
  const look = theme.cover;
  const cols = columns - MARGIN * 2;
  if (c.documentIdLine) put(g, c, 2, columns - 16, 15, c.documentIdLine, { h: "right" });
  if (c.client) put(g, c, 6, MARGIN, cols, c.client, { font: { size: 14 } });
  const base = Math.floor(rows * 0.3);
  let row = putTitle(g, c, base, MARGIN, cols, { h: "center" });
  if (look.line) {
    const edge = { line: look.line, color: look.lineColor };
    g.frame({ row: base - 2, col: MARGIN, rows: 1, cols }, { border: { bottom: edge } });
    g.frame({ row: row + 1, col: MARGIN, rows: 1, cols }, { border: { top: edge } });
  }
  row = Math.max(row + 5, Math.floor(rows * 0.6));
  for (const v of [c.version, c.date, c.author]) if (v) row = put(g, c, row, MARGIN, cols, v, { font: { size: 12 }, h: "center" }) + 1;
  // 横向きの紙で文字が下まで来たら、押印欄をその下へ送る。結合が重なった Excel は、開くときに壊れていると言われる
  const stampRow = Math.max(rows - STAMP_ROWS - 3, row);
  stamps(g, c, stampRow, columns - MARGIN, 4);
  g.row = c.approval.length ? stampRow + STAMP_ROWS + 1 : row;
}

/** 紙の幅に並べられる押印欄の数 */
const stampCount = (c: CoverInput, w: number): number => Math.min(c.approval.length, Math.floor((c.columns - MARGIN * 2) / w));

/** 押印欄。right は右端の列(その列は含まない) */
function stamps(g: Grid, c: CoverInput, row: number, right: number, w: number, dated = false): void {
  const names = c.approval.slice(0, stampCount(c, w));
  names.forEach((name, i) => {
    const col = right - w * (names.length - i);
    g.put({ row, col, rows: 1, cols: w }, name, { h: "center", border: c.box(), font: { color: c.theme.table.headColor }, fill: c.theme.table.headFill ?? undefined });
    g.put({ row: row + 1, col, rows: STAMP_ROWS, cols: w }, undefined, { border: c.box() });
    if (dated) g.put({ row: row + 1 + STAMP_ROWS, col, rows: 1, cols: w }, w < 6 ? c.stampDate.narrow : c.stampDate.wide, { h: "center", font: { size: 9 }, border: c.box() });
  });
}

/** 文書番号、版、日付、作成者のうち、書かれているもの */
function facts(c: CoverInput): [string, string][] {
  const values = [c.documentId, c.version, c.date, c.author];
  return c.theme.labels.coverInfo.map((label, i): [string, string] => [label, values[i]!]).filter(([, v]) => v);
}

/** 左寄せの表紙。band は題を色の帯に載せ、side は左端に色の柱を立て、plain は短い線だけを添える */
function left(g: Grid, c: CoverInput, layout: "band" | "side" | "plain"): void {
  const { theme, columns, rows } = c;
  const look = theme.cover;
  const from = layout === "side" ? 6 : layout === "band" ? 3 : MARGIN;
  const cols = columns - from - MARGIN;
  // 横向きの紙では提出先と題が近づくので、重ならない所まで題を下げる
  const top = c.client ? put(g, c, layout === "band" ? 4 : 3, from, cols, c.client, { font: { size: 14 } }) : 0;
  const base = Math.max(Math.floor(rows * (layout === "band" ? 0.24 : 0.28)), top + (layout === "band" ? 5 : 3));
  const height = titleRows(c, cols);

  // 塗りを先に敷き、その上に文字を置く。文字のマスにも同じ塗りを付けないと、そこだけ白く抜ける
  const fill = (row: number, col: number, r: number, w: number, color: string) => g.frame({ row, col, rows: r, cols: w }, { fill: color });
  if (layout === "band") {
    fill(base - 3, 0, height + 6, columns, look.fill);
    fill(base + height + 3, 0, 1, columns, look.accent);
  } else if (layout === "side") {
    fill(base, 0, height, 3, look.accent);
    fill(0, 0, rows, 3, look.fill);
  } else if (look.line) {
    g.frame({ row: base - 2, col: from, rows: 1, cols: 5 }, { border: { bottom: { line: look.line, color: look.lineColor } } });
  }
  putTitle(g, c, base, from, cols, layout === "band" ? { fill: look.fill } : {});

  // 下の段。左に文書の情報、右に押印欄
  const label = 5, stamp = 4;
  const stamped = stampCount(c, stamp) * stamp;
  const width = Math.min(cols - (stamped ? stamped + 2 : 0), 20);
  const list = facts(c).map(([name, value]) => ({ name, value, n: Math.max(2, c.lines(value, width - label)) }));
  const listRows = list.reduce((sum, x) => sum + x.n, 0);
  const bottom = Math.max(rows - 2, base + height + 5 + Math.max(listRows, stamped ? STAMP_ROWS + 1 : 0));
  stamps(g, c, bottom - STAMP_ROWS - 1, columns - MARGIN, stamp);
  const line = { line: theme.table.line, color: theme.table.lineColor };
  let row = bottom - listRows;
  for (const { name, value, n } of list) {
    g.put({ row, col: from, rows: n, cols: label }, name, { font: { size: 9, color: look.lineColor }, border: { top: line } });
    g.put({ row, col: from + label, rows: n, cols: width - label }, value, { wrap: true, border: { top: line } });
    row += n;
  }
  if (list.length) g.frame({ row: row - 1, col: from, rows: 1, cols: width }, { border: { bottom: line } });
  g.row = row;
}

/** 外枠で囲み、題の下に文書の情報の表、その下に日付つきの押印欄を置く。縦に並ばないときは、表と押印欄を横に並べる */
function formal(g: Grid, c: CoverInput): void {
  const { theme, columns, rows } = c;
  const look = theme.cover;
  const inner = columns - 6;
  const top = c.client ? put(g, c, 4, 3, inner, c.client, { font: { size: 14 } }) : 0;
  const end = putTitle(g, c, Math.max(Math.floor(rows * 0.22), top + 2), 3, inner, { h: "center" });

  const w = Math.max(4, Math.min(6, Math.floor(inner / Math.max(1, c.approval.length))));
  const stamped = stampCount(c, w) * w;
  const label = 7;
  const table = (width: number) => {
    const list = facts(c).map(([name, value]) => ({ name, value, rows: Math.max(2, c.lines(value, width - label - 1)) }));
    return { width, list, height: list.reduce((n, x) => n + x.rows, 0) };
  };
  const stampRows = STAMP_ROWS + 2;
  let stampRow = rows - stampRows - 4;
  let info = table(Math.min(inner, 24)), row: number, col: number;
  const room = stampRow - end - 4;
  if (info.height > room && inner - stamped >= 18) {
    info = table(Math.min(24, inner - stamped - 2));
    stampRow = Math.max(stampRow, end + 2, end + 2 + info.height - stampRows);
    row = stampRow + stampRows - info.height;
    col = 3;
  } else {
    stampRow = Math.max(stampRow, end + 4 + info.height);
    row = Math.floor((end + stampRow - info.height) / 2);
    col = Math.floor((columns - info.width) / 2);
  }
  for (const x of info.list) {
    g.put({ row, col, rows: x.rows, cols: label }, x.name, { h: "center", border: c.box(), font: { color: theme.table.headColor }, fill: theme.table.headFill ?? undefined });
    g.put({ row, col: col + label, rows: x.rows, cols: info.width - label }, x.value, { wrap: true, indent: 1, border: c.box() });
    row += x.rows;
  }
  stamps(g, c, stampRow, columns - 3, w, true);
  g.row = stampRow + stampRows + 4;
  if (look.line) {
    const edge = { line: look.line, color: look.lineColor };
    g.frame({ row: 1, col: 1, rows: g.row - 2, cols: columns - 2 }, { border: { left: edge, right: edge, top: edge, bottom: edge } });
  }
}
