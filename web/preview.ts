// できあがった xlsx を読み直して、画面に描く。変換の途中の値ではなく、渡すファイルそのものを見せる。
import { readTemplate, type TemplateSheet } from "../src/index.ts";

type Cell = TemplateSheet["cells"] extends Map<string, infer C> ? C : never;
type Edge = NonNullable<NonNullable<Cell["style"]["border"]>["left"]>;

const FALLBACK = '"ＭＳ ゴシック", "MS Gothic", "Osaka-Mono", "BIZ UDGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
const LINE: Record<string, string> = { thin: "1px solid", medium: "2px solid", thick: "3px solid", hair: "1px dotted", dotted: "1px dotted", double: "3px double" };
const line = (e: Edge | undefined) => (e ? `${LINE[e.line] ?? "1px solid"} #${e.color}` : "");

let urls: string[] = [];

export function readSheets(xlsx: Uint8Array): TemplateSheet[] {
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
  return readTemplate(xlsx, () => {}).sheets;
}

/** シート1枚を、実際の px の大きさで描く */
export function drawSheet(s: TemplateSheet): HTMLElement {
  const starts = (px: number[]) => px.reduce<number[]>((a, w) => (a.push(a.at(-1)! + w), a), [0]);
  const xs = starts(s.colPx), ys = starts(s.rowPx);
  const root = document.createElement("div");
  root.className = "sheet";
  root.style.width = `${xs.at(-1)}px`;
  root.style.height = `${ys.at(-1)}px`;
  if (s.gridlines) {
    root.classList.add("sheet-grid");
    root.style.backgroundSize = `${s.colPx[0]}px ${s.rowPx.at(-1)}px`;
  }

  const merges = new Map(s.merges.map((m) => [`${m.row},${m.col}`, m]));
  const covered = new Set<string>();
  const owner = new Map<string, string>();
  for (const m of s.merges) for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) if (x || y) { covered.add(`${m.row + y},${m.col + x}`); owner.set(`${m.row + y},${m.col + x}`, `${m.row},${m.col}`); }
  const filled = (row: number, col: number) => Boolean(s.cells.get(owner.get(`${row},${col}`) ?? `${row},${col}`)?.style.fill);

  for (const [key, { value, style }] of s.cells) {
    if (covered.has(key)) continue;
    const [row, col] = key.split(",").map(Number) as [number, number];
    const { rows, cols } = merges.get(key) ?? { rows: 1, cols: 1 };
    const a = style.border, b = s.cells.get(`${row + rows - 1},${col + cols - 1}`)?.style.border;
    const edges = { left: a?.left, top: a?.top, right: b?.right, bottom: b?.bottom };
    if (!value?.length && !style.fill && !Object.values(edges).some(Boolean)) continue;
    // 隣のマスと罫線を重ねるために、1px 大きく描く。罫線のない塗りは、はみ出して見えるので、隣も塗ってあるときとシートの端だけにする
    const right = col + cols, below = row + rows;
    const wider = !style.fill || Boolean(edges.right ?? edges.top ?? edges.bottom) || right === s.colPx.length || Array.from({ length: rows }, (_, i) => filled(row + i, right)).some(Boolean);
    const taller = !style.fill || Boolean(edges.bottom ?? edges.left ?? edges.right) || below === s.rowPx.length || Array.from({ length: cols }, (_, i) => filled(below, col + i)).some(Boolean);
    const el = document.createElement("div");
    el.className = "cell";
    const size = (style.font?.size ?? 10) * 96 / 72;
    const plain = typeof value === "string";
    const align = style.h === "general" ? "left" : style.h;
    Object.assign(el.style, {
      left: `${xs[col]}px`, top: `${ys[row]}px`,
      width: `${xs[right]! - xs[col]! + Number(wider)}px`, height: `${ys[below]! - ys[row]! + Number(taller)}px`,
      background: style.fill ? `#${style.fill}` : "",
      borderLeft: line(edges.left), borderTop: line(edges.top), borderRight: line(edges.right), borderBottom: line(edges.bottom),
      alignItems: style.v === "top" ? "start" : style.v === "center" ? "center" : "end",
      textAlign: align ?? "left", whiteSpace: style.wrap ? "pre-wrap" : "pre",
    });
    if (value?.length) {
      const text = document.createElement("div");
      text.className = "cell-text";
      Object.assign(text.style, { fontFamily: `"${style.font?.name ?? ""}", ${FALLBACK}`, fontSize: `${size}px`, color: `#${style.font?.color ?? "000000"}` });
      if (style.indent) text.style[style.h === "right" ? "marginRight" : "marginLeft"] = `${style.indent * 10}px`; // Excel の字下げ1つは約10px
      const flags = (t: HTMLElement, f: { bold?: boolean; italic?: boolean; strike?: boolean; underline?: boolean; color?: string }) => Object.assign(t.style, {
        fontWeight: f.bold ? "700" : "", fontStyle: f.italic ? "italic" : "", color: f.color ? `#${f.color}` : "",
        textDecoration: [f.strike && "line-through", f.underline && "underline"].filter(Boolean).join(" "),
      });
      if (plain) { text.textContent = value; flags(text, style.font ?? {}); }
      else for (const r of value) { const span = document.createElement("span"); span.textContent = r.text; flags(span, r); text.append(span); }
      // 縦書きは、行が右端から並び、textAlign は上下に効く。Excel と同じように、左右は横位置、上下は縦位置に合わせ、英数字も立てる
      if (style.rotation === 255) {
        el.style.justifyContent = align === "center" ? "center" : align === "right" ? "end" : "start";
        Object.assign(text.style, { writingMode: "vertical-rl", textOrientation: "upright", flex: "none", padding: "0 2px", textAlign: style.v === "center" ? "center" : style.v === "bottom" ? "right" : "left" });
      }
      el.append(text);
    }
    root.append(el);
  }

  for (const p of s.pictures) {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([p.data as Uint8Array<ArrayBuffer>], { type: `image/${p.ext}` }));
    urls.push(url);
    img.src = url;
    img.alt = p.alt;
    img.className = "cell";
    Object.assign(img.style, { left: `${xs[p.col]! + p.offsetX}px`, top: `${ys[p.row]! + (p.offsetY ?? 0)}px`, width: `${p.width}px`, height: `${p.height}px` });
    root.append(img);
  }
  return root;
}
