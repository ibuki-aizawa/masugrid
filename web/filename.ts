/** Excel は、フォルダーまで含めて218文字を超えるファイルを開けない。OS の上限（255バイト）にも収める */
const MAX_BYTES = 180;

/** 文書名から、保存するファイルの名前を作る。使える文字が残らないときは undefined */
export function xlsxName(title: string): string | undefined {
  const clean = title.normalize("NFC")
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "") // 文字の並ぶ向きを変え、名前を別のものに見せる制御文字
    .replace(/[\s\p{Cc}\p{Cs}]+/gu, " ").trim()
    .replace(/[\\/:*?"<>|]/g, "_").replace(/^\./, "_");
  let name = "", bytes = 0;
  for (const c of clean) {
    bytes += new TextEncoder().encode(c).length;
    if (bytes > MAX_BYTES) break;
    name += c;
  }
  name = name.replace(/[ .]+$/, "");
  return name ? `${name}.xlsx` : undefined;
}
