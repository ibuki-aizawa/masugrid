// 原稿の <section class="名前"> … </section> で、文書をページのまとまりに分ける。
import type { Paragraph, RootContent } from "mdast";
import { toString } from "mdast-util-to-string";
import { SpecError } from "./error.ts";

/** 続けて描く部分。name があれば、その名前のセクション */
export interface Part { name?: string; line: number; nodes: RootContent[] }

const TAG = /<section(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'>])*)>|<\/section\s*>/gi;
const HAS_TAG = /<\/?section(?=[\s/>]|$)/i;
/** 段落が {{ 名前 }} だけなら、その名前。自動で作る中身を差し込む場所になる */
export const insertOf = (n: RootContent): string | undefined => n.type === "paragraph" ? INSERT.exec(toString(n).trim())?.[1] : undefined;
const INSERT = /^\{\{\s*([\w.-]+)\s*\}\}$/;

/** class に書いた名前。class がなければ undefined */
function nameOf(attributes: string, line: number): string | undefined {
  const m = /(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes);
  const names = (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").split(/\s+/).filter(Boolean);
  if (names.length > 1) throw new SpecError(`${line} 行目: <section> の class に書ける名前は1つです: ${names.join("、")}`);
  return names[0];
}

/** 本文をセクションとそれ以外に分ける。タグのない原稿では、全体が1つの部分になる */
export function splitSections(body: RootContent[]): Part[] {
  const parts: Part[] = [{ line: 1, nodes: [] }];
  let open: Part | undefined;
  /** class のない <section> の深さ。今までどおりタグだけを無視するので、閉じタグの相手を取り違えないように数える */
  let plain = 0;

  const add = (n: RootContent) => { parts.at(-1)!.nodes.push(n); };

  for (const n of body) {
    // コメントの中のタグは数えない。行の番号が変わらないように、改行は残す
    const value = n.type === "html" ? n.value.replace(/<!--[^]*?(?:-->|$)/g, (c) => c.replace(/[^\n]/g, "")) : "";
    if (!HAS_TAG.test(value)) { add(n); continue; }
    const lineAt = (at: number) => n.position!.start.line + value.slice(0, at).split("\n").length - 1;
    const tags = [...value.matchAll(TAG)].map((m) => ({ at: m.index, end: m.index + m[0].length, close: m[0].startsWith("</"), name: m[1] === undefined ? undefined : nameOf(m[1], lineAt(m.index)) }));
    if (!open && !tags.some((t) => t.name)) { // 名前のない <section> だけなら、今までと同じ
      for (const t of tags) plain = Math.max(0, plain + (t.close ? -1 : 1));
      add(n);
      continue;
    }
    /** タグとタグの間。差し込みだけなら、空の行がなくても受け取る */
    const between = (from: number, to: number) => {
      let at = from;
      for (const raw of value.slice(from, to).split("\n")) {
        const text = raw.trim(), line = lineAt(at);
        at += raw.length + 1;
        if (!text) continue;
        if (!open || !INSERT.test(text)) throw new SpecError(`${line} 行目: <section> と </section> の次には、空の行を入れてください。空の行がないと、続く見出しや表を Markdown として読めません`);
        add({ type: "paragraph", children: [{ type: "text", value: text }], position: { start: { line, column: 1 }, end: { line, column: text.length + 1 } } } satisfies Paragraph);
      }
    };
    let at = 0;
    for (const t of tags) {
      between(at, t.at);
      at = t.end;
      if (t.close) {
        if (plain) plain--;
        else if (open) { open = undefined; parts.push({ line: lineAt(t.at), nodes: [] }); }
      } else if (!t.name) plain++;
      else {
        if (open) throw new SpecError(`${lineAt(t.at)} 行目: セクションの中に、別のセクションは書けません。${open.line} 行目の <section class="${open.name}"> を、先に </section> で閉じてください`);
        open = { name: t.name, line: lineAt(t.at), nodes: [] };
        plain = 0;
        parts.push(open);
      }
    }
    between(at, value.length);
  }
  if (open) {
    const stray = closing(open.nodes);
    throw new SpecError(`${open.line} 行目: <section class="${open.name}"> が閉じられていません。${stray ? `${stray} 行目の </section> は、字下げをせずに、単独の行に書いてください` : "</section> を書いてください"}`);
  }
  return parts.filter((p) => p.name || p.nodes.length);
}

/** 箇条書きの中や文の途中にあって、セクションを閉じられなかった </section> の行 */
function closing(nodes: RootContent[]): number | undefined {
  for (const n of nodes) {
    if (n.type === "html" && /^\s*<\/section\s*>/i.test(n.value)) return n.position?.start.line;
    const inner = "children" in n ? closing(n.children as RootContent[]) : undefined;
    if (inner) return inner;
  }
  return undefined;
}
