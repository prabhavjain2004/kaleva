// Usage: node scripts/dev/tick.mjs <mark> <id> [<id>...] [-- "note appended to the line"]
// Marks subtasks in docs/progress.md. mark is one of: x ~ ! - " " (space for not started).
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const mark = args.shift();
const split = args.indexOf("--");
const ids = split === -1 ? args : args.slice(0, split);
const note = split === -1 ? "" : args.slice(split + 1).join(" ");

const file = "docs/progress.md";
let text = readFileSync(file, "utf8");
for (const id of ids) {
  const re = new RegExp(`^(- )\\[[ x~!-]\\]( ${id.replace(/\./g, "\\.")}[ ].*)$`, "m");
  if (!re.test(text)) {
    console.error(`not found: ${id}`);
    process.exitCode = 1;
    continue;
  }
  text = text.replace(re, (_m, a, b) => `${a}[${mark}]${b}${note ? ` ${note}` : ""}`);
}
writeFileSync(file, text);
