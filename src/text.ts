// 文字幅の見積もりと折り返し。Excel は結合セルの行の高さを自動で合わせないため、
// 必要な行数をここで計算し、その行数だけ方眼を結合する。

/** 行頭に置けない文字(行頭禁則) */
const NO_START = new Set("、。，．・：；？！」』）】〕〉》］｝ー々ゝゞぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.:;?!)]}%");
/** 行末に置けない文字(行末禁則) */
const NO_END = new Set("「『（【〔〈《［｛([{");

/** 等幅の日本語フォントでは、半角が全角のちょうど半分の幅になる */
export function isFixedPitch(font: string): boolean {
  return /ゴシック|gothic|明朝|mincho/i.test(font) && !/[PＰ]\s*(ゴシック|gothic|明朝|mincho)|ui|游|yu/i.test(font);
}

function isHalfWidth(cp: number): boolean {
  return cp <= 0x024f || (cp >= 0xff61 && cp <= 0xffdc);
}

/** 1文字の幅。全角を1とする */
export function charWidth(ch: string, fixed = true): number {
  const cp = ch.codePointAt(0)!;
  if (/\p{M}|\u200d|\ufe0f/u.test(ch)) return 0;
  if (!isHalfWidth(cp)) return 1;
  // プロポーショナルフォントは文字ごとに幅が違うので、足りなくならない側に見積もる
  return fixed ? 0.5 : /[A-Zmw@%]/.test(ch) ? 0.75 : 0.56;
}

export function textWidth(text: string, fixed = true): number {
  let w = 0;
  for (const ch of text) w += charWidth(ch, fixed);
  return w;
}

/** 折り返しの単位に分ける。英単語はひとまとまり、和文は1文字ずつ */
function units(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/\s|[\u0021-\u024f]+|[^\s\u0021-\u024f]/gu)) out.push(m[0]);
  return out;
}

/** 幅 width(全角の文字数)で折り返した各行を返す */
export function wrap(text: string, width: number, fixed = true): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    let cur: string[] = [];
    let w = 0;
    const flush = () => { lines.push(cur.join("")); cur = []; w = 0; };
    for (const unit of units(raw)) {
      const uw = textWidth(unit, fixed);
      if (w + uw <= width) { cur.push(unit); w += uw; continue; }
      if (/^\s$/.test(unit)) { cur.push(unit); continue; } // 行末の空白はぶら下げる
      if (uw > width) {
        // 1行に入らない長い語は文字単位で切る
        for (const ch of unit) {
          const cw = charWidth(ch, fixed);
          if (w + cw > width && cur.length) flush();
          cur.push(ch); w += cw;
        }
        continue;
      }
      // 禁則: 行頭に置けない文字の前、行末に置けない文字の後では切らず、手前の文字ごと送る
      const carry: string[] = [];
      let head = unit;
      while (cur.length > 1 && (NO_START.has(head[0]!) || NO_END.has(cur.at(-1)!.at(-1)!))) {
        head = cur.pop()!;
        carry.unshift(head);
      }
      // 送った結果が1行に入らないほど狭いときは、禁則をあきらめる
      if (textWidth([...carry, unit].join(""), fixed) > width) cur.push(...carry.splice(0));
      flush();
      cur = [...carry, unit];
      w = textWidth(cur.join(""), fixed);
    }
    flush();
  }
  return lines;
}

/** 文字単位で折り返す。コード用 */
export function hardWrap(line: string, width: number, fixed = true): string[] {
  const out: string[] = [];
  let cur = "", w = 0;
  for (const ch of line) {
    const cw = charWidth(ch, fixed);
    if (w + cw > width && cur) { out.push(cur); cur = ""; w = 0; }
    cur += ch; w += cw;
  }
  out.push(cur);
  return out;
}

/** 折り返しで切れない最も長い語の幅 */
export function longestUnit(text: string, fixed = true): number {
  return Math.max(0, ...units(text.replaceAll("\n", " ")).map((u) => textWidth(u, fixed)));
}
