// できあがった xlsx を読み直して、画面に描く。変換の途中の値ではなく、渡すファイルそのものを見せる。
import { readTemplate, type TemplateSheet } from "../src/index.ts";

type Cell = TemplateSheet["cells"] extends Map<string, infer C> ? C : never;
type Edge = NonNullable<NonNullable<Cell["style"]["border"]>["left"]>;

const FALLBACK = '"ＭＳ ゴシック", "MS Gothic", "Osaka-Mono", "BIZ UDGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
const LINE: Record<string, string> = { thin: "1px solid", medium: "2px solid", thick: "3px solid", hair: "1px dotted", dotted: "1px dotted", double: "3px double" };
const line = (e: Edge | undefined) => (e ? `${LINE[e.line] ?? "1px solid"} #${e.color}` : "");
const borders = (e: Partial<Record<"left" | "top" | "right" | "bottom", Edge>>) => ({ borderLeft: line(e.left), borderTop: line(e.top), borderRight: line(e.right), borderBottom: line(e.bottom) });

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
  for (const m of s.merges) for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) if (x || y) covered.add(`${m.row + y},${m.col + x}`);
  // 罫線は、全部の塗りのあとに引く。隣り合うマスの両方にあるときは、Excel と同じように1本にし、太いほうを残す
  const rules = new Map<string, Edge>();
  const rule = (way: "v" | "h", at: number, i: number, e: Edge | undefined) => {
    const key = `${way},${at},${i}`, old = rules.get(key);
    if (e && !(old && parseInt(line(old)) > parseInt(line(e)))) rules.set(key, e);
  };

  for (const [key, { value, style }] of s.cells) {
    if (covered.has(key)) continue;
    const [row, col] = key.split(",").map(Number) as [number, number];
    const { rows, cols } = merges.get(key) ?? { rows: 1, cols: 1 };
    const a = style.border, b = s.cells.get(`${row + rows - 1},${col + cols - 1}`)?.style.border;
    const edges = { left: a?.left, top: a?.top, right: b?.right, bottom: b?.bottom };
    if (!value?.length && !style.fill && !Object.values(edges).some(Boolean)) continue;
    const right = col + cols, below = row + rows;
    const el = document.createElement("div");
    el.className = "cell";
    const size = (style.font?.size ?? 10) * 96 / 72;
    const plain = typeof value === "string";
    const align = style.h === "general" ? "left" : style.h;
    Object.assign(el.style, {
      left: `${xs[col]}px`, top: `${ys[row]}px`,
      width: `${xs[right]! - xs[col]! + Number(!style.fill || Boolean(edges.right))}px`, height: `${ys[below]! - ys[row]! + Number(!style.fill || Boolean(edges.bottom))}px`,
      background: style.fill ? `#${style.fill}` : "",
      ...borders(edges), borderColor: "transparent",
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
    for (let y = row; y < below; y++) { rule("v", col, y, edges.left); rule("v", right, y, edges.right); }
    for (let x = col; x < right; x++) { rule("h", row, x, edges.top); rule("h", below, x, edges.bottom); }
  }
  // 続いている罫線は、1本にまとめて引く
  for (const [key, e] of rules) {
    const [way, at, from] = key.split(",") as [string, string, string], css = line(e), next = (n: number) => `${way},${at},${n}`;
    if (line(rules.get(next(Number(from) - 1))) === css) continue;
    let to = Number(from) + 1;
    while (line(rules.get(next(to))) === css) to++;
    const width = parseInt(css), shift = width > 1 ? -1 : 0;
    // シートの端の線は、切れないように内側へ寄せる
    const spot = (px: number[], n: number) => Math.min(Math.max(px[n]!, -shift), px.at(-1)! - width - shift);
    const [across, along] = way === "v" ? [xs, ys] : [ys, xs], [place, first, last] = [spot(across, Number(at)), spot(along, Number(from)), spot(along, to)];
    const draw = (css: string, place: number, start: number, end: number) => {
      const el = document.createElement("div");
      el.className = "cell";
      Object.assign(el.style, way === "v" ? { left: `${place}px`, top: `${start}px`, height: `${end - start}px`, borderLeft: css } : { left: `${start}px`, top: `${place}px`, width: `${end - start}px`, borderTop: css });
      root.append(el);
    };
    if (e.line !== "double") { draw(css, place + shift, first + shift, last + 1); continue; }
    // 二重線は2本に分けて引き、角では、外側どうしと内側どうしをつなぐ
    for (const side of [-1, 1]) {
      const inner = (n: number) => { const [own, other] = [side, -side].map((s) => rules.get(`${way === "v" ? "h" : "v"},${n},${Number(at) + Math.min(0, s)}`)?.line === "double"); return own && !other; };
      draw(`1px solid #${e.color}`, place + side, first + (inner(Number(from)) ? 1 : -1), last + (inner(to) ? 0 : 2));
    }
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
