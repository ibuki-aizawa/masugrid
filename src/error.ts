/** メッセージと、文書に付ける言葉の言語 */
export type Lang = "ja" | "en";
/** 注意を伝える。どちらの言語で出すかは convert() が決めるので、いつも両方を渡す */
export type Warn = (ja: string, en: string) => void;

/** 使う人に向けた説明のあるエラー。message は、convert() が決めた言語になる */
export class SpecError extends Error {
  readonly ja: string;
  readonly en: string;
  /** message の言語。convert() の外で起きたエラーでは、まだ決まっていない */
  spoken?: Lang;
  constructor(ja: string, en = ja) { super(ja); this.ja = ja; this.en = en; }
  speak(lang: Lang): this {
    const before = this.message;
    this.spoken = lang;
    this.message = this[lang];
    this.stack = this.stack?.replace(before, () => this.message);
    return this;
  }
}
/** 原稿に書かれた Masugrid の版が、動いている版と合わない */
export class VersionError extends SpecError {
  readonly wanted: string;
  constructor(ja: string, en: string, wanted: string) { super(ja, en); this.wanted = wanted; }
}

/** 別のエラーの説明を、2つの言語のまま取り出す */
export const both = (e: unknown): { ja: string; en: string } => e instanceof SpecError ? e : { ja: (e as Error).message, en: (e as Error).message };
