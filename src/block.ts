// 原稿の <div class="名前"> … </div> で囲んだ中身に、テーマの blocks の見た目を付ける。
// 見た目を変えるだけで、ページや章の分け方、番号、参照には関わらない。そのため、入れ子のまとまりは作らず、中の節に名前を付けるだけにする。
import type { RootContent } from "mdast";
import { SpecError, type Warn } from "./error.ts";
import type { Doc } from "./parse.ts";
import { classesOf, strayClose, tagOf, uncomment } from "./section.ts";

declare module "mdast" {
  interface Data {
    /** この節を囲む <div class="名前"> の名前。テーマの blocks にあるものだけ */
    block?: string;
    /** 無視することを、もう知らせた HTML */
    told?: boolean;
  }
}

const TAG = tagOf("div");

/** names は、テーマの blocks にある名前。ほかの <div> は HTML として普通に書かれたものかもしれないので、形が崩れていても変換を止めない */
export function markBlocks(doc: Doc, names: string[], warn: Warn): void {
  for (const p of doc.parts) p.nodes = mark(p.nodes, new Set(names), warn);
  doc.body = doc.parts.flatMap((p) => p.nodes);
}

function mark(nodes: RootContent[], names: Set<string>, warn: Warn): RootContent[] {
  const out: RootContent[] = [];
  /** 閉じていない <div>。known は blocks にある名前、told は知らせ終えたもの */
  const stack: { line: number; known?: string; told?: boolean }[] = [];
  const open = () => stack.find((t) => t.known);

  for (const n of nodes) {
    const value = n.type === "html" ? uncomment(n.value) : "";
    const tags = [...value.matchAll(TAG)];
    if (!tags.length) {
      const block = open()?.known;
      if (block) n.data = { ...n.data, block };
      out.push(n);
      continue;
    }
    const only = !value.replace(TAG, "").trim();
    /** この HTML の中に、囲みのタグがあるか。ほかの <div> があるか */
    let ours = false, others = false;
    for (const m of tags) {
      const line = n.position!.start.line + value.slice(0, m.index).split("\n").length - 1;
      if (m[1] === undefined) {
        const t = stack.pop();
        if (t?.known) ours = true;
        else if (!t?.told) others = true;
        continue;
      }
      const classes = classesOf(m[1]), known = classes.find((c) => names.has(c));
      if (!known) {
        const told = only && classes.length === 1;
        if (told) warn(`${line} 行目: テーマの blocks に「${classes[0]}」がないため、<div class="${classes[0]}"> は普通の見た目にしました`, `Line ${line}: the theme has no "${classes[0]}" in blocks, so <div class="${classes[0]}"> uses the normal look`);
        else others = true;
        stack.push({ line, told });
        continue;
      }
      if (classes.length > 1) throw new SpecError(`${line} 行目: <div> の class に書ける名前は1つです: ${classes.join("、")}`, `Line ${line}: a <div> can have only one class name: ${classes.join(", ")}`);
      const outer = open();
      if (outer) throw new SpecError(`${line} 行目: <div class="${outer.known}"> の中に、<div class="${known}"> は書けません。${outer.line} 行目の <div> を、先に </div> で閉じてください`, `Line ${line}: <div class="${outer.known}"> can't contain <div class="${known}">. Close the <div> on line ${outer.line} with </div> first`);
      stack.push({ line, known });
      ours = true;
    }
    if (ours && !only) {
      const line = n.position!.start.line;
      throw new SpecError(`${line} 行目: <div class="…"> と </div> の次には、空の行を入れてください。空の行がないと、続く表や文を Markdown として読めません`, `Line ${line}: put a blank line after <div class="…"> and </div>. Without it, the table or text that follows is not read as Markdown`);
    }
    if (others || !ours) out.push(others ? n : Object.assign(n, { data: { ...n.data, told: true } }));
  }
  const left = open();
  if (left) {
    const stray = strayClose(out, "div");
    throw new SpecError(`${left.line} 行目: <div class="${left.known}"> が閉じられていません。${stray ? `${stray} 行目の </div> は、字下げをせずに、単独の行に書いてください` : "</div> を書いてください。セクションをまたぐことはできません"}`, `Line ${left.line}: <div class="${left.known}"> is not closed. ${stray ? `Put the </div> on line ${stray} on a line of its own, with no indent` : "Add </div>. It can't go past the end of a section"}`);
  }
  return out;
}
