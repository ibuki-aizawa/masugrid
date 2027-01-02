// 文書に付ける言葉。labels と ctrf は、テーマに書かれていればそちらを使う。
import type { Lang } from "./error.ts";
import type { Theme } from "./theme.ts";

interface Words {
  labels: Theme["labels"];
  ctrf: Theme["ctrf"];
  alerts: Record<keyof Theme["alerts"], string>;
  untitled: string;
  /** 日付つきの押印欄。narrow は幅が狭いとき */
  stampDate: { wide: string; narrow: string };
  url: (url: string) => string;
  quoted: (title: string) => string;
  image: (name: string) => string;
  diagram: (kind: string) => string;
  /** Excel の中での画像の名前 */
  picture: string;
  /** ヘッダーの文字の書体。Excel の言語ごとに名前が違う */
  regular: string;
  /** テスト結果を入れる表の、列の見出し。大文字と小文字、空白の違いは無視する。注意では、先頭のものを使う */
  columns: { id: string[]; result: string[]; date: string[] };
  summary: { target: string; items: string; progress: string; rate: string; total: string };
}

const ja: Words = {
  labels: {
    cover: "表紙", revisions: "改訂履歴", toc: "目次", figures: "図の一覧", tables: "表の一覧", body: "本文", figure: "図 {n}  {text}", table: "表 {n}  {text}",
    revisionColumns: ["版", "日付", "担当", "改訂内容"], version: "第 {{version}} 版", documentId: "文書番号: {{document_id}}",
    coverInfo: ["文書番号", "版", "日付", "作成"],
  },
  ctrf: { passed: "合格", failed: "不合格", other: "未実施" },
  alerts: { note: "補足", tip: "ヒント", important: "重要", warning: "警告", caution: "注意" },
  untitled: "無題",
  stampDate: { wide: "　　年　　月　　日", narrow: "年　月　日" },
  url: (url) => `（${url}）`,
  quoted: (title) => `「${title}」`,
  image: (name) => `[画像: ${name}]`,
  diagram: (kind) => `Mermaid の図 (${kind})`,
  picture: "図",
  regular: "標準",
  columns: { id: ["項番"], result: ["結果"], date: ["実施日"] },
  summary: { target: "対象", items: "項目数", progress: "消化率", rate: "合格率", total: "合計" },
};

const en: Words = {
  labels: {
    cover: "Cover", revisions: "Revision history", toc: "Contents", figures: "List of Figures", tables: "List of Tables", body: "Body", figure: "Figure {n}  {text}", table: "Table {n}  {text}",
    revisionColumns: ["Version", "Date", "Author", "Changes"], version: "Version {{version}}", documentId: "Document No. {{document_id}}",
    coverInfo: ["Document No.", "Version", "Date", "Author"],
  },
  ctrf: { passed: "Passed", failed: "Failed", other: "Not run" },
  alerts: { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" },
  untitled: "Untitled",
  stampDate: { wide: "Date:            ", narrow: "/    /" },
  url: (url) => ` (${url})`,
  quoted: (title) => `“${title}”`,
  image: (name) => `[Image: ${name}]`,
  diagram: (kind) => `Mermaid diagram (${kind})`,
  picture: "Picture",
  regular: "Regular",
  // 日本語の列名の表も、英語の原稿では使える。列名が日本語なら原稿は日本語とみなすので、効くのはテーマで英語に決めたとき
  columns: { id: ["ID", "Test ID", "No.", ...ja.columns.id], result: ["Result", ...ja.columns.result], date: ["Date", "Date run", ...ja.columns.date] },
  summary: { target: "Section", items: "Items", progress: "Progress", rate: "Pass rate", total: "Total" },
};

export const WORDS: Record<Lang, Words> = { ja, en };
/** ひらがな、カタカナ、漢字が1つもない原稿は、英語とみなす */
export const languageOf = (source: string): Lang => (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(source) ? "ja" : "en");
