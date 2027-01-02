// 2つの xlsx の中身が同じか比べる(作成日時の入る docProps/core.xml は除く)。node exe/compare.ts a.xlsx b.xlsx
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
const [a, b] = process.argv.slice(2).map((f) => unzipSync(readFileSync(f)));
const names = new Set([...Object.keys(a!), ...Object.keys(b!)]);
names.delete("docProps/core.xml");
const size = (d?: Uint8Array) => d && Buffer.from(d).toString("latin1", 1, 4) === "PNG" ? `${Buffer.from(d).readUInt32BE(16)}x${Buffer.from(d).readUInt32BE(20)}` : d?.length;
const differ = [...names].filter((n) => !a![n] || !b![n] || !Buffer.from(a![n]).equals(b![n]));
for (const n of differ) console.log(`違う: ${n} ${size(a![n])} / ${size(b![n])}`);
console.log(`${names.size} 個のうち、違うもの ${differ.length} 個`);
process.exitCode = differ.length ? 1 : 0;
