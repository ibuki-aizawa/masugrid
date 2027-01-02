// ブラウザーの中で Mermaid を PNG にする。SVG を画像として読み込み、canvas に描き直す。
import { SpecError, type Diagram, type DiagramSource, type Theme } from "../src/index.ts";
import { t } from "./lang.ts";

const PAGE_WIDTH = 1184; // ガントチャートなどは置き場所の幅に合わせて描かれるので、コマンド版と同じ幅にする
const SCALE = 2; // 印刷でぼけないように、2倍の細かさで描く
// iPhone の canvas の上限(約 1678 万画素)に収める。超えると、エラーも出ずに白紙になる
const MAX_AREA = 16_000_000;
const MAX_SIDE = 8192;

type Mermaid = typeof import("mermaid").default;

export async function renderDiagrams(
  sources: DiagramSource[], theme: Theme["mermaid"], onProgress: (done: number, total: number) => void = () => {},
): Promise<Diagram[]> {
  if (!sources.length) return [];
  onProgress(0, sources.length);
  const { default: mermaid } = await import("mermaid").catch((e: Error) => { throw notLoaded(e); });
  const out: Diagram[] = [];
  for (const [i, { code, line }] of sources.entries()) {
    try {
      // ラベルを HTML で描くと、コマンド版と同じ見た目になる。ただし、HTML を含む SVG から
      // PNG を取り出せないブラウザーがあるので、そのときは SVG の文字で描き直す
      out.push(await draw(mermaid, code, theme, true).catch((e: Error) => {
        if (e.name !== "SecurityError") throw e;
        return draw(mermaid, code, theme, false);
      }));
    } catch (e) {
      // 図の種類ごとの部品は、描くときに読み込む。文面は Chrome、Firefox、Safari の順
      if (/dynamically imported module|Importing a module script failed/i.test((e as Error).message)) throw notLoaded(e as Error);
      throw new SpecError(t(`${line} 行目の Mermaid を図にできません: ${(e as Error).message}`, `Line ${line}: Can't draw this Mermaid diagram: ${(e as Error).message}`));
    }
    onProgress(i + 1, sources.length);
    await new Promise((r) => setTimeout(r)); // 進み具合を画面に出す間を空ける
  }
  return out;
}

const notLoaded = (e: Error) => new SpecError(`${t("図を描く部品を読み込めません。ページが更新されたか、通信が切れています。原稿をほかの場所に写してから、ページを再読み込みしてください（再読み込みすると、原稿は消えます）。", "Can't load the code that draws diagrams. The page was updated, or you are offline. Copy your document somewhere else, then reload the page (reloading clears it).")}\n${e.message}`);

let count = 0;

async function draw(mermaid: Mermaid, code: string, theme: Theme["mermaid"], htmlLabels: boolean): Promise<Diagram> {
  mermaid.initialize({
    startOnLoad: false, suppressErrorRendering: true,
    // true と書くと、省いたときと ER 図の余白が変わる。コマンド版に合わせて、使うときは省く
    ...(htmlLabels ? {} : { htmlLabels: false }),
    theme: theme.theme as "neutral", themeVariables: theme.variables,
  });
  const box = document.createElement("div");
  box.style.cssText = `all: initial; display: block; position: absolute; left: -99999px; top: 0; width: ${PAGE_WIDTH}px`;
  document.body.append(box);
  try {
    const { svg: text } = await mermaid.render(`masugrid-${++count}`, code, box);
    box.innerHTML = text;
    const svg = box.querySelector("svg")!;
    const shown = svg.getBoundingClientRect();
    const { width, height } = svg.viewBox.baseVal?.width ? svg.viewBox.baseVal : shown;
    // 画像として読み込むには、大きさを px で書いておく必要がある
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.style.maxWidth = "";
    const title = svg.firstChild instanceof SVGTitleElement ? svg.firstChild.textContent : "";
    const desc = [...svg.children].findLast((n) => n instanceof SVGDescElement)?.textContent;
    const kind = code.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*%%.*$/gm, "").trim().split(/\s/)[0] ?? "";
    const data = await toPng(new XMLSerializer().serializeToString(svg), width, height);
    return { data, width, height, title, alt: desc || title || t(`Mermaid の図 (${kind})`, `Mermaid diagram (${kind})`) };
  } finally {
    box.remove();
  }
}

async function toPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  const image = new Image();
  await new Promise<void>((done, fail) => {
    image.onload = () => done();
    image.onerror = () => fail(new Error(t("描いた図を画像として読み込めません", "the diagram can't be loaded as an image")));
    // blob: の URL にすると、Chrome が canvas からの取り出しを拒む
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const scale = Math.min(SCALE, Math.sqrt(MAX_AREA / (width * height)), MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error(t("図が大きすぎて、このブラウザーでは画像にできません", "the diagram is too large for this browser to turn into an image"));
  return new Uint8Array(await blob.arrayBuffer());
}
