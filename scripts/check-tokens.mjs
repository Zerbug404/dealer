// Fails when interface code uses raw colours or arbitrary Tailwind values instead of design tokens.
// Rules: docs/rules/ui.md (2) and docs/design/tokens.md.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["app", "src"];
// Mail apps need fixed colours; a test keeps this file equal to the tokens.
const rawColoursAllowed = join("src", "ui", "email", "tokens.ts");
const extensions = /\.(tsx?|jsx?)$/;
const rules = [
  { pattern: /#[0-9a-fA-F]{3,8}\b/g, message: "raw hex colour" },
  { pattern: /\brgba?\(/g, message: "raw rgb colour" },
  { pattern: /[\w:]-\[[^\]\s]+\]/g, message: "arbitrary Tailwind value" },
  { pattern: /[\w:]-\(--[\w-]+\)/g, message: "arbitrary CSS variable value" },
  { pattern: /(^|[\s"'`])\[[a-z-]+:[^\]]+\]/g, message: "arbitrary Tailwind property" },
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return extensions.test(name) ? [path] : [];
  });
}

const problems = [];
for (const file of roots.flatMap(files)) {
  if (file === rawColoursAllowed) continue;
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, index) => {
      for (const { pattern, message } of rules) {
        for (const match of line.matchAll(pattern)) {
          problems.push(`${file}:${index + 1}  ${message}: ${match[0]}`);
        }
      }
    });
}

if (problems.length > 0) {
  console.error(`Design token check failed:\n${problems.join("\n")}`);
  process.exit(1);
}
console.log("Design token check passed.");
