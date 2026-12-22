// Colours for the bill PDF, read from the design tokens in app/globals.css so the PDF
// never keeps colours of its own (docs/rules/ui.md, rule 2). Server only.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const pdfColourNames = [
  "text",
  "text-secondary",
  "border",
  "brand-50",
  "brand-900",
  "surface",
] as const;
export type PdfColour = (typeof pdfColourNames)[number];

/** `--color-{name}: value;` declarations from the first @theme block of the CSS. */
export function coloursFromCss(css: string): Record<PdfColour, string> {
  const theme = css.slice(css.indexOf("@theme"));
  const colours = {} as Record<PdfColour, string>;
  for (const name of pdfColourNames) {
    const match = theme.match(new RegExp(`--color-${name}:\\s*([^;]+);`));
    if (!match) throw new Error(`Missing design token --color-${name}`);
    colours[name] = match[1]!.trim();
  }
  return colours;
}

let cached: Record<PdfColour, string> | undefined;

export function pdfColours(): Record<PdfColour, string> {
  cached ??= coloursFromCss(readFileSync(join(process.cwd(), "app/globals.css"), "utf8"));
  return cached;
}
