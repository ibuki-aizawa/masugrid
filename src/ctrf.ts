// テスト結果の共通形式 CTRF(https://ctrf.io)を読み、試験項目の表と、{{ ctrf }} の件数の表に入れる。
// 描く前に原稿の表を書き換えるだけなので、描画のコードは CTRF を知らない。
import type { Heading, RootContent, Table, TableCell, TableRow } from "mdast";
import { toString } from "mdast-util-to-string";
import { SpecError, type Lang, type Warn } from "./error.ts";
import type { Doc } from "./parse.ts";
import { insertOf } from "./section.ts";
import { readTable, type Area } from "./table.ts";
import type { LoadFile, Theme } from "./theme.ts";
import type { WORDS } from "./words.ts";

type Result = "passed" | "failed" | "other";
interface Test { name: string; ids: string[]; result: Result; time: number }
type Words = Theme["ctrf"];
type Labels = typeof WORDS[Lang];

/** 注意に並べる名前の数。多すぎると、ほかの注意が埋もれる */
const SHOWN = 5;

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bare = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
const textOf = (n: TableCell | Heading | undefined) => (n ? toString(n, { includeHtml: false }).trim() : "");
const listed = (names: string[], lang: Lang = "ja") => {
  const more = names.length - SHOWN, shown = names.slice(0, SHOWN);
  return lang === "ja" ? `${shown.join("、")}${more > 0 ? ` ほか ${more} 件` : ""}` : `${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};
const worst = (all: Result[]): Result => (all.includes("failed") ? "failed" : all.length && all.every((r) => r === "passed") ? "passed" : "other");

/** 文字の先頭にある項番。「UT-01 …」「[UT-01] …」「UT-01: …」のどれでも UT-01 になる */
function headId(text: string): string {
  return (/^[[【(「#]*([^\s\]】)」:、,]+)/.exec(text.normalize("NFKC").trim())?.[1] ?? "").replace(/\.$/, "");
}

/** 項番を探す文字。テスト名、そこから describe の名前を除いた残り、describe の名前の順。Jest などは、テスト名の前に describe の名前が付く */
function idsOf(name: string, suite: unknown): string[] {
  const suites = (Array.isArray(suite) ? suite : typeof suite === "string" ? suite.split(" > ") : []).filter((s): s is string => typeof s === "string" && s !== "");
  let rest = name;
  for (const s of suites) if (rest !== s && rest.startsWith(s)) rest = rest.slice(s.length).replace(/^[\s>›:/-]+/, "");
  return [rest, name, ...suites.reverse()].map(headId).filter(Boolean);
}

/** CTRF を読む。ファイルがまだなければ undefined。試験の前の版を、同じ原稿から作れるようにする */
export async function loadCtrf(path: string, load: LoadFile): Promise<Test[] | undefined> {
  let data: Uint8Array;
  try { data = await load(path); }
  catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return undefined;
    throw new SpecError(`CTRF のファイルを読めません: ${path}${e instanceof SpecError ? `\n${e.ja}` : ""}`, `Can't read the CTRF file: ${path}${e instanceof SpecError ? `\n${e.en}` : ""}`);
  }
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(data)); }
  catch (e) { throw new SpecError(`CTRF のファイルが JSON として読めません: ${path}\n${(e as Error).message}`, `The CTRF file is not valid JSON: ${path}\n${(e as Error).message}`); }
  const results = isMap(json) && isMap(json.results) ? json.results : undefined;
  if (!results || !Array.isArray(results.tests)) throw new SpecError(`CTRF の形になっていません。results.tests がありません: ${path}`, `This is not a CTRF file. It has no results.tests: ${path}`);
  const summary = isMap(results.summary) ? results.summary : {};
  // 時刻がないときに 0 を書くツールがあるので、0 は「なし」とみなす
  const time = (...all: unknown[]) => all.find((t): t is number => typeof t === "number" && t > 0) ?? 0;
  return results.tests.filter(isMap).map((t) => {
    const name = typeof t.name === "string" ? t.name : "";
    return {
      name, ids: idsOf(name, t.suite), result: t.status === "passed" || t.status === "failed" ? t.status : "other",
      time: time(t.stop, t.start, summary.stop, summary.start),
    };
  });
}

/** 日本の日付にする。変換した環境の時刻帯に従うと、UTC で動く GitHub Actions では、朝の試験が前の日になる */
const dateOf = (time: number) => new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** 1つの試験項目。at は、件数をまとめる見出しの候補を、浅い順に並べたもの */
interface Item { id: string; result: Result; at: (Heading | string)[] }

/** 原稿の表に結果を入れ、{{ ctrf }} を件数の表に置き換える。tests が undefined なら、まだ試験をしていない */
export function fillCtrf(doc: Doc, tests: Test[] | undefined, path: string, theme: Theme, labels: Labels, warn: Warn): void {
  const words = theme.ctrf, { columns } = labels;
  if (!tests) warn(`CTRF のファイルがないため、結果が空の項目を「${words.other}」にしました: ${path}`, `There is no CTRF file, so the items with no result are set to "${words.other}": ${path}`);
  const items: Item[] = [];
  const tables: { table: Table; at: Item["at"] }[] = [];

  let chapter: Heading[] = [];
  const walk = (nodes: RootContent[], path: Heading[], name: string | undefined): Heading[] => {
    for (const n of nodes) {
      if (n.type === "heading") path = [...path.filter((h) => h.depth < n.depth), n];
      else if (n.type === "table") tables.push({ table: n, at: path.length ? path : [name ?? doc.title] });
      else if ("children" in n) walk(n.children as RootContent[], path, name);
    }
    return path;
  };
  for (const { name, nodes } of doc.parts) {
    if (name) walk(nodes, [], (Object.hasOwn(theme.sections, name) && theme.sections[name]!.title) || name);
    else chapter = walk(nodes, chapter, undefined);
  }

  // 先に原稿の項番を集める。テスト名の先頭の語が項番かどうかは、原稿にあるかで決まる
  const found = tables.flatMap(({ table, at }) => { const t = itemsIn(table, columns); return t ? [{ ...t, at }] : []; });
  if (!found.length) warn(`CTRF の結果を入れる表がありません。「${columns.id[0]}」と「${columns.result[0]}」の列がある表に入れます`, `There is no table for the CTRF results. They go in tables with the columns "${columns.id[0]}" and "${columns.result[0]}"`);
  const ids = new Set(found.flatMap((t) => t.items.map((i) => i.id)));
  const byId = new Map<string, Test[]>();
  const lost: string[] = [];
  for (const t of tests ?? []) {
    const id = t.ids.find((i) => ids.has(i));
    if (id === undefined) lost.push(t.name);
    else byId.set(id, [...byId.get(id) ?? [], t]);
  }

  // 「結果」のセルは、いくつかの項目で結合されていることがある。最後にまとめて書き込む
  const results = new Map<TableCell, Result[]>(), dates = new Map<TableCell, number[]>();
  const add = <T>(to: Map<TableCell, T[]>, cells: TableCell[], v: T) => { for (const c of cells) to.set(c, [...to.get(c) ?? [], v]); };
  const seen = new Set<string>(), twice = new Set<string>(), untested: string[] = [], unknown = new Map<string, string>(), changed: string[] = [];
  const kindOf = (w: string) => (["passed", "failed", "other"] as const).find((k) => bare(words[k]) === bare(w));
  for (const { items: own, at } of found) for (const { id, text, line, results: marks, dates: days } of own) {
    if (seen.has(id)) twice.add(text);
    seen.add(id);
    const hits = byId.get(id);
    // テストのない項目は、手で確かめる項目とみなす。書かれた結果と実施日は残し、件数にも数える
    const written = marks.map(textOf).filter(Boolean);
    if (!hits) {
      for (const w of written) if (!kindOf(w)) unknown.set(`${line} 行目の「${w}」`, `"${w}" on line ${line}`);
      if (!written.length) { add(results, marks, "other"); untested.push(text); }
      items.push({ id, at, result: worst(written.map((w) => kindOf(w) ?? "other")) });
      continue;
    }
    const result = worst(hits.map((t) => t.result));
    if (written.some((w) => kindOf(w) !== result)) changed.push(text);
    add(results, marks, result);
    add(dates, days, result === "other" ? 0 : Math.max(...hits.map((t) => t.time)));
    items.push({ id, at, result });
  }
  for (const [c, all] of results) write(c, words[worst(all)]);
  for (const [c, all] of dates) write(c, Math.max(...all) ? dateOf(Math.max(...all)) : "");
  // 結果のない項目は、まだ手で確かめていないだけのこともある。項番の書き間違いが疑わしいときにだけ、並べて知らせる
  if (found.length && lost.length) warn(`原稿の項番と合わないテストがあります。テスト名の先頭に項番を書くと、表に入ります: ${listed(lost)}${untested.length ? `\n結果が空の項番: ${listed(untested)}` : ""}`,
    `Some tests don't match any test ID in the manuscript. Start the test name with the ID to put its result in the table: ${listed(lost, "en")}${untested.length ? `\nIDs with no result: ${listed(untested, "en")}` : ""}`);
  if (changed.length) warn(`手で書いた結果と違うため、CTRF の結果に置き換えました: ${listed(changed)}`, `Some results written by hand differed, so the CTRF results replaced them: ${listed(changed, "en")}`);
  if (twice.size) warn(`同じ項番が2回以上あり、同じ結果を入れました。項番を分けてください: ${listed([...twice])}`, `The same test ID appears more than once, so the same result was set. Give each item its own ID: ${listed([...twice], "en")}`);
  if (unknown.size) warn(`手で書いた結果のうち、「${words.passed}」「${words.failed}」「${words.other}」のどれでもないものは、件数では「${words.other}」に入れました: ${listed([...unknown.keys()])}`,
    `Some results written by hand are not "${words.passed}", "${words.failed}" or "${words.other}", so they are counted as "${words.other}": ${listed([...unknown.values()], "en")}`);

  doc.parts = doc.parts.map((p) => ({ ...p, nodes: p.nodes.flatMap((n) => (insertOf(n) !== "ctrf" ? [n] : items.length ? [summary(items, words, labels.summary, n)] : [])) }));
  doc.body = doc.parts.flatMap((p) => p.nodes);
}

interface Row { id: string; text: string; line?: number; results: TableCell[]; dates: TableCell[] }

/** 表の中の試験項目。項番と結果の列がなければ undefined */
function itemsIn(table: Table, columns: Labels["columns"]): { items: Row[] } | undefined {
  const { cells, heads } = readTable(table);
  const key = (s: string) => bare(s).toLowerCase();
  const column = (labels: string[]) => labels.map((label) => cells[0]!.findIndex((_, x) => cells.slice(0, heads).some((r) => key(textOf(r[x])) === key(label)))).find((x) => x >= 0) ?? -1;
  const [id, result, date] = [column(columns.id), column(columns.result), column(columns.date)];
  if (id < 0 || result < 0) return undefined;
  // 右端のセルを省いた行にも書き込めるように、足りないセルを足してから読み直す
  const count = table.children[0]!.children.length;
  for (const r of table.children) while (r.children.length < count) r.children.push({ type: "tableCell", children: [] });
  const shape = readTable(table);
  const pick = (a: Area, x: number) => (x < 0 ? [] : [...new Set(Array.from({ length: a.rows }, (_, i) => shape.areas[a.row + i]![x]!))]);
  const rows = [...new Set(shape.areas.slice(heads).map((r) => r[id]!))];
  const cellOf = (a: Area) => shape.cells[a.row]![a.col]!;
  return {
    items: rows.flatMap((a) => {
      const text = textOf(cellOf(a));
      if (!text) return [];
      return [{ id: bare(text).replace(/^[[【(「#]+|[\]】)」:.]+$/g, ""), text, line: cellOf(a).position?.start.line, results: pick(a, result).map(cellOf), dates: pick(a, date).map(cellOf) }];
    }),
  };
}

function write(cell: TableCell, value: string): void { cell.children = value ? [{ type: "text", value }] : []; }

/** 見出しごとの件数の表。表が2つ以上に分かれる、いちばん浅い見出しでまとめる */
function summary(items: Item[], words: Words, labels: Labels["summary"], place: RootContent): Table {
  const keyAt = (i: Item, level: number) => i.at[level] ?? i.at.at(-1)!;
  const deepest = Math.max(...items.map((i) => i.at.length)) - 1;
  let level = 0;
  while (level < deepest && new Set(items.map((i) => keyAt(i, level))).size < 2) level++;
  const groups = new Map<Heading | string, Item[]>();
  for (const i of items) { const k = keyAt(i, level); groups.set(k, [...groups.get(k) ?? [], i]); }

  const row = (values: string[], bold = false): TableRow => ({
    type: "tableRow", children: values.map((value) => ({ type: "tableCell", children: bold ? [{ type: "strong", children: [{ type: "text", value }] }] : [{ type: "text", value }] })),
  });
  // 全部が終わっていないのに、丸めて 100% にしない
  const percent = (n: number, all: number) => (all ? `${n < all ? Math.min(99, Math.round(n / all * 100)) : 100}%` : "-");
  const counts = (all: Item[]) => {
    const [passed, failed] = (["passed", "failed"] as const).map((r) => all.filter((i) => i.result === r).length) as [number, number];
    return [all.length, passed, failed, all.length - passed - failed].map(String).concat(percent(passed + failed, all.length), percent(passed, passed + failed));
  };
  return {
    type: "table", position: place.position, data: place.data, align: ["left", "right", "right", "right", "right", "right", "right"],
    children: [
      row([labels.target, labels.items, words.passed, words.failed, words.other, labels.progress, labels.rate]),
      ...[...groups].map(([k, own]) => row([typeof k === "string" ? k : textOf(k), ...counts(own)])),
      ...(groups.size > 1 ? [row([labels.total, ...counts(items)], true)] : []),
    ],
  };
}
