// 画面の明るさ。端末の設定に合わせ、右上のボタンで変えられる。
// 開いた瞬間に明るい画面が光らないように、main.ts と分けて、描き始める前に読み込む。
// module ではない script なので、ほかのファイルを読み込まずに1つにまとまるようにする。
export {};

const KEY = "masugrid-mode";
const device = matchMedia("(prefers-color-scheme: dark)");
const root = document.documentElement;

// 保存を禁じているブラウザーでは、開いている間だけ変わる
let chosen: string | null = null;
try { chosen = localStorage.getItem(KEY); } catch { /* 端末の設定に合わせる */ }

function apply(): void {
  const dark = chosen ? chosen === "dark" : device.matches;
  root.dataset.mode = dark ? "dark" : "light";
  const button = document.getElementById("mode");
  if (!button) return;
  button.hidden = false;
  button.title = (root.lang === "en" ? ["Switch to light mode", "Switch to dark mode"] : ["明るい画面にする", "暗い画面にする"])[dark ? 0 : 1]!;
  button.setAttribute("aria-label", button.title);
}

function toggle(): void {
  const next = root.dataset.mode === "dark" ? "light" : "dark";
  // 端末と同じ明るさに戻したら、また端末の設定に合わせる
  chosen = next === (device.matches ? "dark" : "light") ? null : next;
  try { chosen ? localStorage.setItem(KEY, chosen) : localStorage.removeItem(KEY); } catch { /* 上と同じ */ }
  apply();
}

apply();
device.addEventListener("change", apply);
document.addEventListener("DOMContentLoaded", () => {
  apply();
  document.getElementById("mode")!.addEventListener("click", toggle);
});
