// 変換画面。原稿とファイルはこのページのメモリーにだけ置き、どこにも送らない。
import "./zod.ts"; // いちばん先に読み込む
import { convert, SpecError, type LoadFile } from "../src/index.ts";
import { parseSpec } from "../src/parse.ts";
import { renderDiagrams } from "./diagrams.ts";
import { xlsxName } from "./filename.ts";
import { fromGallery, listThemes, PREFIX } from "./gallery.ts";
import { english, t } from "./lang.ts";
import { drawSheet, readSheets } from "./preview.ts";
import { keep, openStudio, pack, takeKept } from "./studio.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const source = $<HTMLTextAreaElement>("source"), themeSelect = $<HTMLSelectElement>("theme"), picker = $<HTMLInputElement>("picker");
const convertButton = $<HTMLButtonElement>("convert"), download = $<HTMLAnchorElement>("download");
const message = $("message"), notes = $("notes"), chips = $("files"), tabs = $("tabs"), stage = $("stage"), panel = $("source-panel"), studioLine = $("to-studio");

/** 原稿から使うファイル。鍵は、フォルダーを含まない名前 */
const files = new Map<string, Blob>();
/** 原稿に文書名がないときの、できた Excel の名前 */
let outputName = t("仕様書.xlsx", "spec.xlsx");
/** テーマの選択肢のうち、ギャラリーの分 */
const galleryGroup = document.createElement("optgroup");
galleryGroup.label = t("ギャラリー", "Theme Gallery");

const baseName = (path: string) => path.replace(/^.*[\\/]/, "");
/** テスト結果(CTRF)の JSON。テーマの一覧には出さない */
const reports = new Set<string>();
const isTheme = (name: string) => /\.(ya?ml|json)$/i.test(name) && !reports.has(name);

function showFiles(): void {
  chips.replaceChildren(...[...files.keys()].map((name) => {
    const li = document.createElement("li");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = t("外す", "Remove");
    remove.setAttribute("aria-label", t(`${name} を外す`, `Remove ${name}`));
    remove.onclick = () => { files.delete(name); showFiles(); };
    li.append(name, remove);
    return li;
  }));
  const chosen = themeSelect.value;
  for (const o of [...themeSelect.options]) if (isTheme(o.value)) o.remove();
  for (const name of files.keys()) if (isTheme(name)) themeSelect.add(new Option(name, name), galleryGroup.isConnected ? galleryGroup : null);
  themeSelect.value = chosen;
  if (themeSelect.selectedIndex < 0) themeSelect.value = "";
}

async function readText(file: Blob): Promise<string> {
  const data = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(data); }
  catch { return new TextDecoder("shift_jis").decode(data); } // 古い Windows のメモ帳で保存した原稿
}

async function isReport(file: Blob): Promise<boolean> {
  try { return Array.isArray(JSON.parse(await file.text())?.results?.tests); } catch { return false; }
}

async function addFiles(list: Iterable<File>): Promise<void> {
  say("");
  for (const file of list) {
    if (/\.json$/i.test(file.name) && await isReport(file)) reports.add(file.name); else reports.delete(file.name);
    if (/\.(md|markdown|txt)$/i.test(file.name)) {
      source.value = await readText(file);
      outputName = file.name.replace(/\.[^.]+$/, ".xlsx");
    } else if (/\.(png|jpe?g|gif|xlsx)$/i.test(file.name) || isTheme(file.name) || reports.has(file.name)) {
      files.set(file.name, file);
      showFiles();
      if (isTheme(file.name)) themeSelect.value = file.name;
    } else say(t(`${file.name} は使えません。Markdown の原稿、PNG・JPEG・GIF の画像、テーマの YAML、雛形の xlsx を選んでください。`, `${file.name} can't be used. Choose a Markdown document, PNG, JPEG or GIF images, a theme YAML, or an xlsx template.`), true);
  }
}

const loadFile: LoadFile = async (path) => {
  const file = files.get(baseName(path));
  if (!file) throw Object.assign(new SpecError(t(`${baseName(path)} がありません`, `${baseName(path)} is missing`)), { code: "ENOENT" });
  return new Uint8Array(await file.arrayBuffer());
};

function say(text: string, isError = false): void {
  message.textContent = text;
  message.classList.toggle("is-error", isError);
}

/** 押印欄。終わった工程に「済」(英語では OK)を押す */
function stamp(step: "read" | "draw" | "build", state: "" | "now" | "done", text = ""): void {
  const el = $(`step-${step}`);
  el.dataset.state = state;
  el.querySelector(".stamp")!.textContent = state === "done" ? t("済", "OK") : text;
}

function showSheets(xlsx: Uint8Array): void {
  const sheets = readSheets(xlsx);
  const show = (i: number) => {
    [...tabs.children].forEach((t, k) => {
      t.setAttribute("aria-selected", String(k === i));
      (t as HTMLElement).tabIndex = k === i ? 0 : -1;
    });
    const sheet = drawSheet(sheets[i]!);
    stage.setAttribute("aria-labelledby", `tab-${i}`);
    stage.replaceChildren(sheet);
    stage.scrollTo(0, 0);
    fit();
  };
  tabs.replaceChildren(...sheets.map((s, i) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.id = `tab-${i}`;
    tab.role = "tab";
    tab.setAttribute("aria-controls", "stage");
    tab.textContent = s.name;
    tab.onclick = () => show(i);
    tab.onkeydown = (e) => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: sheets.length - 1 }[e.key];
      if (next === undefined || !sheets[next]) return;
      e.preventDefault();
      show(next);
      (tabs.children[next] as HTMLElement).focus();
    };
    return tab;
  }));
  tabs.hidden = false;
  stage.classList.remove("is-empty");
  show(0);
}

/** シートを、枠の幅に収まる大きさまで縮める */
function fit(): void {
  const sheet = stage.querySelector<HTMLElement>(".sheet");
  if (!sheet) return;
  const k = Math.min(1, stage.clientWidth / parseFloat(sheet.style.width));
  sheet.style.transform = `scale(${k})`;
  // 縮めても場所は元の大きさのまま残るので、その分を詰める
  sheet.style.marginBottom = `${parseFloat(sheet.style.height) * (k - 1)}px`;
}
new ResizeObserver(fit).observe(stage);

async function run(): Promise<void> {
  if (!source.value.trim()) { say(t("原稿が空です。Markdown を貼り付けるか、ファイルを開いてください。", "The document is empty. Paste some Markdown or open a file."), true); source.focus(); return; }
  convertButton.disabled = true;
  download.hidden = true;
  notes.replaceChildren();
  say(t("変換しています…", "Converting…"));
  stamp("read", "now"); stamp("draw", ""); stamp("build", "");
  const warnings: string[] = [];
  try {
    await new Promise((r) => setTimeout(r)); // 押したことが画面に出てから始める
    const text = source.value, theme = themeSelect.value;
    await fromGallery(theme, theme); // 読めなければ、変換を始める前に伝える
    const xlsx = await convert(text, {
      theme: theme || undefined,
      loadFile: async (path) => fromGallery(theme, path) ?? loadFile(path),
      renderDiagrams: (sources, theme) => {
        stamp("read", "done");
        return renderDiagrams(sources, theme, (done, total) => stamp("draw", done === total ? "done" : "now", `${done}/${total}`));
      },
      onWarning: (m) => warnings.push(m),
      versionMismatch: "warn", // ここでは版を選べない
    });
    const name = xlsxName(parseSpec(text).title) ?? outputName;
    for (const step of ["read", "draw", "build"] as const) stamp(step, "done");
    if (download.href) URL.revokeObjectURL(download.href);
    download.href = URL.createObjectURL(new Blob([xlsx as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    download.download = name;
    download.textContent = t(`${name} をダウンロード`, `Download ${name}`);
    download.hidden = false;
    showSheets(xlsx);
    studioLine.hidden = false;
    say(warnings.length ? t(`変換しました。注意が ${warnings.length} 件あります。`, `Converted with ${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"}.`) : t("変換しました。", "Converted."));
  } catch (e) {
    tabs.hidden = true; // 前に変換した Excel を、今の原稿の結果と見間違えないように消す
    stage.replaceChildren();
    studioLine.hidden = true;
    for (const step of ["read", "draw", "build"] as const) if ($(`step-${step}`).dataset.state !== "done") stamp(step, "");
    if (!(e instanceof SpecError)) console.error(e);
    const text = (e as Error).message;
    say(/画像を読めません|雛形を読めません|テーマ .* を読めません|がありません$| is missing$/.test(text) ? `${text}\n${t("「ファイルを開く」から、このファイルも選んでください。", "Use “Open files” to add this file too.")}` : text, true);
  } finally {
    // 失敗の原因が版の違いのこともあるので、失敗したときも出す
    notes.replaceChildren(...warnings.map((w) => Object.assign(document.createElement("li"), { textContent: w })));
    convertButton.disabled = false;
  }
}

/** サンプルを読み込む。原稿と一緒に使うファイルも、自分で開いたときと同じように並べる */
async function loadSample(theme: "" | "customer.yaml"): Promise<void> {
  // 英語の見本では、「表紙」「目次」などの見出しを英語にするテーマも一緒に使う
  const used = theme || (english ? "english.yaml" : "");
  const get = async (name: string) => {
    const r = await fetch(`sample/${name}`);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.blob();
  };
  try {
    const names = ["screen.png", ...(english ? ["english.yaml"] : []), ...(theme ? ["customer.yaml", "customer.xlsx"] : [])];
    const [text, ...blobs] = await Promise.all([get("spec.md").then((b) => b.text()), ...names.map(get)]);
    source.value = text!;
    source.scrollTop = 0;
    files.clear();
    names.forEach((name, i) => files.set(name, blobs[i] as Blob));
    showFiles();
    themeSelect.value = used;
    outputName = t("サンプル.xlsx", "sample.xlsx");
    say("");
  } catch (e) {
    say(`${t("サンプルを読み込めません。通信を確かめてください。", "Can't load the sample. Check your connection.")}\n${(e as Error).message}`, true);
  }
}

/** 今の原稿とテーマを持って、Studio へ移る。戻るボタンで帰ってきたときのために、ここの様子も残す */
async function toStudio(): Promise<void> {
  const text = source.value, theme = themeSelect.value;
  const handoff = await pack(text, theme, themeSelect.selectedOptions[0]?.text ?? "", async (path) => fromGallery(theme, path) ?? loadFile(path));
  await keep({ text, theme, output: outputName, files: [...files] });
  if (openStudio(handoff, $<HTMLAnchorElement>("studio").href)) return;
  takeKept();
  say(t("原稿が大きいか、ブラウザーの設定のため、Studio に引き継げません。Studio を開いて「原稿を編集」に貼り付けてください。", "Can't hand the document over to Studio, because it is too large or because of your browser settings. Open Studio and paste it into the document there."), true);
  message.scrollIntoView({ block: "center" }); // リンクは、この文より下にある
}

convertButton.onclick = run;
$("studio").onclick = (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // 別のタブには渡せない。開いた Studio が、引き継げないことを伝える
  e.preventDefault();
  void toStudio();
};
$("open").onclick = () => picker.click();
picker.onchange = async () => { await addFiles(picker.files ?? []); picker.value = ""; };
$("sample-standard").onclick = () => loadSample("");
$("sample-customer").onclick = () => loadSample("customer.yaml");
panel.ondragover = (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); panel.classList.add("is-over"); } };
panel.ondragleave = (e) => { if (!panel.contains(e.relatedTarget as Node | null)) panel.classList.remove("is-over"); };
panel.ondrop = (e) => {
  panel.classList.remove("is-over");
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  void addFiles(e.dataTransfer.files);
};

/** ギャラリーのテーマを選択肢に足す。読めないときは足さず、ほかの機能はそのまま使える */
async function addGallery(): Promise<void> {
  const wanted = new URLSearchParams(location.search).get("theme");
  try {
    galleryGroup.append(...(await listThemes()).map(({ id, name }) => new Option(name, PREFIX + id)));
    themeSelect.append(galleryGroup);
  } catch (e) { console.warn("テーマのギャラリーを読み込めません", e); }
  if (kept?.theme.startsWith(PREFIX)) themeSelect.value = kept.theme;
  if (themeSelect.selectedIndex < 0) themeSelect.value = "";
  if (!wanted || kept) return;
  await sample; // サンプルを読み込むと、テーマの選択が元に戻る
  // ギャラリーの「このテーマで試す」から来たときは、そのテーマで変換した所まで見せる
  const value = PREFIX + wanted;
  if (![...themeSelect.options].some((o) => o.value === value)) { say(t("選んだテーマをギャラリーから読み込めません。通信を確かめて開き直すか、ほかのテーマを選んでください。", "Can't load the theme from the gallery. Check your connection and reload the page, or choose another theme."), true); return; }
  themeSelect.value = value;
  await run();
  $("result").scrollIntoView();
}

convertButton.disabled = false;
// Studio から戻ったときは、移る前の様子に戻す。ブラウザーがページごと残していれば、何もしなくてよい
addEventListener("pageshow", (e) => { if (e.persisted) takeKept(); });
const kept = takeKept();
if (kept) {
  source.value = kept.text;
  outputName = kept.output;
  for (const [name, file] of kept.files) files.set(name, file);
  showFiles();
  if (!kept.theme.startsWith(PREFIX)) themeSelect.value = kept.theme;
  if (themeSelect.selectedIndex < 0) themeSelect.value = "";
}
// 戻るボタンで開き直したときは、ブラウザーが残した原稿を消さない
const sample = kept || source.value ? undefined : loadSample("");
void addGallery();
