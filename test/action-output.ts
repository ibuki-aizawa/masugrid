// GitHub の実行環境で action が作った Excel を確かめる。test.yml から、作った Excel のパスを FILES に入れて呼ぶ。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";

const files = process.env.FILES!.split("\n");
assert.deepEqual(files, ["masugrid-out/docs/font.xlsx", "masugrid-out/docs/システムA/spec.xlsx", "masugrid-out/docs/システムB/spec.xlsx"]);
const [font, ...specs] = files.map((f) => Object.entries(unzipSync(readFileSync(f))).filter(([name]) => name.startsWith("xl/media/")).map(([, data]) => Buffer.from(data).toString("base64")));
for (const pictures of specs) assert.equal(new Set(pictures).size, 6); // 図5つと画像1つ
// 日本語のフォントがないと、どの文字も同じ四角になり、2つの図が同じ画像になる
assert.equal(font!.length, 2);
assert.notEqual(font![0], font![1]);
console.log("図の数と、図の中の日本語を確かめました");
