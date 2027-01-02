// 線と丸。セルの罫線と塗りでは曲線を描けないので、PNG にして貼る。
import { zlibSync } from "fflate";

export type Point = [number, number];
/** 同じ色の輪郭。穴は、逆回りの輪にする */
export interface Layer { color: string; rings: Point[][] }
/** 貼る画像と、シートの左上からの位置(px) */
export interface Drawing { x: number; y: number; width: number; height: number; data: Uint8Array }

const along = ([x, y]: Point, [dx, dy]: Point, n: number): Point => [x + dx * n, y + dy * n];
const toward = (a: Point, b: Point): Point => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / n, (b[1] - a[1]) / n]; };
const oval = (x: number, y: number, r: number): Point[] => {
  const n = Math.max(16, Math.min(180, Math.ceil(Math.sqrt(r) * 18)));
  return Array.from({ length: n }, (_, i) => { const t = (Math.PI * 2 * i) / n; return [x + r * Math.cos(t), y + r * Math.sin(t)]; });
};

/** 丸。線は内側に引くので、半径は線を含めた大きさになる */
export function circle(x: number, y: number, r: number, width: number, color: string, fill?: string): Layer[] {
  const w = Math.min(width, r);
  return [...(fill ? [{ color: fill, rings: [oval(x, y, r - w / 2)] }] : []), { color, rings: w < r ? [oval(x, y, r), oval(x, y, r - w).reverse()] : [oval(x, y, r)] }];
}

/** 2本の線がまっすぐ折り返す角。太さのある線にすると、角が無限に伸びる */
export const doublesBack = (a: Point, b: Point, c: Point): boolean => { const u = toward(a, b), v = toward(b, c); return u[0] * v[0] + u[1] * v[1] < -0.9; };

/** 折れ線を、太さのある輪郭にする。角は round の半径で丸める。線が短くて入らないときは、入る分だけ丸める */
export function path(points: Point[], width: number, round: number, color: string): Layer[] {
  const h = width / 2, last = points.length - 1;
  const side = (k: number): Point[] => points.flatMap((p, i): Point[] => {
    const d1 = toward(points[Math.max(0, i - 1)]!, points[Math.max(1, i)]!), d2 = toward(points[Math.min(i, last - 1)]!, points[Math.min(i + 1, last)]!);
    const n1: Point = [-d1[1] * k, d1[0] * k];
    if (i === 0 || i === last) return [along(p, n1, h)];
    const turn = d1[0] * d2[1] - d1[1] * d2[0], theta = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]))), half = Math.tan(theta / 2);
    const corner = along(along(p, n1, h), d1, Math.sign(turn) * -k * h * half); // 太さの分だけずらした2本の線が交わる所
    const room = Math.min(...[i - 1, i].map((j) => Math.hypot(points[j + 1]![0] - points[j]![0], points[j + 1]![1] - points[j]![1]) / (j === 0 || j === last - 1 ? 1 : 2)));
    const R = half < 1e-6 ? 0 : Math.min(round, room / half), r = R ? Math.max(0, R + (turn * k < 0 ? h : -h)) : 0;
    if (!r) return [corner];
    const inward: Point = [-d1[1] * Math.sign(turn), d1[0] * Math.sign(turn)], from = along(corner, d1, -r * half), c = along(from, inward, r);
    const n = Math.max(2, Math.min(90, Math.ceil(Math.sqrt(r) * theta * 4)));
    return Array.from({ length: n + 1 }, (_, j) => { const t = (theta * j) / n; return along(along(c, inward, -r * Math.cos(t)), d1, r * Math.sin(t)); });
  });
  return [{ color, rings: [[...side(1), ...side(-1).reverse()]] }];
}

/** 輪郭を画像にする。シートからはみ出す所は切り取る。印刷でぼやけないように、画面の3倍の細かさで描く */
export function draw(layers: Layer[], sheet: { width: number; height: number }): Drawing {
  const all = layers.flatMap((l) => l.rings.flat()), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x = Math.max(0, Math.floor(Math.min(...xs))), y = Math.max(0, Math.floor(Math.min(...ys)));
  const width = Math.max(1, Math.min(sheet.width, Math.ceil(Math.max(...xs))) - x), height = Math.max(1, Math.min(sheet.height, Math.ceil(Math.max(...ys))) - y);
  const key = JSON.stringify([layers, sheet]), old = made.get(key);
  const data = old ?? png(layers.map((l) => ({ ...l, rings: l.rings.map((r) => r.map(([a, b]): Point => [a - x, b - y])) })), width, height);
  if (made.size > 100) made.clear();
  made.set(key, data);
  return { x, y, width, height, data };
}
/** 一度描いた画像。プレビューは打つたびに変換するので、同じものを描き直さない */
const made = new Map<string, Uint8Array>();

// ---- PNG

/** 輪郭が、それぞれの画素をどれだけ覆うか(0 から 1)。辺ごとに、右側の面積の増え方を足していく */
function coverage(rings: Point[][], w: number, h: number, k: number): Float32Array {
  const out = new Float32Array(w * h), acc = new Float32Array(w * h);
  for (const ring of rings) ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!; edge(acc, w, h, a[0] * k, a[1] * k, b[0] * k, b[1] * k); });
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, sum = 0; x < w; x++, i++) { sum += acc[i]!; const v = Math.min(1, Math.abs(sum)); if (v > 0.002) out[i] = v; }
  return out;
}
function edge(acc: Float32Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): void {
  if (y0 === y1) return;
  const sign = y0 < y1 ? 1 : -1;
  if (sign < 0) [x0, y0, x1, y1] = [x1, y1, x0, y0];
  const slope = (x1 - x0) / (y1 - y0), limit = (v: number) => Math.max(0, Math.min(w, v));
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    const top = Math.max(y, y0), end = Math.min(y + 1, y1), d = (end - top) * sign;
    if (end <= top) continue;
    let [l, r] = [limit(x0 + (top - y0) * slope), limit(x0 + (end - y0) * slope)];
    if (l > r) [l, r] = [r, l];
    const row = y * w, c0 = Math.floor(l), c1 = Math.ceil(r), add = (c: number, v: number) => { if (c < w) acc[row + c]! += v; };
    if (c1 <= c0 + 1) { const m = (l + r) / 2 - c0; add(c0, d * (1 - m)); add(c0 + 1, d * m); continue; }
    // 何画素にもまたがる辺。x までの累積の面積の差を、画素ごとに割り振る
    const s = 1 / (r - l), area = (c: number) => { const u = Math.min(r, Math.max(l, c)); return (((u - l) * (u - l)) / 2) * s + Math.max(0, c - r); };
    for (let c = c0, before = 0; c <= c1; c++) { const now = area(c + 1) - area(c); add(c, d * (now - before)); before = now; }
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ out[i]!) & 255]! ^ (c >>> 8);
  view.setUint32(data.length + 8, (c ^ 0xffffffff) >>> 0);
  return out;
}
const rgb = (c: string) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));

function png(layers: Layer[], width: number, height: number): Uint8Array {
  const k = Math.min(3, 3000 / Math.max(width, height)), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const covers = layers.map((l) => coverage(l.rings, w, h, k));
  const single = layers.length === 1, size = single ? 1 : 4, stride = w * size + 1, px = new Uint8Array(stride * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, o = y * stride + 1; x < w; x++, i++, o += size) {
    if (single) { px[o] = Math.round(covers[0]![i]! * 255); continue; } // 1色なら、濃さだけを色の番号にして小さくする
    let alpha = 0, color = [0, 0, 0];
    layers.forEach((l, n) => {
      const a = covers[n]![i]!;
      if (!a) return;
      const under = alpha * (1 - a), all = a + under, c = rgb(l.color);
      color = color.map((v, j) => (c[j]! * a + v * under) / all); alpha = all;
    });
    px.set([...color.map(Math.round), Math.round(alpha * 255)], o);
  }
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, w); view.setUint32(4, h); head.set([8, single ? 3 : 6, 0, 0, 0], 8);
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", head)];
  if (single) parts.push(chunk("PLTE", Uint8Array.from({ length: 768 }, (_, i) => rgb(layers[0]!.color)[i % 3]!)), chunk("tRNS", Uint8Array.from({ length: 256 }, (_, i) => i)));
  parts.push(chunk("IDAT", zlibSync(px, { level: 6 })), chunk("IEND", new Uint8Array()));
  const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of parts) { out.set(a, at); at += a.length; }
  return out;
}
