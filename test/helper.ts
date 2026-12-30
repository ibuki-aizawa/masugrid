import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { convert, readTemplate, type ConvertOptions, type TemplateSheet } from "../src/index.ts";

/** 1x1 の PNG */
export const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

export async function run(markdown: string, options: ConvertOptions & { files?: Record<string, string | Uint8Array> } = {}) {
  const { files = {}, ...rest } = options;
  const warnings: string[] = [];
  const data = await convert(markdown, {
    loadFile: async (path) => {
      if (path.endsWith("customer.xlsx")) return new Uint8Array(await readFile(new URL("fixtures/customer.xlsx", import.meta.url)));
      const f = files[path];
      if (f === undefined) throw new Error(`ENOENT ${path}`);
      return typeof f === "string" ? new TextEncoder().encode(f) : f;
    },
    renderDiagrams: async (sources) => sources.map(() => ({ data: PNG, width: 300, height: 200, title: "流れ", alt: "流れの図" })),
    onWarning: (m) => warnings.push(m),
    ...rest,
  });
  const zip = unzipSync(data);
  const xml = (path: string) => strFromU8(zip[path]!);
  const { sheets } = readTemplate(data, () => {});
  const sheet = (name: string) => {
    const s = sheets.find((x) => x.name === name);
    if (!s) throw new Error(`シート ${name} がない: ${sheets.map((x) => x.name).join(", ")}`);
    return s;
  };
  return { warnings, zip, xml, sheets, sheet, names: sheets.map((s) => s.name) };
}

export const texts = (s: TemplateSheet) => [...s.cells]
  .map(([at, c]) => ({ at: at.split(",").map(Number) as [number, number], text: typeof c.value === "string" ? c.value : (c.value ?? []).map((r) => r.text).join(""), style: c.style }))
  .filter((c) => c.text).sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
export const find = (s: TemplateSheet, text: string) => {
  const hit = texts(s).find((c) => c.text === text);
  if (!hit) throw new Error(`「${text}」がない: ${texts(s).map((c) => c.text).join(" / ")}`);
  return hit;
};
