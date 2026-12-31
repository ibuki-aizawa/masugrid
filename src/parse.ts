// Markdown を読み、文書の情報(front matter)と章に分ける。
import type { Heading, Root, RootContent } from "mdast";
import { toString } from "mdast-util-to-string";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { parse as parseYaml } from "yaml";
import { SpecError } from "./error.ts";
import { coerce } from "./theme.ts";

export interface Revision { version: string; date: string; author: string; description: string }
export interface Doc {
  title: string; subtitle: string; client: string; author: string; version: string; date: string; documentId: string;
  revisions: Revision[];
  /** 押印欄の見出し。書かれていなければ undefined で、テーマの cover.approval に従う */
  approval?: string[];
  /** 差し込みに使う値。front matter の文字列をすべて含む */
  fields: Record<string, string>;
  theme: unknown;
  body: RootContent[];
  source: string;
}

type Raw = Record<string, unknown>;
const isMap = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseSpec(source: string): Doc {
  const root = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm).parse(source) as Root;
  let body = root.children;
  let meta: Raw = {};
  const first = body[0] as { type: string; value: string } | undefined;
  if (first?.type === "yaml") {
    body = body.slice(1);
    let parsed: unknown;
    // failsafe にすると値がすべて文字列になり、版の「1.10」が 1.1 に変わらない
    try { parsed = parseYaml(first.value, { schema: "failsafe" }); }
    catch (e) { throw new SpecError(`front matter を読めません: ${(e as Error).message}`); }
    if (isMap(parsed)) meta = parsed;
  }

  // 「# 文書名」が1つだけで、その下に「## 章」が続く書き方では、# を文書名とみなす
  let title = str(meta.title);
  const tops = body.filter((n): n is Heading => n.type === "heading" && n.depth === 1);
  const only = tops.length === 1 ? tops[0]! : undefined;
  if (only && body.some((n) => n.type === "heading" && n.depth === 2) &&
      (title ? toString(only) === title : body.indexOf(only) === 0)) {
    title = toString(only);
    body = body.filter((n) => n !== only);
  }
  // いちばん浅い見出しを章にそろえる
  const depths = body.flatMap((n) => (n.type === "heading" ? [n.depth] : []));
  const shift = depths.length ? Math.min(...depths) - 1 : 0;
  if (shift) body = body.map((n) => (n.type === "heading" ? { ...n, depth: (n.depth - shift) as Heading["depth"] } : n));

  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    title, subtitle: str(meta.subtitle), client: str(meta.client), author: str(meta.author),
    version: str(meta.version), date: str(meta.date), documentId: str(meta.document_id),
    revisions: list(meta.revisions).filter(isMap).map((r) => ({
      version: str(r.version), date: str(r.date), author: str(r.author), description: str(r.description),
    })),
    approval: meta.approval === undefined ? undefined : list(meta.approval).map(str).filter(Boolean),
    fields: { ...Object.fromEntries(Object.entries(meta).filter((e): e is [string, string] => typeof e[1] === "string")), title },
    theme: isMap(meta.theme) ? coerce(meta.theme) : meta.theme,
    body, source,
  };
}
