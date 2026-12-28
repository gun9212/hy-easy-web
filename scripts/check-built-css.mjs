// Fails when the built CSS still holds light-dark(). Safari before 17.5 drops every colour written with it, and windows
// lose their background. The dev server always rewrites it, so only a build shows whether next.config.ts has it done.
// Anything that cannot be read fails too: readdirSync and readFileSync throw.
// Usage: node scripts/check-built-css.mjs [directory, by default .next/static]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? ".next/static";
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".css"));
const sheets = files.map(name => ({ name, css: readFileSync(join(root, name), "utf8") }));
if (!sheets.some(({ css }) => css.trim())) {
  console.error(`No built CSS in ${root}.`);
  process.exit(1);
}
const left = sheets.filter(({ css }) => /light-dark\(/i.test(css));
if (left.length) {
  console.error(
    `light-dark() is left in ${left.map(({ name }) => name).join(", ")}; see useLightningcss in next.config.ts.`,
  );
  process.exit(1);
}
console.log(`${sheets.length} stylesheets without light-dark().`);
