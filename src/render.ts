// 文書を方眼に割り付ける。
import GithubSlugger from "github-slugger";
import { imageSize } from "image-size";
import type { Blockquote, Code, Heading, Image, List, Paragraph, PhrasingContent, RootContent, Table } from "mdast";
import { toString } from "mdast-util-to-string";
import { markBlocks } from "./block.ts";
import { drawCover } from "./cover.ts";
import { fillCtrf, loadCtrf } from "./ctrf.ts";
import { SpecError, type Lang, type Warn } from "./error.ts";
import { Grid, type Rect } from "./grid.ts";
import { FIELDS, parseSpec, type Doc } from "./parse.ts";
import { drawnSheets } from "./parts.ts";
import { insertOf, type Part } from "./section.ts";
import { readTemplate, type Template, type TemplateSheet } from "./template.ts";
import { readTable, sideHeads, type Area } from "./table.ts";
import { hardWrap, isFixedPitch, longestUnit, textWidth, wrap } from "./text.ts";
import { BLOCK_PARTS, merge, RESERVED, resolveTheme, SECTION_PARTS, type LoadFile, type Theme } from "./theme.ts";
import { checkVersion } from "./version.ts";
import { languageOf, WORDS } from "./words.ts";
import { ref, writeXlsx, type Border, type Layout, type Line, type Run, type Style } from "./xlsx.ts";

export interface DiagramSource { code: string; line: number }
export interface Diagram { data: Uint8Array; width: number; height: number; title: string; /** 図の説明。空なら、図の種類を入れる */ alt: string }

export interface ConvertOptions {
  /** テーマの名前、YAML のパス、または設定のまとまり。省略すると front matter の theme に従う */
  theme?: unknown;
  /** テスト結果(CTRF)のファイル。省略すると front matter の ctrf に従う */
  ctrf?: string;
  /** 画像、テーマ、Excel の雛形、CTRF を読む。パスは原稿に書かれたまま渡す。ファイルがないときは、code が ENOENT のエラーにする */
  loadFile?: LoadFile;
  /** Mermaid を PNG にする。渡された順に、同じ数だけ返す */
  renderDiagrams?: (sources: DiagramSource[], theme: Theme["mermaid"]) => Promise<Diagram[]>;
  /** language は、message の言語 */
  onWarning?: (message: string, language: Lang) => void;
  /** 注意とエラーの言語。省略すると、原稿の言語に合わせる */
  messages?: Lang;
  /** front matter の masugrid: に書かれた版が合わないとき、止めるか(stop)、注意だけにするか(warn)。省略すると止める */
  versionMismatch?: "stop" | "warn";
}

// 用紙の大きさ(インチ、縦置き)。番号は Excel の paperSize
const PAPER: Record<number, readonly [number, number]> = { 1: [8.5, 11], 8: [11.69, 16.54], 9: [8.27, 11.69], 12: [10.12, 14.33], 13: [7.17, 10.12] };
// 行の高さは、プリンターの解像度に合わせて丸められ、1% ほど高くなることがある。その分を空けておく
const SAFE_HEIGHT = 0.95;
/** 字下げ1つ分の幅(px)の目安 */
const INDENT = 10;
const total = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** 見出し。番号と文字は描く前に決め、grid と row と page は描いたときに決まる */
interface TocEntry { depth: number; number: string; title: string; label: string; slug: string; listed: boolean; grid?: Grid; row: number; page: number }
interface Column { label: string; width: number | null; align?: Style["h"] }
/** 1つのセクションの見た目。テーマの sections に、目次、図と表の一覧、改訂履歴の決まった値を足したもの */
type Look = Theme["sections"][string] & { columns?: Column[] };
/** ページの土台。用紙と方眼、雛形のページ枠、本文を置く範囲 */
interface Ground { layout: Layout; pageRows: number; left: number; width: number; frame?: TemplateSheet; bars: { header: string | undefined; footer: string | undefined } }
interface Picture { data: Uint8Array; ext: "png" | "jpeg" | "gif"; width: number; height: number; alt: string; caption: string }
/** 番号の付いた図か表。grid と row は、描いたときに決まる */
interface Numbered { kind: "figure" | "table"; title: string; n: number; grid?: Grid; row: number; /** grid の何ページ目か */ page: number }
/** 文字の一部。to は、図や表の番号に置き換えた参照の行き先 */
interface Piece extends Run { to?: Numbered }

/** 本文の中の [図: 題名] と [表: 題名]、[Figure: 題名] と [Table: 題名]。題名の中の角括弧は、対になっていればよい */
const REFERENCE = /\[(図|表|Figure|Table)\s*[:：]\s*((?:[^[\]]|\[[^[\]]*\])+)\]/g;
const isPageBreak = (n: RootContent) => n.type === "html" && /^<!--\s*pagebreak\s*-->$/i.test(n.value.trim());
const isComment = (n: RootContent) => n.type === "html" && n.value.trim().startsWith("<!--");
/** 見出しや表の文字を比べるときの形。改行や空白の違いは無視する */
const bare = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
const plain = (runs: Run[]) => runs.map((r) => r.text).join("");

class Renderer {
  readonly doc: Doc;
  /** いま描いている所のテーマ。セクションを描く間だけ、そのセクションの見た目を重ねたものになる */
  theme: Theme;
  readonly warn: Warn;
  readonly words: typeof WORDS[Lang];
  /** 行の終わりの改行を、いつも空白にするか */
  readonly spaced: boolean;
  /** いま描いている所の土台。セクションを描く間だけ、そのセクションのものになる */
  ground: Ground;
  /** デフォルトの土台 */
  readonly base: Ground;
  readonly coverSheet?: TemplateSheet;
  /** ページ枠。テーマの frames と、雛形の {{body}} のあるシート。同じ名前なら frames のほう */
  readonly frames: TemplateSheet[];
  /** 雛形ではなく、テーマの cover.parts と frames から作ったシート */
  readonly drawn: Set<TemplateSheet | undefined>;
  /** シートごとの土台。ヘッダーとフッターを最後に付けるときに使う */
  readonly grounds = new Map<Grid, Ground>();
  fixed: boolean;
  readonly toc: TocEntry[] = [];
  readonly headings = new Map<RootContent, TocEntry>();
  readonly grids: Grid[] = [];
  /** 本文の中のリンク。飛び先の章がまだないことがあるので、最後に付ける */
  readonly anchors: { grid: Grid; row: number; col: number; rows: number; cols: number; slug: string }[] = [];
  readonly pictures: Map<RootContent, Picture | string>;
  readonly definitions = new Map<string, string>();
  /** 番号の付いた図と表。Markdown の節から引く */
  readonly numbered = new Map<RootContent, Numbered>();
  /** 表の題名として使った段落。本文には出さない */
  readonly titles = new Set<RootContent>();
  readonly references: (Rect & { grid: Grid; to: Numbered })[] = [];
  #warned = new Set<string>();
  /** いま描いているセクション */
  #part?: Part;
  /** 章ごとのシートの、いちばん新しい名前 */
  #chapter?: string;
  /** いま描いているセクションの列の指定 */
  #columns?: { list: Column[]; found: Set<Column>; where: { ja: string; en: string } };
  /** 下に空の行を足す表と、その行数 */
  #filled?: { node: RootContent | undefined; rows: number };
  /** 目次に、最後にページ番号を入れる処理 */
  readonly #fills: ((pageOf: (e: { grid?: Grid; page: number }) => number) => void)[] = [];
  /** {{ toc }} などを書いた場所と、そこに置くもの */
  readonly #inserts = new Map<RootContent, (g: Grid) => void>();
  #numbered: boolean;
  #slugger = new GithubSlugger();
  #names = new Set<string>();
  /** セクションだけで変えた、標準の文字 */
  #font: Style["font"];
  #listDepth = 0;
  #missing = new Set<string>();
  /** 差し込みに使った、variables の外に書かれた項目 */
  #loose = new Set<string>();

  constructor(doc: Doc, theme: Theme, template: Template | undefined, pictures: Map<RootContent, Picture | string>, language: Lang, warn: Warn) {
    this.doc = doc;
    this.theme = theme;
    this.warn = warn;
    this.words = WORDS[language];
    this.spaced = language === "en";
    this.pictures = pictures;
    this.fixed = isFixedPitch(theme.text.font);
    const own = drawnSheets(theme), sheets = (template?.sheets ?? []).filter((s) => markerOf(s) && !own.frames.some((f) => f.name === s.name));
    this.drawn = new Set([own.cover, ...own.frames]);
    this.frames = [...own.frames, ...sheets];
    // 日本語の会社の様式に、英語の原稿を流し込むこともある
    const covers = [...new Set([theme.labels.cover, ...(language === "en" ? [WORDS.ja.labels.cover] : [])])];
    this.coverSheet = own.cover ?? covers.map((c) => template?.sheets.find((s) => s.name === c)).find(Boolean);
    // ほかのセクションが名前で指しているシートは、そのセクションのもの。残りの最初のシートがデフォルトの枠になり、残りがなければデフォルトの枠はない
    const claimed = new Set(Object.values(theme.sections).map((x) => x.frame));
    const body = own.frames.find((s) => s.name === "default") ?? sheets.find((s) => !claimed.has(s.name));
    if (template && !this.coverSheet && !body) throw new SpecError(`Excel の雛形に、${covers.map((c) => `「${c}」`).join("か")}という名前のシートも、{{body}} と書いたセルもありません`, `The Excel template has no sheet named ${covers.map((c) => `"${c}"`).join(" or ")} and no cell with {{body}}`);
    this.base = this.groundOf(body);
    this.ground = this.base;

    const isTop = (n: RootContent): n is Heading => n.type === "heading" && n.depth === 1;
    const top = doc.parts.filter((p) => !p.name).flatMap((p) => p.nodes).find(isTop) ?? doc.body.find(isTop);
    this.#numbered = theme.numbering === "auto" ? !(top && /^(第?\d+|\d+[.．])/.test(toString(top))) : theme.numbering;
    for (const n of doc.body) if (n.type === "definition") this.definitions.set(n.identifier, n.url);
    for (const p of doc.parts) this.number(p.nodes);
    this.outline();
  }

  get layout(): Layout { return this.ground.layout; }
  get pageRows(): number { return this.ground.pageRows; }
  /** 本文を置く範囲。見出しは左端から、本文は1マス下げて置く */
  get left(): number { return this.ground.left; }
  get width(): number { return this.ground.width; }

  /** ページの土台を決める。雛形のシートがあれば、{{body}} の位置と大きさに従う */
  groundOf(s?: TemplateSheet): Ground {
    const { doc, theme, warn } = this;
    const { page } = theme;
    const cols = page.columns ?? (page.orientation === "landscape" ? 60 : 40);
    let layout: Layout = {
      columns: cols, cellW: page.cell, cellH: page.cell, titleRows: 0,
      gridlines: page.gridlines, orientation: page.orientation, paper: 9, margins: page.margins,
    };
    let left = 1, width = cols - 2;
    if (s) {
      const [row, col] = markerOf(s)!;
      left = col;
      width = s.merges.find((m) => m.row === row && m.col === col)?.cols ?? s.colPx.length - col * 2;
      if (new Set(s.colPx).size > 1) throw new SpecError(`雛形のシート「${s.name}」は、列の幅がそろっていません。{{body}} のあるシートは、すべての列を同じ幅にしてください`, `The columns of the template sheet "${s.name}" have different widths. On a sheet with {{body}}, make all columns the same width`);
      if (width < 20) throw new SpecError(`雛形のシート「${s.name}」は、本文の幅が ${width} マスしかありません。{{body}} のセルを、本文を置きたい幅まで横に結合してください`, `The body of the template sheet "${s.name}" is only ${width} cells wide. Merge the {{body}} cell across the width you want for the body`);
      if ([...s.cells].some(([k, c]) => Number(k.split(",")[0]) > row && cellText(c.value))) warn(`雛形のシート「${s.name}」の {{body}} より下に書かれた文字は写しません`, `Text below {{body}} on the template sheet "${s.name}" is not copied`);
      const largest = Math.max(theme.text.size, ...doc.parts.map((p) => (p.name && theme.sections[p.name]?.text?.size) || 0), ...doc.body.map((n) => (n.data?.block && theme.blocks[n.data.block]?.text?.size) || 0));
      if (largest * 1.35 > s.rowPx[row]! * 0.75) throw new SpecError(`雛形のシート「${s.name}」の {{body}} の行が低く、${largest}pt の文字が入りません`, `The {{body}} row on the template sheet "${s.name}" is too low for ${largest}pt text`);
      if (!PAPER[s.paper]) warn(`雛形のシート「${s.name}」の用紙の大きさには対応していないため、A4 にします`, `The paper size of the template sheet "${s.name}" is not supported, so A4 is used`);
      layout = {
        columns: s.colPx.length, cellW: s.colPx[0]!, cellH: s.rowPx[row]!, rowPx: s.rowPx.slice(0, row), titleRows: row,
        gridlines: s.gridlines, orientation: s.orientation, paper: PAPER[s.paper] ? s.paper : 9, margins: s.margins ?? page.margins,
      };
    }
    const bars = s && !this.drawn.has(s) ? { header: this.raw(s.header), footer: this.raw(s.footer) } : { header: this.bar(theme.header), footer: this.bar(theme.footer) };
    return { layout, pageRows: pageRowsOf(layout), left, width, frame: s, bars };
  }

  /** セクションの土台。ヘッダー、フッター、枠のうち、テーマに書かれたものだけをデフォルトから変える */
  groundFor(name: string): Ground {
    const { header, footer, frame } = Object.hasOwn(this.theme.sections, name) ? this.theme.sections[name]! : {} as Theme["sections"][string];
    let g = this.base;
    if (frame === false && g.frame) {
      const layout = { ...g.layout, rowPx: undefined, titleRows: 0 };
      g = { ...g, layout, pageRows: pageRowsOf(layout), frame: undefined };
    } else if (frame && frame !== "default") {
      const own = this.frames.find((s) => s.name === frame);
      if (!own) {
        throw new SpecError(`テーマの sections.${name}.frame の「${frame}」という名前の枠が、テーマの frames にも、Excel の雛形にもありません。${this.frames.length ? `使える名前は ${this.frames.map((s) => `「${s.name}」`).join("、")} です` : "frames に書くか、excelTemplate に、{{body}} と書いたセルのある雛形を指定してください"}`, `Neither frames in the theme nor the Excel template has the frame "${frame}" given in sections.${name}.frame. ${this.frames.length ? `You can use ${this.frames.map((s) => `"${s.name}"`).join(", ")}` : "Add it to frames, or set excelTemplate to a template with a {{body}} cell"}`);
      }
      g = this.#ground(own);
    }
    if (header === undefined && footer === undefined) return g;
    return { ...g, bars: { header: this.barOf(header, g.bars.header, "header"), footer: this.barOf(footer, g.bars.footer, "footer") } };
  }

  #grounds = new Map<TemplateSheet, Ground>();
  #ground(s: TemplateSheet): Ground {
    const g = this.#grounds.get(s) ?? (s === this.base.frame ? this.base : this.groundOf(s));
    this.#grounds.set(s, g);
    return g;
  }

  /** default、false、または自分の文字。書かれていなければ own のまま */
  barOf(v: Theme["cover"]["header"] | undefined, own: string | undefined, side: "header" | "footer"): string | undefined {
    return v === undefined || v === null ? own : v === "default" ? this.base.bars[side] : v === false ? undefined : this.bar(v);
  }

  // ヘッダーの & は書式の記号なので重ねる。文字サイズの直後に数字が続くと混ざるため空白を挟む
  bar(b: Theme["header"]): string {
    return ([["L", b.left], ["C", b.center], ["R", b.right]] as const)
      .map(([k, v]) => [k, this.fill(v, { page: "&P", pages: "&N" }, amp).trim()]).filter(([, v]) => v).map(([k, v]) => `&${k}&"${this.theme.text.font},${this.words.regular}"&9 ${v}`).join("");
  }
  raw(v: string | undefined): string | undefined { return v && this.fill(v, { page: "&P", pages: "&N" }, amp); }

  /** 見出しの番号と目次に載せる文字を、原稿の順で決める。目次は本文より前に描くので、描く前に決めておく */
  outline(): void {
    let numbers: number[] = [];
    const walk = (nodes: RootContent[], look: Look | undefined): void => nodes.forEach((n, i) => {
      if (n.type !== "heading") { if ("children" in n && n.type !== "footnoteDefinition") walk(n.children as RootContent[], look); return; }
      const d = n.depth;
      const title = plain(this.runs(n.children));
      let number = "";
      if (look?.numbering ?? this.#numbered) {
        if (!(look?.title && nodes[i] === titleOf(nodes))) {
          numbers = Array.from({ length: d }, (_, i) => (numbers[i] ?? (i === d - 1 ? 0 : 1)) + (i === d - 1 ? 1 : 0));
          number = `${numbers.join(".")}${d === 1 ? "." : ""}`;
        }
      }
      const e = { depth: d, number, title, label: number ? `${number} ${title}` : title, slug: this.#slugger.slug(title), listed: look?.toc ?? true, row: 0, page: 0 };
      this.headings.set(n, e);
      this.toc.push(e);
    });
    for (const p of this.doc.parts) walk(p.nodes, p.name === undefined ? undefined : this.look(p.name));
  }

  /** セクションの見た目。目次、図と表の一覧、改訂履歴は、テーマに書かれていなくても決まった形がある */
  look(name: string): Look {
    const { labels, revisions, sections } = this.theme;
    const own: Look = Object.hasOwn(sections, name) ? sections[name]! : {};
    if (name === "toc" || name === "figures" || name === "tables") return { title: labels[name], numbering: false, toc: false, ...own };
    if (name === "revisions") return { title: labels.revisions, numbering: false, toc: false, columns: revisions.columns ?? undefined, rows: revisions.rows, ...own };
    return own;
  }

  /** セクションの見た目を、文書全体のテーマに重ねて描く。書かれていない項目は、文書全体と同じになる */
  dressed<T>(name: string, draw: () => T): T {
    const { theme, fixed } = this, look = this.look(name);
    this.ground = this.groundFor(name);
    const over = Object.fromEntries(SECTION_PARTS.filter((k) => look[k]).map((k) => [k, look[k]]));
    this.theme = merge(theme, over) as Theme;
    this.fixed = isFixedPitch(this.theme.text.font);
    this.#font = look.text && { name: this.theme.text.font, size: this.theme.text.size, color: this.theme.text.color };
    try { return draw(); } finally { Object.assign(this, { theme, fixed }); this.#font = undefined; this.ground = this.base; }
  }

  /** <div class="名前"> で囲んだ部分の見た目を、まわりの見た目に重ねて描く。ページの土台は変えない */
  framed(g: Grid, name: string, draw: () => void): void {
    const { theme, fixed } = this, { font } = g, look = theme.blocks[name]!;
    this.theme = merge(theme, Object.fromEntries(BLOCK_PARTS.filter((k) => look[k]).map((k) => [k, look[k]]))) as Theme;
    if (look.text) {
      this.fixed = isFixedPitch(this.theme.text.font);
      g.font = { name: this.theme.text.font, size: this.theme.text.size, color: this.theme.text.color };
    }
    try { draw(); } finally { Object.assign(this, { theme, fixed }); g.font = font; }
  }

  /** 題名のある図と表に、原稿の順で番号を付ける。参照は図や表より前にも書けるので、描く前に決めておく */
  number(nodes: RootContent[]): void {
    const add = (node: RootContent, kind: Numbered["kind"], title: string) => {
      const n = [...this.numbered.values()].filter((x) => x.kind === kind).length + 1;
      this.numbered.set(node, { kind, title, n, row: 0, page: 0 });
    };
    nodes.forEach((n, i) => {
      const picture = this.pictures.get(n);
      if (picture !== undefined) { if (typeof picture !== "string" && picture.caption) add(n, "figure", picture.caption); }
      else if (n.type === "table") {
        const before = nodes[i - 1];
        const title = before?.type === "paragraph" && /^(?:表|Table)\s*[:：]\s*(\S.*)$/s.exec(this.join(toString(before, { includeHtml: false })))?.[1];
        if (title) { add(n, "table", title.trim()); this.titles.add(before); }
      } else if ("children" in n && n.type !== "footnoteDefinition") this.number(n.children as RootContent[]);
    });
  }

  /** 図や表に付ける「図 1  題名」 */
  caption({ kind, title, n }: Numbered): string {
    const { figure, table } = this.theme.labels;
    return (kind === "figure" ? figure : table).replaceAll("{n}", String(n)).replaceAll("{text}", () => title);
  }

  /** 本文の参照に入れる「図 1」。テーマの書き方から、題名とその手前の区切りを除く */
  shortName({ kind, title, n }: Numbered): string {
    const label = kind === "figure" ? this.theme.labels.figure : this.theme.labels.table;
    if (!label.includes("{n}")) return this.words.quoted(title);
    const [before, after = ""] = label.split("{text}", 2) as [string, string?];
    return (before.includes("{n}") ? before.replace(/[\s:：.．、,|/–—(（[「『【-]+$/, "") : after).trim().replaceAll("{n}", String(n));
  }

  /** 同じ注意は1回だけ出す */
  once(ja: string, en: string): void { if (!this.#warned.has(ja)) this.warn(ja, en); this.#warned.add(ja); }

  /** [図: 題名] と [表: 題名] を番号に置き換える。行き先のないものは、書かれたまま残す */
  refer(text: string, style: Omit<Run, "text">, line = 0): Piece[] {
    const key = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
    const warn: Warn = (m, en) => this.once(m, en); // 行数を数えるときと描くときの2回通る
    const out: Piece[] = [];
    let at = 0;
    for (const m of text.matchAll(REFERENCE)) {
      const [word, title] = [m[1]!, m[2]!.trim()], kind = word === "図" || word === "Figure" ? "figure" : "table", name = kind === "figure" ? "図" : "表";
      const [to, twin] = [...this.numbered.values()].filter((x) => x.kind === kind && key(x.title) === key(title));
      if (!to) { warn(`${line} 行目: 参照先の${name}がありません: [${word}: ${title}]。${kind === "figure" ? "図の説明(Mermaid の accTitle か、画像の説明)" : "表のすぐ前に書いた「表: 題名」の題名"}と同じ文字にしてください`, `Line ${line}: there is no ${kind} called "${title}" for [${word}: ${title}]. Use the same text as ${kind === "figure" ? "the title of the figure (accTitle in Mermaid, or the description of the image)" : "the title in \"Table: title\" right before the table"}`); continue; }
      if (twin) warn(`${line} 行目: 「${title}」という題名の${name}が2つ以上あるため、最初の${name}を指しました`, `Line ${line}: more than one ${kind} is called "${title}", so this points to the first one`);
      out.push({ ...style, text: text.slice(at, m.index) }, { ...style, text: this.shortName(to), to });
      at = m.index + m[0].length;
    }
    const rest = text.slice(at);
    if (/\[(図|表|Figure|Table)\s*[:：][^\]]*$/.test(rest)) warn(`${line} 行目: [図: 題名] や [表: 題名] の中では、太字やコードなどの書式を使えません。文字だけで書いてください`, `Line ${line}: [Figure: title] and [Table: title] can't contain bold, code or other formatting. Use plain text`);
    return [...out, { ...style, text: rest }];
  }

  /** セルに入れる文字と、リンクの行き先。Excel のリンクはセルに1つなので、行き先が1つに決まるときだけ付ける */
  linked(runs: Piece[], color = this.theme.link.color): { value: string | Run[]; to?: Numbered } {
    const all = new Set(runs.filter((r) => r.to || r.underline).map((r) => r.to));
    const to = all.size === 1 ? [...all][0] : undefined;
    return { value: simplify(runs.map(({ to: own, ...r }) => (own && to ? { ...r, color, underline: true } : r))), to };
  }

  /** {{title}} などを文書の情報に置き換える。書かれていない項目は空にする */
  fill(text: string, extra: Record<string, string> = {}, escape = (s: string) => s): string {
    return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => {
      const value = extra[key] ?? this.doc.fields[key];
      if (value === undefined && !FIELDS.has(key) && !this.#missing.has(key)) {
        this.#missing.add(key);
        this.warn(`{{${key}}} に入れる文字が front matter の variables にありません。空にしました`, `There is no text for {{${key}}} in variables in the front matter, so it is left empty`);
      }
      if (!(key in extra) && this.doc.loose.has(key)) this.#loose.add(key);
      return key in extra ? value! : escape(value ?? "");
    });
  }

  /** cols マスに入る全角文字の数 */
  chars(cols: number, size = this.theme.text.size): number {
    return ((cols * this.layout.cellW - 6) * 0.97) / (size * 96 / 72);
  }
  /** 文字を収めるのに要る行数 */
  lines(text: string, cols: number, size = this.theme.text.size): number {
    const lines = wrap(text, this.chars(cols, size), this.fixed).length;
    return Math.ceil(lines * Math.max(1, (size * 1.35) / (this.layout.cellH * 0.75)));
  }
  box(line: Line | null = this.theme.table.line, color = this.theme.table.lineColor): Border | undefined {
    const e = line && { line, color };
    return e ? { left: e, right: e, top: e, bottom: e } : undefined;
  }

  /** シート名に使えない文字を除き、重ならない名前を決める */
  claim(name: string): string {
    const clean = name.replace(/[\\/?*:[\]\u0000-\u001f]/g, " ").replace(/^'+|'+$/g, "").trim() || this.theme.labels.body;
    let unique = clean.slice(0, 31);
    // Excel は大文字と小文字だけが違うシート名も重複とみなす
    for (let i = 2; this.#names.has(unique.toLowerCase()); i++) unique = `${clean.slice(0, 28)}(${i})`;
    this.#names.add(unique.toLowerCase());
    return unique;
  }

  sheet(name: string): Grid {
    const unique = this.claim(name);
    const g = new Grid(unique, this.layout, this.pageRows);
    g.font = this.#font;
    this.grounds.set(g, this.ground);
    const t = this.ground.frame;
    if (t) {
      stamp(g, t, this.layout.titleRows, (v) => this.fill(v, { sheet: unique }));
      const { left, right, bottom } = this.rails(t);
      g.fullPages = !!(bottom || (this.drawn.has(t) && (left || right)));
    }
    return g;
  }

  // ---- 文字

  /** Markdown の改行は空白扱い。ただし和文どうしの間に空白は入れない */
  join(s: string): string {
    return s.replace(/([^\n])\n([^\n])/gu, (_, a: string, b: string) => (this.spaced || (/[\u0000-\u024f]/.test(a) && /[\u0000-\u024f]/.test(b)) ? `${a} ${b}` : a + b));
  }

  runs(nodes: PhrasingContent[], style: Omit<Run, "text"> = {}): Piece[] {
    return nodes.flatMap((n): Piece[] => {
      switch (n.type) {
        case "text": return this.refer(this.join(n.value), style, n.position?.start.line);
        case "strong": return this.runs(n.children, { ...style, bold: true });
        case "emphasis": return this.runs(n.children, { ...style, italic: true });
        case "delete": return this.runs(n.children, { ...style, strike: true });
        case "inlineCode": return [{ ...style, color: this.theme.code.inlineColor, text: n.value }];
        case "break": return [{ ...style, text: "\n" }];
        case "link": case "linkReference": {
          const url = n.type === "link" ? n.url : this.definitions.get(n.identifier) ?? "";
          const label = this.runs(n.children, { ...style, color: this.theme.link.color, underline: true }).map(({ to: _, ...r }) => r);
          // セルの一部だけをリンクにすることはできないので、紙でも分かるように URL を添える
          return !this.theme.link.showUrl || url.startsWith("#") || !url || plain(label) === url || `mailto:${plain(label)}` === url
            ? label : [...label, { ...style, text: this.words.url(url) }];
        }
        case "image": case "imageReference":
          this.warn(`${n.position?.start.line} 行目: 文の途中の画像は貼れません。前後に空行を入れてください`, `Line ${n.position?.start.line}: an image in the middle of text can't be placed. Put blank lines before and after it`);
          return [{ ...style, text: this.words.image(n.alt ?? "") }];
        case "html":
          if (/^<br\s*\/?>$/i.test(n.value)) return [{ ...style, text: "\n" }];
          if (!n.value.startsWith("<!--")) this.warn(`${n.position?.start.line} 行目: HTML は無視しました: ${n.value}`, `Line ${n.position?.start.line}: HTML was ignored: ${n.value}`);
          return [];
        case "footnoteReference":
          this.warn(`${n.position?.start.line} 行目: 脚注にはまだ対応していません`, `Line ${n.position?.start.line}: footnotes are not supported yet`);
          return [{ ...style, text: `[${n.identifier}]` }];
        default: return [];
      }
    }).filter((r) => r.text);
  }

  /** 範囲に文字を置き、使った行数だけ進む。置いた範囲を返す */
  text(g: Grid, col: number, cols: number, runs: Piece[], style: Style = {}): Rect {
    const rows = this.lines(plain(runs), cols, style.font?.size);
    g.need(Math.min(rows, this.pageRows));
    const area = { row: g.row, col, rows, cols };
    const { value, to } = this.linked(runs);
    g.put(area, value, { wrap: true, v: "top", ...style });
    if (to) this.references.push({ grid: g, ...area, to });
    g.row += rows;
    return area;
  }

  // ---- ブロック

  blocks(g: Grid, all: RootContent[], col: number, cols: number, tight = false): void {
    const nodes = all.filter((n) => !this.titles.has(n));
    nodes.forEach((n, i) => {
      if (n.type === "definition") return;
      if (i > 0 && !tight && nodes[i - 1]!.type !== "heading") g.gap();
      const draw = () => this.block(g, n, nodes.slice(i + 1).find((x) => x.type !== "definition" && x.type !== "html"), col, cols);
      if (n.data?.block) this.framed(g, n.data.block, draw); else draw();
    });
  }

  block(g: Grid, n: RootContent, next: RootContent | undefined, col: number, cols: number): void {
    if (this.#inserts.has(n)) return this.#inserts.get(n)!(g);
    const picture = this.pictures.get(n);
    if (picture !== undefined) return this.figure(g, picture, col, cols, this.numbered.get(n));
    switch (n.type) {
      case "heading": return this.heading(g, n, next, cols);
      case "paragraph": return this.paragraph(g, n, col, cols);
      case "list": return this.list(g, n, col, cols);
      case "table": return this.table(g, n, col, cols);
      case "code": return this.code(g, n, col, cols);
      case "blockquote": return this.quote(g, n, col, cols);
      case "thematicBreak":
        g.need(1);
        g.frame({ row: g.row, col, rows: 1, cols }, { border: { bottom: { line: "thin", color: this.theme.table.lineColor } } });
        g.row++;
        return;
      case "html":
        if (isPageBreak(n)) g.pageBreak();
        else if (!isComment(n) && !n.data?.told) this.warn(`${n.position?.start.line} 行目: HTML は無視しました`, `Line ${n.position?.start.line}: HTML was ignored`);
        return;
      case "footnoteDefinition":
        this.text(g, col, cols, [{ text: `[${n.identifier}] ${toString(n)}` }]);
        return;
      default: this.warn(`${n.position?.start.line} 行目: ${n.type} には対応していません`, `Line ${n.position?.start.line}: ${n.type} is not supported`);
    }
  }

  /** 見出しだけがページの最後に残らないように、続く内容の最初の部分の行数を見積もる */
  firstRows(n: RootContent | undefined, cols: number): number {
    if (!n || n.type === "heading") return 3;
    const p = this.pictures.get(n);
    if (p !== undefined) return typeof p === "string" ? 2 : Math.ceil(this.fit(p, cols).height / this.layout.cellH) + 1;
    if (n.type === "table") return this.numbered.has(n) ? 7 : 6;
    return 3;
  }

  heading(g: Grid, n: Heading, next: RootContent | undefined, bodyCols: number): void {
    const d = n.depth;
    const e = this.headings.get(n)!;
    const { label } = e;
    const h = this.theme.headings[`h${d}`];
    const cols = this.width;
    const rows = Math.max(h.rows, this.lines(label, cols - 1 - h.indent * INDENT / this.layout.cellW, h.size));
    if (!g.atPageTop) g.gap(1);
    g.need(rows + this.firstRows(next, bodyCols));
    Object.assign(e, { grid: g, row: g.row, page: g.page });
    g.put({ row: g.row, col: this.left, rows, cols }, label, {
      font: { bold: h.bold, size: h.size, color: h.color }, fill: h.fill ?? undefined,
      border: h.line || h.barColor ? { bottom: h.line ? { line: h.line, color: h.lineColor } : undefined, left: h.barColor ? { line: "thick", color: h.barColor } : undefined } : undefined,
      wrap: true, v: "center", ...(h.indent ? { indent: h.indent } : {}),
    });
    g.row += rows;
    if (h.rows > 1 && next?.type !== "heading") g.gap();
  }

  paragraph(g: Grid, n: Paragraph, col: number, cols: number): void {
    const { row } = this.text(g, col, cols, this.runs(n.children));
    const only = n.children.length === 1 ? n.children[0]! : undefined;
    if (only?.type === "link") {
      const area = { row, col, rows: 1, cols };
      if (only.url.startsWith("#")) this.anchors.push({ grid: g, ...area, slug: decodeURIComponent(only.url.slice(1)) });
      else if (/^(https?|mailto):/i.test(only.url)) g.links.push({ ...area, url: only.url });
    }
  }

  list(g: Grid, n: List, col: number, cols: number): void {
    const last = (n.start ?? 1) + n.children.length - 1;
    const { bullets } = this.theme.list;
    const bullet = bullets[Math.min(this.#listDepth++, bullets.length - 1)]!;
    const markCols = n.ordered && last >= 10 ? 2 : 1;
    n.children.forEach((item, i) => {
      if (i > 0 && n.spread) g.gap();
      const mark = item.checked != null ? (item.checked ? "☑" : "☐") : n.ordered ? `${(n.start ?? 1) + i}.` : bullet;
      const [first, ...rest] = item.children.filter((x) => !this.titles.has(x));
      // 印と本文が別のページに分かれないよう、先に場所を確保する
      g.need(first?.type === "paragraph" ? Math.min(this.lines(plain(this.runs(first.children)), cols - markCols), this.pageRows) : 1);
      g.put({ row: g.row, col, rows: 1, cols: markCols }, mark, { v: "top", h: n.ordered ? "right" : "center" });
      if (first) this.block(g, first, rest[0], col + markCols, cols - markCols);
      else g.row++;
      for (const [k, child] of rest.entries()) {
        if (child.type !== "list" || item.spread) g.gap();
        this.block(g, child, rest[k + 1], col + markCols, cols - markCols);
      }
    });
    this.#listDepth--;
  }

  table(g: Grid, n: Table, col: number, cols: number): void {
    const { cells, areas, heads } = readTable(n, (ja, en) => this.once(ja, en), this.theme.table.head === "left");
    const rows = cells.map((r) => r.map((c) => (c ? this.runs(c.children) : [])));
    const align = n.align?.map((a) => a ?? undefined) ?? [];
    const filled = this.#filled?.node === n ? this.#filled.rows : 0;
    // 列の指定は、見出しの文字が同じ列に使う。セクションに違う形の表が混ざっていても、当てはまる列だけに効く
    const own = this.#columns;
    const columns = rows[0]!.map((_, x) => own?.list.find((c) => rows.slice(0, heads).some((r) => r[x]!.length && bare(plain(r[x]!)) === bare(c.label))));
    for (const c of columns) if (c) own!.found.add(c);
    // 表に決まった形のない改訂履歴は、front matter から作るときと同じ形にする
    const usual = own || this.#part?.name !== "revisions" ? [] : rows[0]!.map((r) => this.theme.labels.revisionColumns.map(bare).indexOf(bare(plain(r))));
    const widest = usual.indexOf(3);
    this.rows(g, rows, col, cols, columns.map((c, x) => c?.align ?? align[x] ?? (usual[x]! >= 0 && usual[x]! < 3 ? "center" : undefined)), {
      heads, areas, numbered: this.numbered.get(n), atLeast: filled,
      widths: columns.map((c) => c?.width ?? null), widest: widest < 0 ? undefined : widest, where: own?.where,
    });
  }

  /** 表を描く。上を見出しにする表では、rows の先頭の heads 行が見出し。areas は結合の範囲で、省略すると結合なし。widths が null の列の幅は、中身に合わせる */
  rows(g: Grid, rows: Piece[][][], col: number, cols: number, align: (Style["h"])[] = [], options: { heads?: number; areas?: Area[][]; widths?: (number | null)[]; widest?: number; where?: { ja: string; en: string }; numbered?: Numbered; atLeast?: number } = {}): void {
    const { numbered, atLeast = 0 } = options;
    const areas = options.areas ?? rows.map((r, row) => r.map((_, i) => ({ row, col: i, rows: 1, cols: 1 })));
    const look = this.theme.table;
    const heads = look.head === "left" ? 0 : options.heads ?? 1;
    const sides = look.head === "top" ? 0 : sideHeads(areas, heads);
    const isHead = (y: number, x: number) => y < heads || x < sides;
    const runs = rows.map((r, y) => r.map((c, x) => (isHead(y, x) ? c.map((p) => ({ ...p, bold: look.headBold, color: look.headColor })) : c)));
    // 横に結合したセルの文字は、1列の幅を決める材料にしない
    const alone = runs.map((r, y) => r.map((c, x) => (areas[y]![x]!.cols > 1 ? [] : c)));
    // 幅を決めていない列で、残りの幅を分ける。余りは widest の列に渡す
    const given = options.widths ?? runs[0]!.map(() => null);
    const free = given.flatMap((w, i) => (w === null ? [i] : []));
    const rest = cols - given.reduce<number>((a, w) => a + (w ?? 0), 0);
    if (free.length < given.length && rest < free.length) throw new SpecError(`${options.where?.ja} の width の合計が大きすぎて、表が ${cols} マスの幅に入りません。小さくするか、なしにしてください`, `The widths in ${options.where?.en} add up to too much, so the table doesn't fit in ${cols} cells. Make them smaller, or leave them out`);
    const widest = free.indexOf(options.widest ?? -1);
    const shared = free.length ? this.columnWidths(alone.map((r) => free.map((i) => r[i]!)), rest, widest < 0 ? undefined : widest, free.filter((i) => i < sides).length) : [];
    const widths = given.map((w, i) => w ?? shared[free.indexOf(i)]!);
    const lefts = widths.map((_, i) => col + total(widths.slice(0, i)));
    const span = (a: Area) => total(widths.slice(a.col, a.col + a.cols));
    const heights = new Map<Area, number>();
    const measure = (a: Area) => {
      if (!heights.has(a)) heights.set(a, this.lines(plain(runs[a.row]![a.col]!), span(a) - look.indent * INDENT / this.layout.cellW));
      return heights.get(a)!;
    };
    const edge = { line: look.line, color: look.lineColor };
    const border: Border | undefined = look.sides ? this.box() : { top: edge, bottom: edge };

    const style = (h: Style["h"], fill: string | null): Style =>
      ({ border, wrap: true, v: "center", h, fill: fill ?? undefined, ...(look.indent && h !== "center" ? { indent: look.indent } : {}) });

    /** from 行目から to 行目の前までの、各行の高さ。縦に結合したセルの文字が入りきらなければ、最後の行を高くする */
    const sizes = (from: number, to: number): number[] => {
      const h = Array.from({ length: to - from }, (_, i) => (from + i < heads ? look.headRows : 1));
      const tall = new Set<Area>();
      for (let y = from; y < to; y++) for (const a of areas[y]!) {
        if (Math.max(a.row, from) + 1 === Math.min(a.row + a.rows, to)) h[y - from] = Math.max(h[y - from]!, measure(a));
        else tall.add(a);
      }
      for (const a of [...tall].sort((p, q) => p.row + p.rows - q.row - q.rows)) {
        const [first, last] = [Math.max(a.row, from) - from, Math.min(a.row + a.rows, to) - from];
        h[last - 1]! += Math.max(0, measure(a) - total(h.slice(first, last)));
      }
      return h;
    };
    /** 範囲の外まで続く結合は、ここで区切り、文字をもう一度入れる */
    const draw = (from: number, to: number, fill: string | null) => {
      const h = sizes(from, to);
      for (const a of new Set(areas.slice(from, to).flat())) {
        const head = isHead(a.row, a.col);
        const [first, last] = [Math.max(a.row, from) - from, Math.min(a.row + a.rows, to) - from];
        const place = { row: g.row + total(h.slice(0, first)), col: lefts[a.col]!, rows: total(h.slice(first, last)), cols: span(a) };
        // 横に結合した列の寄せ方が違うときは、左に寄せる
        const own = align.slice(a.col, a.col + a.cols);
        const side = a.row < heads && look.headAlign === "center" ? "center" : (own.every((h) => h === own[0]) && own[0]) || "left";
        const { value, to: target } = this.linked(runs[a.row]![a.col]!, head ? look.headColor : undefined);
        if (target) this.references.push({ grid: g, ...place, to: target });
        g.put(place, value, style(side, head ? look.headFill ?? fill : fill));
      }
      g.row += total(h);
    };
    const drawHead = () => draw(0, heads, look.headFill);
    const stripe = (i: number) => (i % 2 ? look.stripe : null);

    // 縦の結合でつながった行のまとまり。半ページまでなら、なるべくページの境目で分けない
    const blocks: { from: number; to: number; whole: boolean }[] = [];
    for (let from = heads, to; from < rows.length; from = to) {
      to = from + 1;
      for (let y = from; y < to; y++) to = Math.max(to, ...areas[y]!.map((a) => a.row + a.rows));
      blocks.push({ from, to, whole: to === from + 1 || total(sizes(from, to)) <= this.pageRows / 2 });
    }
    const label = numbered && this.caption(numbered);
    const labelRows = label ? Math.min(this.lines(label, cols), 6) : 0;
    const [top] = blocks;
    g.need(labelRows + total(sizes(0, heads)) + (top ? total(sizes(top.from, top.whole ? top.to : top.from + 1)) : 0));
    if (numbered) Object.assign(numbered, { grid: g, row: g.row, page: g.page });
    if (label) {
      g.put({ row: g.row, col, rows: labelRows, cols }, label, { h: "center", wrap: true });
      g.row += labelRows;
    }
    drawHead();
    for (const [i, { from, to, whole }] of blocks.entries()) {
      for (let at = from, next; at < to; at = next) {
        next = whole ? to : at + 1;
        // 表がページをまたぐときは、次のページの先頭にも見出し行を付ける
        if (g.need(at > from ? this.pageRows : total(sizes(at, next)))) drawHead();
        while (next < to && g.fits(total(sizes(at, next + 1)))) next++;
        draw(at, next, stripe(i));
      }
    }
    for (let i = 0; i < atLeast - (rows.length - heads) && g.fits(1); i++) {
      widths.forEach((w, x) => g.put({ row: g.row, col: lefts[x]!, rows: 1, cols: w }, "", style(align[x] ?? "left", (x < sides && look.headFill) || stripe(blocks.length + i))));
      g.row++;
    }
  }

  /** 表の列幅をマスの数で決める。合計は必ず cols になる。余った幅は widest の列、指定がなければいちばん長い列に渡す。左に見出しの列が sides 列あるときは、残りの列で等しく分ける */
  columnWidths(rows: Run[][][], cols: number, widest?: number, sides = 0): number[] {
    const count = rows[0]!.length;
    if (count > cols) throw new SpecError(`列が ${count} 個ある表は、${cols} マスの幅に入りません。テーマの page.orientation を landscape にするか、page.columns を増やしてください`, `A table with ${count} columns doesn't fit in ${cols} cells. Set page.orientation to landscape in the theme, or increase page.columns`);
    const em = this.theme.text.size * 96 / 72;
    const pad = 6 + this.theme.table.indent * INDENT;
    const units = (chars: number) => Math.max(1, Math.ceil((chars * em / 0.97 + pad) / this.layout.cellW));
    const cell = (i: number) => rows.map((r) => plain(r[i] ?? []));
    const natural = Array.from({ length: count }, (_, i) => units(Math.max(1, ...cell(i).flatMap((t) => t.split("\n").map((l) => textWidth(l, this.fixed))))));
    const least = Array.from({ length: count }, (_, i) => Math.min(natural[i]!, units(Math.max(2, ...cell(i).map((t) => longestUnit(t, this.fixed))))));
    const pick = (score: (i: number) => number) => natural.reduce((best, _, i) => (score(i) > score(best) ? i : best), 0);
    if (total(natural) <= cols) {
      const w = [...natural], extra = cols - total(natural), free = count - sides;
      if (widest === undefined && sides && free) return w.map((v, i) => (i < sides ? v : v + Math.floor(extra / free) + (i >= count - extra % free ? 1 : 0)));
      w[widest ?? pick((i) => natural[i]!)]! += extra;
      return w;
    }
    const w = [...least];
    while (total(w) > cols) w[pick((i) => w[i]!)]!--;
    while (total(w) < cols) w[pick((i) => natural[i]! / w[i]!)]!++;
    return w;
  }

  code(g: Grid, n: Code, col: number, cols: number): void {
    const look = this.theme.code;
    const lines = n.value.replaceAll("\t", "    ").split("\n").flatMap((l) => hardWrap(l, this.chars(cols - 1), this.fixed));
    g.need(Math.min(lines.length, 5));
    let start = g.row;
    const close = () => g.frame({ row: start, col, rows: g.row - start, cols }, { fill: look.fill ?? undefined, border: this.box(look.line, look.lineColor) });
    for (const line of lines) {
      if (g.need(1) && g.row > start) { close(); start = g.row; } // 枠はページごとに閉じる
      g.cells.set(`${g.row},${col}`, { style: { v: "center" } });
      g.cells.set(`${g.row},${col + 1}`, { value: line, style: { v: "center", ...(g.font && { font: g.font }) } });
      g.row++;
    }
    close();
  }

  quote(g: Grid, n: Blockquote, col: number, cols: number): void {
    const { quote: look, alerts } = this.theme;
    let children = n.children as RootContent[];
    const p = children[0];
    const t = p?.type === "paragraph" ? p.children[0] : undefined;
    const alert = t?.type === "text" ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/.exec(t.value) : null;
    const kind = alert?.[1] ?.toLowerCase() as keyof Theme["alerts"] | undefined;
    const colors = kind && alerts[kind];
    const start = g.row;
    if (alert && kind && p?.type === "paragraph" && t?.type === "text") {
      this.text(g, col + 1, cols - 1, [{ text: this.words.alerts[kind], bold: true, ...(colors?.color && { color: colors.color }) }]);
      const rest = [{ ...t, value: t.value.slice(alert[0].length) }, ...p.children.slice(1)];
      children = [...(toString(rest) ? [{ ...p, children: rest }] : []), ...children.slice(1)];
    }
    this.blocks(g, children, col + 1, cols - 1);
    g.frame({ row: start, col, rows: g.row - start, cols }, {
      fill: colors?.fill ?? look.fill ?? undefined,
      border: look.bar ? { left: { line: look.bar, color: colors?.barColor ?? look.barColor } } : undefined,
    });
  }

  fit(p: { width: number; height: number }, cols: number): { width: number; height: number } {
    const k = Math.min(1, (cols * this.layout.cellW) / p.width, ((this.pageRows - 6) * this.layout.cellH) / p.height);
    return { width: p.width * k, height: p.height * k };
  }

  figure(g: Grid, p: Picture | string, col: number, cols: number, numbered?: Numbered): void {
    if (typeof p === "string") { this.text(g, col, cols, [{ text: p, color: "C00000" }]); return; }
    const { width, height } = this.fit(p, cols);
    const rows = Math.ceil(height / this.layout.cellH);
    const label = numbered && this.caption(numbered);
    const captionRows = label ? Math.min(this.lines(label, cols), 6) : 0;
    g.need(rows + captionRows);
    if (numbered) Object.assign(numbered, { grid: g, row: g.row, page: g.page });
    const { cellW } = this.layout;
    const left = (cols * cellW - width) / 2;
    g.pictures.push({ row: g.row, col: col + Math.floor(left / cellW), offsetX: left % cellW, width, height, data: p.data, ext: p.ext, alt: p.alt });
    g.row += rows;
    if (label) {
      g.put({ row: g.row, col, rows: captionRows, cols }, label, { h: "center", wrap: true });
      g.row += captionRows;
    }
  }

  // ---- 文書全体

  /** セクションの外の本文。章ごとにシートを分ける */
  body(part: Part): void {
    const split = this.theme.sheets.splitByChapter;
    const chapters: RootContent[][] = [];
    for (const n of part.nodes) {
      const started = chapters.at(-1)?.some((x) => x.type !== "definition") ?? false;
      if (!started && isPageBreak(n)) continue; // 章は新しいページから始まるので、先頭の改ページは白紙になるだけ
      if (!chapters.length || (split && n.type === "heading" && n.depth === 1 && started)) chapters.push([]);
      chapters.at(-1)!.push(n);
    }
    for (const nodes of chapters) {
      const h = nodes.find((n): n is Heading => n.type === "heading");
      if (split && h?.depth === 1 && nodes.indexOf(h) === 0) this.#chapter = `${this.headings.get(h)!.number}${toString(h)}`;
      const g = this.sheet(this.#chapter ?? this.theme.labels.body); // 章の途中にセクションがあると、続きは同じ章の名前になる
      g.row++;
      this.blocks(g, nodes, this.left + 1, this.width - 1);
      g.trim();
      this.grids.push(g);
    }
  }

  /** 1つのセクションを、1枚のシートにする */
  section(part: Part & { name: string }): void {
    const look = this.look(part.name);
    const nodes = part.nodes.slice(part.nodes.findIndex((n) => !isPageBreak(n)));
    const head = look.title ? titleOf(nodes) : undefined;
    const first = nodes.find((n): n is Heading => n.type === "heading");
    const e = head ?? (look.title ? undefined : first) ? this.headings.get((head ?? first)!)! : undefined;
    const title = look.title ? e?.title ?? look.title : undefined;
    const g = this.sheet(title ?? (e ? `${e.number}${e.depth > 1 && e.number ? " " : ""}${e.title}` : part.name));
    if (head) Object.assign(e!, { grid: g, row: g.row + 1, page: 0 });

    this.#part = part;
    this.#columns = look.columns && { list: look.columns, found: new Set(), where: { ja: `テーマの sections.${part.name}.columns`, en: `sections.${part.name}.columns in the theme` } };
    this.#filled = { node: nodes.findLast((n) => n.type === "table"), rows: look.rows ?? 0 };
    for (const n of nodes) {
      const key = insertOf(n);
      if (key === "toc") this.#inserts.set(n, (g) => this.contents(g, look.depth ?? this.theme.sheets.tocDepth));
      else if (key === "figures" || key === "tables") this.#inserts.set(n, (g) => this.captions(g, key === "figures" ? "figure" : "table", n.position!.start.line));
      else if (key) {
        const [ja, en] = key === "revisions" ? ["改訂履歴は、セクションの中に表で書いてください", "Write the revision history as a table in the section"]
          : key === "ctrf" ? ["front matter の ctrf にテスト結果のファイルを書くと、件数の表になります", "It becomes a table of counts when ctrf in the front matter has a test result file"]
          : ["使えるのは {{ toc }}、{{ figures }}、{{ tables }}、{{ ctrf }} です", "You can use {{ toc }}, {{ figures }}, {{ tables }} and {{ ctrf }}"];
        this.warn(`${n.position?.start.line} 行目: {{ ${key} }} という差し込みはありません。${ja}`, `Line ${n.position?.start.line}: there is no {{ ${key} }}. ${en}`);
      }
    }
    // 題のあるページは、改訂履歴と同じように左端から置く。見出しのあるページは、本文と同じように1マス下げる
    if (title) this.title(g, title); else g.row++;
    const inset = title ? 0 : 1;
    this.blocks(g, nodes.filter((n) => n !== head), this.left + inset, this.width - inset);
    g.trim();
    this.grids.push(g);

    const lost = this.#columns?.list.filter((c) => !this.#columns!.found.has(c)) ?? [];
    if (lost.length) this.warn(`${part.line} 行目: <section class="${part.name}"> の表に、テーマの columns に書かれた列がありません: ${lost.map((c) => c.label.replaceAll("\n", "")).join("、")}`, `Line ${part.line}: the tables in <section class="${part.name}"> don't have these columns from columns in the theme: ${lost.map((c) => c.label.replaceAll("\n", "")).join(", ")}`);
    if (RESERVED.get(part.name) === "held") {
      this.warn(`${part.line} 行目: 「${part.name}」は、これから働きを付けるために空けてある名前です。いまはデフォルトと同じように出力しますが、ほかの名前にしてください`, `Line ${part.line}: "${part.name}" is a name kept for future use. It looks like the default for now, but use another name`);
    } else if (!RESERVED.has(part.name) && !Object.hasOwn(this.theme.sections, part.name)) {
      this.warn(`${part.line} 行目: テーマの sections に「${part.name}」がないため、<section class="${part.name}"> はデフォルトと同じ見た目にしました`, `Line ${part.line}: the theme has no "${part.name}" in sections, so <section class="${part.name}"> looks like the default`);
    }
    this.#part = this.#columns = this.#filled = undefined;
  }

  cover(): Grid {
    const { doc: d, theme, layout } = this;
    const { cover: look, labels } = theme;
    const t = this.coverSheet;
    if (t) {
      const g = new Grid(this.claim(labels.cover), {
        columns: t.colPx.length, cellW: layout.cellW, cellH: layout.cellH, colPx: t.colPx, rowPx: t.rowPx, titleRows: 0,
        gridlines: t.gridlines, orientation: t.orientation, paper: PAPER[t.paper] ? t.paper : 9, margins: t.margins ?? theme.page.margins,
      }, t.rowPx.length);
      stamp(g, t, t.rowPx.length, (v) => this.fill(v, { sheet: labels.cover }));
      g.row = t.rowPx.length;
      return g;
    }
    // 雛形がないときは、本文と同じ方眼に、テーマの cover.layout の形で置く。
    // 表紙は必ず1ページに縮めて印刷するので、行の高さの丸めに備えた空きは要らない。center だけは、前からの位置を保つ
    const rows = look.layout === "center" ? this.pageRows : Math.floor(this.pageRows / SAFE_HEIGHT);
    const g = new Grid(this.claim(labels.cover), { ...layout, rowPx: undefined, titleRows: 0 }, rows);
    drawCover(g, {
      theme, columns: layout.columns, rows,
      title: d.title || this.words.untitled, subtitle: d.subtitle, client: d.client, author: d.author, date: d.date,
      version: d.version && this.fill(labels.version), documentId: d.documentId, documentIdLine: d.documentId && this.fill(labels.documentId),
      approval: d.approval ?? look.approval, lines: (v, cols, size) => this.lines(v, cols, size), box: () => this.box(), stampDate: this.words.stampDate,
    });
    return g;
  }

  title(g: Grid, text: string): void {
    const { h1 } = this.theme.headings;
    const { size, color, align, line, lineColor } = this.theme.titles;
    g.row++;
    g.put({ row: g.row, col: this.left, rows: 2, cols: this.width }, text, {
      font: { size: size ?? h1.size, color: color ?? h1.color, bold: true }, h: align, border: line ? { bottom: { line, color: lineColor } } : undefined,
    });
    g.row += 3;
  }

  /** front matter の revisions から作る改訂履歴。次のメジャーで外す */
  revisions(): Grid {
    const { title, rows: atLeast } = this.look("revisions");
    const name = title ?? this.theme.labels.revisions;
    const g = this.sheet(name);
    this.title(g, name);
    const { columns: own } = this.theme.revisions;
    const columns = own ?? this.theme.labels.revisionColumns.map((label, i) =>
      ({ label, field: ["version", "date", "author", "description"][i]!, width: null, align: i < 3 ? "center" as const : "left" as const }));
    const list = this.doc.revisions;
    for (const c of own ?? []) {
      if (c.field !== "no" && !list.some((r) => r[c.field])) this.warn(`改訂履歴の「${c.label.replaceAll("\n", "")}」の列は空になります。原稿の revisions に ${c.field} を書いてください`, `The "${c.label.replaceAll("\n", "")}" column of the revision history is empty. Add ${c.field} to revisions in the manuscript`);
    }
    const cell = (text: string): Run[] => [{ text }];
    const head = columns.map((c) => cell(c.label));
    const body = list.map((r, i) => columns.map((c) => cell(r[c.field] || (c.field === "no" ? String(i + 1) : ""))));
    this.rows(g, [head, ...body], this.left, this.width, columns.map((c) => c.align), {
      widths: columns.map((c) => c.width), widest: columns.findIndex((c) => c.field === "description"), where: { ja: "テーマの revisions.columns", en: "revisions.columns in the theme" }, atLeast,
    });
    return g;
  }

  /** 原稿に {{ toc }} がないときに、自動で付ける目次のページ */
  tocPage(): Grid {
    const { title, depth } = this.look("toc");
    const name = title ?? this.theme.labels.toc;
    const g = this.sheet(name);
    this.title(g, name);
    this.contents(g, depth ?? this.theme.sheets.tocDepth);
    return g;
  }

  /** 目次を置く。ページ番号は、全部のシートを描いてから入れる */
  contents(grid: Grid, depth: number): void {
    this.entries(grid, this.toc.filter((x) => x.listed && x.depth <= depth).map((e) => ({ e, label: e.label, indent: e.depth - 1, bold: e.depth === 1 })));
  }

  /** 題名、点線、ページ番号の行を並べる。太字の行の前は1行空ける */
  entries(grid: Grid, list: { e: { grid?: Grid; row: number; page: number }; label: string; indent: number; bold: boolean }[]): void {
    const { left, width } = this;
    const rows = list.map((x) => {
      const cols = width - 3 - x.indent, n = this.lines(x.label, cols);
      if (x.bold) grid.gap();
      grid.need(n);
      const row = grid.row;
      grid.row += n;
      return { ...x, col: left + x.indent, cols, row, rows: n };
    });
    this.#fills.push((pageOf) => {
      for (const { e, label, bold, row, rows: n, col, cols } of rows) {
        const font = { bold };
        const border: Border = { bottom: { line: "dotted", color: "808080" } };
        // 取り込めなかった画像は番号だけが付き、行き先がない
        grid.put({ row, col, rows: n, cols }, label, { font, border, wrap: true });
        grid.put({ row, col: col + cols, rows: n, cols: 3 }, e.grid ? String(pageOf(e)) : "", { font, border, h: "right", v: "bottom" });
        if (e.grid) grid.links.push({ row, col, rows: 1, cols: 1, location: this.location(e.grid, e.row) });
      }
    });
  }

  /** 図か表の一覧を置く。題名のない図と表は載せない。見た目は、目次のいちばん上の見出しと同じ幅で、太字にしない */
  captions(grid: Grid, kind: Numbered["kind"], line: number): void {
    const list = [...this.numbered.values()].filter((x) => x.kind === kind);
    if (!list.length) {
      const figure = kind === "figure";
      this.once(`${line} 行目: 題名の付いた${figure ? "図" : "表"}がないため、{{ ${kind}s }} には何も載りません。${figure ? "Mermaid の accTitle か、画像の説明で題名を付けてください" : "表のすぐ前の行に「表: 題名」と書いてください"}`,
        `Line ${line}: {{ ${kind}s }} is empty because no ${kind} has a title. ${figure ? "Give figures a title with accTitle in Mermaid, or with the description of the image" : 'Write "Table: title" right before the table'}`);
    }
    this.entries(grid, list.map((e) => ({ e, label: this.caption(e), indent: 0, bold: false })));
  }

  /** 中身のある部分だけを残す。セクションの間にコメントやリンクの定義だけがあっても、空のシートは作らない */
  visible(): Part[] {
    const { parts } = this.doc;
    if (!parts.some((p) => p.name)) return parts;
    return parts.filter((p) => {
      if (p.nodes.some((n) => n.type !== "definition" && n.type !== "html")) return true;
      for (const n of p.nodes) if (n.type === "html" && !isComment(n) && !n.data?.told) this.warn(`${n.position?.start.line} 行目: HTML は無視しました`, `Line ${n.position?.start.line}: HTML was ignored`);
      if (p.name) this.warn(`${p.line} 行目: <section class="${p.name}"> の中身がないため、ページを作りませんでした`, `Line ${p.line}: <section class="${p.name}"> is empty, so it has no page`);
      return false;
    });
  }

  build(): Uint8Array {
    const { doc, theme } = this;
    const s = theme.sheets;
    const parts = this.visible();
    const cover = s.cover ? this.cover() : undefined;
    if (cover) this.grids.push(cover);
    if (doc.revisions.length) {
      const written = parts.some((p) => p.name === "revisions");
      this.warn(`front matter の revisions は非推奨で、次のメジャーバージョンで使えなくなります。${written ? "原稿に <section class=\"revisions\"> があるので使いませんでした。消してください" : "<section class=\"revisions\"> の中に、表で書いてください"}`, `revisions in the front matter is deprecated and will stop working in the next major version. ${written ? "It was not used because the manuscript has <section class=\"revisions\">. Remove it" : "Write the revision history as a table in <section class=\"revisions\">"}`);
      if (s.revisions && !written) this.grids.push(this.dressed("revisions", () => this.revisions()));
    }
    // 目次を原稿に書いていなければ、目次に載る最初のページか、図と表の一覧の前に付ける
    const listing = (p: Part) => p.name === "figures" || p.name === "tables" || (p.name && p.nodes.some((n) => ["figures", "tables"].includes(insertOf(n) ?? "")));
    let toc = s.toc && this.toc.some((e) => e.listed) && !parts.some((p) => p.name === "toc" || (p.name && p.nodes.some((n) => insertOf(n) === "toc")));
    for (const p of parts) {
      if (toc && (!p.name || listing(p) || p.nodes.some((n) => this.headings.get(n)?.listed))) { this.grids.push(this.dressed("toc", () => this.tocPage())); toc = false; }
      const { name } = p;
      if (name) this.dressed(name, () => this.section({ ...p, name })); else this.body(p);
    }

    const all = this.grids;
    const first = new Map<Grid, number>();
    let page = 1;
    for (const g of all) { first.set(g, page); page += g.pages; }
    for (const fill of this.#fills) fill((e) => first.get(e.grid!)! + e.page);
    for (const { slug, grid, ...area } of this.anchors) {
      const e = this.toc.find((x) => x.slug === slug);
      if (e) grid.links.push({ ...area, location: this.location(e.grid!, e.row) });
      else this.warn(`リンク先の見出しがありません: #${slug}`, `There is no heading for the link: #${slug}`);
    }
    for (const { grid, to, ...area } of this.references) if (to.grid) grid.links.push({ ...area, location: this.location(to.grid, to.row) });

    const c = this.coverSheet;
    const data = writeXlsx(all.map((g) => {
      if (g === cover) return g.data(first.get(g)!, this.barOf(theme.cover.header, this.raw(c?.header), "header"), this.barOf(theme.cover.footer, this.raw(c?.footer), "footer"));
      const { frame, bars } = this.grounds.get(g)!;
      if (frame) this.sides(g, frame);
      return g.data(first.get(g)!, bars.header, bars.footer);
    }), { font: { name: theme.text.font, size: theme.text.size, color: theme.text.color }, title: [doc.title, doc.subtitle].filter(Boolean).join(" "), author: doc.author, picture: this.words.picture });
    // ヘッダーとフッターの差し込みまで終わってから、まとめて伝える
    if (this.#loose.size) this.warn(`front matter の直下に書いた ${[...this.#loose].join("、")} を差し込みに使うのは非推奨で、次のメジャーバージョンで使えなくなります。variables の中に移してください`, `Using ${[...this.#loose].join(", ")} from the top level of the front matter is deprecated and will stop working in the next major version. Move ${this.#loose.size > 1 ? "them" : "it"} into variables`);
    if (doc.misplaced.length) this.warn(`front matter の variables に書いた ${doc.misplaced.join("、")} は使いません。variables の外に書いてください`, `${doc.misplaced.join(", ")} in variables in the front matter ${doc.misplaced.length > 1 ? "are" : "is"} not used. Move ${doc.misplaced.length > 1 ? "them" : "it"} out of variables`);
    return data;
  }

  /** ページ枠のまわりの線。枠の行が上にないときは、上の線もここで引く */
  rails(t: TemplateSheet): Border {
    const row = markerOf(t)![0], at = (r: number, c: number) => t.cells.get(`${r},${c}`)?.style.border;
    return {
      left: at(row, 0)?.left, right: at(row, t.colPx.length - 1)?.right, bottom: at(t.rowPx.length - 1, 0)?.bottom,
      top: row === 0 && this.drawn.has(t) ? at(0, 0)?.top : undefined,
    };
  }

  /** ページ枠のまわりの線を、本文のすべてのページに引く */
  sides(g: Grid, t: TemplateSheet): void {
    const { titleRows, columns } = this.grounds.get(g)!.layout, border = this.rails(t);
    if (!Object.values(border).some(Boolean)) return;
    const starts = [titleRows, ...g.breaks];
    g.fillPage();
    starts.forEach((start, i) => {
      const end = starts[i + 1] ?? g.row;
      g.frame({ row: start, col: 0, rows: end - start, cols: columns }, { border });
    });
  }

  location(g: Grid, row: number): string { return `'${g.name.replaceAll("'", "''")}'!${ref(row, this.grounds.get(g)?.left ?? this.left)}`; }
}

/** セクションの先頭に書いた見出し。題のあるページでは、これが題になる */
const titleOf = (nodes: RootContent[]): Heading | undefined => {
  const n = nodes.find((n) => n.type !== "definition" && !isComment(n));
  return n?.type === "heading" ? n : undefined;
};

const amp = (v: string) => v.replaceAll("&", "&&");

/** {{body}} と書いたセルの位置 */
function markerOf(s: TemplateSheet): [number, number] | undefined {
  const at = [...s.cells].find(([, c]) => cellText(c.value).trim() === "{{body}}")?.[0];
  return at === undefined ? undefined : at.split(",").map(Number) as [number, number];
}

/** 1ページに入る行の数。倍率は Excel に決めさせる(横1ページに合わせる)。印刷のときの列の幅は、プリンターの解像度で
 *  数え直した文字の幅で決まり、画面より数 % 広くなるので、こちらで計算した倍率では最後の列が次のページに送られることがある。
 *  ここでは、列が広がらないとき(倍率がいちばん大きく、入る行がいちばん少ないとき)の倍率から行数を決める */
function pageRowsOf(layout: Layout): number {
  const [short, long] = PAPER[layout.paper]!;
  const [pw, ph] = layout.orientation === "landscape" ? [long, short] : [short, long];
  const m = layout.margins;
  const scale = Math.min(1, ((pw - m.left - m.right) * 96) / (layout.columns * layout.cellW));
  if (scale < 0.1) throw new SpecError("横のマスが多すぎて、1ページの幅に入りません", "There are too many cells across to fit the width of one page");
  const rows = Math.floor(((ph - m.top - m.bottom) * 96 / scale * SAFE_HEIGHT - total(layout.rowPx ?? [])) / layout.cellH);
  if (rows < 20) throw new SpecError(`1ページに本文が ${rows} 行しか入りません。余白か、ページ枠の、本文より上の行を減らしてください`, `Only ${rows} rows of the body fit on a page. Reduce the margins, or the rows above the body in the page frame`);
  return rows;
}

const cellText = (v: string | Run[] | undefined) => (typeof v === "string" ? v : plain(v ?? []));

/** 一部の文字だけの書式を保ったまま、差し込みを埋める。差し込みの途中で書式が変わっているときは、どちらの書式か決められないので undefined */
function fillRuns(value: string | Run[] | undefined, fill: (text: string) => string): Run[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const whole = plain(value).match(/\{\{.*?\}\}/gs)?.length ?? 0, parts = value.reduce((n, r) => n + (r.text.match(/\{\{.*?\}\}/gs)?.length ?? 0), 0);
  return whole === parts ? value.map((r) => ({ ...r, text: fill(r.text) })).filter((r) => r.text) : undefined;
}

/** 雛形のシートの先頭 rows 行を写し、差し込みを埋める */
function stamp(g: Grid, t: TemplateSheet, rows: number, fill: (text: string) => string): void {
  for (const [key, cell] of t.cells) {
    if (Number(key.split(",")[0]) >= rows) continue;
    const text = cellText(cell.value);
    g.cells.set(key, text.includes("{{") ? { ...cell, value: fillRuns(cell.value, fill) ?? fill(text) } : cell);
  }
  for (const m of t.merges) if (m.row + m.rows <= rows) g.merges.push(m);
  for (const p of t.pictures) if (p.row < rows) g.pictures.push(p);
}

/** 書式のない文字だけなら、ただの文字列にする */
function simplify(runs: Run[]): string | Run[] {
  return runs.every((r) => Object.keys(r).length === 1) ? plain(runs) : runs;
}

/** 入れ子も含めて、図になるもの(Mermaid と、画像だけの段落)を集める */
function* figures(nodes: RootContent[]): Generator<Code | Paragraph> {
  for (const n of nodes) {
    if (n.type === "code" && n.lang?.toLowerCase() === "mermaid") yield n;
    else if (n.type === "paragraph" && n.children.length === 1 && n.children[0]!.type === "image") yield n;
    else if ("children" in n) yield* figures(n.children as RootContent[]);
  }
}

/** 読めなかった理由。利用者に向けた説明があるときだけ添える */
const reason = (e: unknown) => e instanceof SpecError ? { ja: `\n${e.ja}`, en: `\n${e.en}` } : { ja: "", en: "" };

/** 取り込めない画像は、代わりに本文へ出す文字を、2つの言語で返す */
async function loadImage(node: Image, load: LoadFile): Promise<Picture | Record<Lang, string>> {
  const alt = node.alt ?? "", name = alt || node.url;
  const refuse = (ja: string, en: string) => ({ ja: `${WORDS.ja.image(name)} ${ja}`, en: `${WORDS.en.image(name)} ${en}` });
  if (/^[a-z][a-z0-9+.-]+:/i.test(node.url)) return refuse("外部の画像は取り込みません。ファイルに保存して相対パスで指定してください", "Images on the web are not included. Save it as a file and use a relative path");
  let data: Uint8Array;
  try { data = await load(decodeURIComponent(node.url)); }
  catch (e) { const why = reason(e), line = node.position?.start.line; throw new SpecError(`${line} 行目の画像を読めません: ${node.url}${why.ja}`, `Line ${line}: can't read the image: ${node.url}${why.en}`); }
  const size = imageSize(data);
  const ext = ({ png: "png", jpg: "jpeg", gif: "gif" } as const)[size.type as "png"];
  if (!ext) return refuse(`${size.type} 形式には対応していません。PNG か JPEG にしてください`, `${size.type} files are not supported. Use PNG or JPEG`);
  return { data, ext, width: size.width, height: size.height, alt: name, caption: node.title ?? alt };
}

/** 図の種類。flowchart や sequenceDiagram など */
const kindOf = (code: string) => code.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*%%.*$/gm, "").trim().split(/\s/)[0] ?? "";

export async function convert(markdown: string, options: ConvertOptions = {}): Promise<Uint8Array> {
  const written = languageOf(markdown);
  /** 注意とエラーの言語。テーマを読むと、そこに書かれた言語に変わることがある */
  let speaking = options.messages ?? written;
  const warn: Warn = (ja, en) => options.onWarning?.({ ja, en }[speaking], speaking);
  try { return await compose(); }
  catch (e) { throw e instanceof SpecError ? e.speak(speaking) : e; }

  async function compose(): Promise<Uint8Array> {
    const load: LoadFile = options.loadFile ?? (async (path) => { throw new SpecError(`ファイルを読む方法が渡されていません: ${path}`, `No way to read files was given: ${path}`); });
    const doc = parseSpec(markdown, (said) => checkVersion(said, options.versionMismatch === "warn" ? warn : undefined));
    const theme = await resolveTheme(options.theme ?? doc.theme, load, written);
    const language = theme.language ?? written;
    speaking = options.messages ?? language;
    let template: Template | undefined;
    if (theme.excelTemplate) {
      let data: Uint8Array;
      try { data = await load(theme.excelTemplate); }
      catch (e) { const why = reason(e); throw new SpecError(`Excel の雛形を読めません: ${theme.excelTemplate}${why.ja}`, `Can't read the Excel template: ${theme.excelTemplate}${why.en}`); }
      template = readTemplate(data, warn);
    }

    markBlocks(doc, Object.keys(theme.blocks), warn);
    const ctrf = options.ctrf ?? doc.ctrf;
    if (ctrf) fillCtrf(doc, await loadCtrf(ctrf, load), ctrf, theme, WORDS[language], warn);

    const found = [...figures(doc.body)];
    const codes = found.filter((n): n is Code => n.type === "code");
    const pictures = new Map<RootContent, Picture | string>();
    if (codes.length) {
      if (!options.renderDiagrams) throw new SpecError("Mermaid の図がありますが、描画する方法が渡されていません", "The manuscript has Mermaid diagrams, but no way to draw them was given");
      const diagrams = await options.renderDiagrams(codes.map((n) => ({ code: n.value, line: n.position!.start.line })), theme.mermaid);
      codes.forEach((n, i) => {
        const d = diagrams[i]!;
        pictures.set(n, { data: d.data, ext: "png", width: d.width, height: d.height, alt: d.alt || WORDS[language].diagram(kindOf(n.value)), caption: d.title });
      });
    }
    for (const n of found) if (n.type === "paragraph") {
      const p = await loadImage(n.children[0] as Image, load), line = n.position?.start.line;
      if ("ja" in p) warn(`${line} 行目: ${p.ja}`, `Line ${line}: ${p.en}`);
      pictures.set(n, "ja" in p ? p[language] : p);
    }
    return new Renderer(doc, theme, template, pictures, language, warn).build();
  }
}
