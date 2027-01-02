// 原稿の front matter の masugrid: に書かれた版と、動いている Masugrid の版を比べる。
import { SpecError, VersionError, type Warn } from "./error.ts";

/** 動いている Masugrid の版。ブラウザーでは package.json を読めないので、ここにも書く。npm version で一緒に変わる */
export const VERSION = "0.4.0";

/** 書いた桁までが同じなら合う。"0.4" は 0.4.0 にも 0.4.7 にも合い、"0.4.1" は 0.4.1 だけに合う */
export const fits = (wanted: string, version = VERSION): boolean => `${version.split("-")[0]}.`.startsWith(`${wanted}.`);

/** 版が合うか確かめる。warn を渡すと、合わなくても止めずに注意にする */
export function checkVersion(said: unknown, warn?: Warn): void {
  if (said === undefined || said === "") return;
  const wanted = typeof said === "string" ? said.trim() : "";
  if (!/^\d+(\.\d+){0,2}$/.test(wanted)) {
    const why = `front matter の masugrid を読めません${wanted && `: ${wanted}`}。"0.4" や "0.4.1" のように、数字と点だけで書いてください`;
    const reason = `Can't read masugrid in the front matter${wanted && `: ${wanted}`}. Use only numbers and dots, like "0.4" or "0.4.1"`;
    if (!warn) throw new SpecError(why, reason);
    return warn(why, reason);
  }
  if (fits(wanted)) return;
  const head = `この原稿は Masugrid ${wanted} 向けです(いま動いているのは ${VERSION})。`, use = `npx masugrid@${wanted} を使うと、${wanted} で変換できます`;
  const lead = `This manuscript is for Masugrid ${wanted} (you are running ${VERSION}).`, run = `To convert it with ${wanted}, use npx masugrid@${wanted}`;
  if (!warn) throw new VersionError(`${head}\n${use}。${VERSION} で変換するには、front matter の masugrid を "${VERSION.split(".").slice(0, 2).join(".")}" に変えてください`, `${lead}\n${run}. To convert it with ${VERSION}, change masugrid in the front matter to "${VERSION.split(".").slice(0, 2).join(".")}"`, wanted);
  warn(`${head}見た目が変わっていないか確かめてください。${use}`, `${lead} Check that it still looks right. ${run}`);
}
