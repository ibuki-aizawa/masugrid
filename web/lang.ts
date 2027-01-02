// 画面の言葉。日本語のページ(/)と英語のページ(/en/)で同じプログラムを使い、<html lang> で決める。
export const english = globalThis.document?.documentElement.lang === "en";

/** 日本語と英語を並べて書き、開いているページのほうを使う */
export const t = (ja: string, en: string): string => (english ? en : ja);

/** 英語のページは1つ下のフォルダーにあるので、どちらからでも同じ場所を指すための、サイトのいちばん上 */
export const root = (): URL => new URL(english ? "../" : "./", document.baseURI);
