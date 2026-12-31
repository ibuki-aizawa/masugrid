// 前に公開した版の部品(chunks)を、今の web/dist に足す。
// 公開すると前の版のファイルは消える。開いたままのページや、ブラウザーに残った古い main.js は、
// 前の版の部品を後から読みに来るので、しばらく一緒に置いておく。
// 部品の名前は中身から決まるので、同じコミットから組み立て直すと同じファイルができる。
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DAYS = 14, MAX = 10; // この日数の分を、新しいほうからこの数まで
const root = fileURLToPath(new URL("..", import.meta.url));
const chunks = join(root, "web/dist/chunks");
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1e8 }).trim();
const git = (...args) => run(root, "git", ...args);
const libraries = (lock) => JSON.stringify({ ...JSON.parse(lock).packages, "": undefined });
const current = libraries(await readFile(join(root, "package-lock.json"), "utf8"));

const has = async () => new Set(await readdir(chunks));
const commits = git("log", `--since=${DAYS} days ago`, "--format=%H", "HEAD", "--", "web", "src", "package-lock.json").split("\n").filter(Boolean);
let kept = 0;
for (const commit of commits.slice(1)) { // 先頭は今の版
  if (kept >= MAX) break;
  if (!git("ls-tree", commit, "web/build.mjs")) continue;
  const dir = await mkdtemp(join(tmpdir(), "masugrid-web-"));
  try {
    git("worktree", "add", "--detach", "--force", dir, commit);
    if (libraries(await readFile(join(dir, "package-lock.json"), "utf8")) === current) run(root, "cp", "-al", join(root, "node_modules"), dir);
    else run(dir, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund");
    run(dir, process.execPath, "web/build.mjs");
    const before = await has();
    await cp(join(dir, "web/dist/chunks"), chunks, { recursive: true, force: false });
    const added = [...await has()].filter((name) => !before.has(name));
    console.log(`${commit.slice(0, 7)}: 部品を ${added.length} 個足しました`);
    kept++;
  } catch (e) {
    // 前の版を組み立てられなくても、今の版の公開は止めない
    console.log(`::warning::${commit.slice(0, 7)} の部品を残せませんでした: ${String(e.message).split("\n")[0]}`);
  } finally {
    git("worktree", "remove", "--force", dir);
    await rm(dir, { recursive: true, force: true });
  }
}
