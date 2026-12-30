import assert from "node:assert/strict";
import { test } from "node:test";
import { hardWrap, isFixedPitch, textWidth, wrap } from "../src/text.ts";

test("半角は全角の半分に数える", () => assert.equal(textWidth("ABあ｡"), 2.5));
test("折り返しても文字は失われず、幅を超えない", () => {
  const text = "本書は、API（v1.10）の設計を「正」とする。see https://example.com/a/very/long/path と書く。";
  for (let w = 3; w < 30; w++) {
    const lines = wrap(text, w);
    assert.equal(lines.join(""), text);
    for (const l of lines) assert.ok(textWidth(l.trimEnd()) <= w, `${w}: ${l}`);
  }
});
test("句読点を行頭に、始め括弧を行末に置かない", () => {
  assert.deepEqual(wrap("あいうえ。か", 4), ["あいう", "え。か"]);
  assert.deepEqual(wrap("あいう「えお」", 4), ["あいう", "「えお」"]);
});
test("英単語は途中で切らない", () => assert.deepEqual(wrap("aaaa bbbb", 3), ["aaaa ", "bbbb"]));
test("改行はそのまま行になる", () => assert.deepEqual(wrap("a\n\nb", 5), ["a", "", "b"]));
test("コードは文字単位で切り、空行も残す", () => { assert.deepEqual(hardWrap("abcdef", 2), ["abcd", "ef"]); assert.deepEqual(hardWrap("", 2), [""]); });
test("等幅フォントを見分ける", () => {
  for (const f of ["ＭＳ ゴシック", "MS Gothic", "ＭＳ 明朝"]) assert.ok(isFixedPitch(f), f);
  for (const f of ["ＭＳ Ｐゴシック", "MS PGothic", "游ゴシック", "Yu Gothic", "メイリオ", "ＭＳ Ｐ明朝"]) assert.ok(!isFixedPitch(f), f);
});
