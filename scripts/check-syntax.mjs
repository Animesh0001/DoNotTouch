// Parses every JavaScript file in the project (a cheap "build" check with no bundler).
import { readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dirs = ["js", "shared", "server", "scripts", "tests"];
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(m?js)$/.test(name)) files.push(full);
  }
};
dirs.forEach((d) => walk(path.join(root, d)));
let failed = 0;
for (const file of files) {
  const res = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (res.status !== 0) {
    failed += 1;
    console.error(`✖ ${path.relative(root, file)}\n${res.stderr}`);
  }
}
console.log(`${files.length - failed}/${files.length} files parse cleanly.`);
process.exit(failed ? 1 : 0);
