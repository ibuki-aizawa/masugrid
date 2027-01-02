// Markdown を読み、文書の情報(front matter)と章に分ける。
import type { Heading, Root, RootContent } from "mdast";
import { toString } from "mdast-util-to-string";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { parse as parseYaml } from "yaml";
import { SpecError } from "./error.ts";
import { splitSections, type Part } from "./section.ts";
import { coerce } from "./theme.ts";

/** 改訂履歴の1行。項目の名前は、テーマの revisions.columns の field と対応する */
export type Revision = Record<string, string>;
export interface Doc {
  title: string; subtitle: string; client: string; author: string; version: string; date: string; documentId: string;
  revisions: Revision[];
  /** 押印欄の見出し。書かれていなければ undefined で、テーマの cover.approval に従う */
  approval?: string[];
  /** 差し込みに使う値。決まった項目と、variables の中の文字列。front matter の直下に書かれたほかの文字列も、次のメジャーバージョンまでは含む */
  fields: Record<string, string>;
  /** variables の外に書かれた、決まった項目ではない名前。差し込みに使うのは非推奨 */
  loose: Set<string>;
  /** variables の中に書かれた、決まった項目の名前。差し込みには使わない */
  misplaced: string[];
  theme: unknown;
  /** テスト結果(CTRF)のファイル。書かれていなければ空 */
  ctrf: string;
  body: RootContent[];
  /** 本文を、セクションとそれ以外に、書いた順で分けたもの。つなげると body になる */
  parts: Part[];
  source: string;
}

type Raw = Record<string, unknown>;
const isMap = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
/** 差し込みに使う、決まった項目。書かれていなくても注意は出さない */
export const FIELDS: ReadonlySet<string> = new Set(["title", "subtitle", "client", "author", "version", "date", "document_id"]);
const strings = (v: Raw) => Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string");
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** check には、front matter の masugrid: の値を渡す。本文の誤りより先に版の違いを伝えられるように、本文を読む前に呼ぶ */
export function parseSpec(source: string, check: (masugrid: unknown) => void = () => {}): Doc {
  const root = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm).parse(source) as Root;
  let body = root.children;
  let meta: Raw = {};
  const first = body[0] as { type: string; value: string } | undefined;
  if (first?.type === "yaml") {
    body = body.slice(1);
    let parsed: unknown;
    // failsafe にすると値がすべて文字列になり、版の「1.10」が 1.1 に変わらない
    try { parsed = parseYaml(first.value, { schema: "failsafe" }); }
    catch (e) { throw new SpecError(`front matter を読めません: ${(e as Error).message}`, `Can't read the front matter: ${(e as Error).message}`); }
    if (isMap(parsed)) meta = parsed;
  }
  check(meta.masugrid);

  let parts = splitSections(body);
  const isHeading = (n: RootContent): n is Heading => n.type === "heading";
  const outside = () => parts.filter((p) => !p.name).flatMap((p) => p.nodes);
  const all = () => parts.flatMap((p) => p.nodes);

  // 「# 文書名」が1つだけで、その下に「## 章」が続く書き方では、# を文書名とみなす。
  // セクションの中の # は、文書名ではなく章
  let title = str(meta.title);
  const tops = (title ? outside() : all()).filter((n) => isHeading(n) && n.depth === 1) as Heading[];
  const only = tops.length === 1 ? tops[0]! : undefined;
  if (only && all().some((n) => n.type === "heading" && n.depth === 2) &&
      (title ? toString(only) === title : outside().indexOf(only) === 0)) {
    title = toString(only);
    parts = parts.map((p) => ({ ...p, nodes: p.nodes.filter((n) => n !== only) })).filter((p) => p.name || p.nodes.length);
  }
  // いちばん浅い見出しを章にそろえる。「## 章」の原稿なら、セクションの中は # でも ## でも章になる
  const headings = outside().some(isHeading) ? outside().filter(isHeading) : all().filter(isHeading);
  const shift = headings.length ? Math.min(...headings.map((n) => n.depth)) - 1 : 0;
  if (shift) parts = parts.map((p) => ({ ...p, nodes: p.nodes.map((n) => (isHeading(n) ? { ...n, depth: Math.max(1, n.depth - shift) as Heading["depth"] } : n)) }));

  const variables = isMap(meta.variables) ? meta.variables : {}, own = strings(variables).filter(([k]) => !FIELDS.has(k));
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    title, subtitle: str(meta.subtitle), client: str(meta.client), author: str(meta.author),
    version: str(meta.version), date: str(meta.date), documentId: str(meta.document_id),
    revisions: list(meta.revisions).filter(isMap).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, str(v)]))),
    approval: meta.approval === undefined ? undefined : list(meta.approval).map(str).filter(Boolean),
    fields: { ...Object.fromEntries([...strings(meta), ...own]), title },
    loose: new Set(strings(meta).map(([k]) => k).filter((k) => !FIELDS.has(k) && k !== "theme" && k !== "masugrid" && k !== "ctrf" && !own.some(([o]) => o === k))),
    misplaced: Object.keys(variables).filter((k) => FIELDS.has(k)),
    theme: isMap(meta.theme) ? coerce(meta.theme) : meta.theme,
    ctrf: str(meta.ctrf),
    body: all(), parts, source,
  };
}
