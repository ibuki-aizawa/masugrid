// 原稿の front matter の masugrid: に書かれた版と、動いている Masugrid の版を比べる。
import { SpecError, VersionError } from "./error.ts";

/** 動いている Masugrid の版。ブラウザーでは package.json を読めないので、ここにも書く。npm version で一緒に変わる */
export const VERSION = "0.3.0";

/** 書いた桁までが同じなら合う。"0.4" は 0.4.0 にも 0.4.7 にも合い、"0.4.1" は 0.4.1 だけに合う */
export const fits = (wanted: string, version = VERSION): boolean => `${version.split("-")[0]}.`.startsWith(`${wanted}.`);

/** 版が合うか確かめる。warn を渡すと、合わなくても止めずに注意にする */
export function checkVersion(said: unknown, warn?: (message: string) => void): void {
  if (said === undefined || said === "") return;
  const wanted = typeof said === "string" ? said.trim() : "";
  if (!/^\d+(\.\d+){0,2}$/.test(wanted)) {
    const why = `front matter の masugrid を読めません${wanted && `: ${wanted}`}。"0.4" や "0.4.1" のように、数字と点だけで書いてください`;
    if (!warn) throw new SpecError(why);
    return warn(why);
  }
  if (fits(wanted)) return;
  const head = `この原稿は Masugrid ${wanted} 向けです(いま動いているのは ${VERSION})。`, use = `npx masugrid@${wanted} を使うと、${wanted} で変換できます`;
  if (!warn) throw new VersionError(`${head}\n${use}。${VERSION} で変換するには、front matter の masugrid を "${VERSION.split(".").slice(0, 2).join(".")}" に変えてください`, wanted);
  warn(`${head}見た目が変わっていないか確かめてください。${use}`);
}
