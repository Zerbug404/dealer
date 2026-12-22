import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coloursFromCss, pdfColours } from "./tokens";

describe("pdf colours", () => {
  it("reads every colour the PDF uses from the design tokens", () => {
    const colours = pdfColours();
    const css = readFileSync("app/globals.css", "utf8");
    for (const [name, value] of Object.entries(colours)) {
      expect(css).toContain(`--color-${name}: ${value};`);
    }
  });

  it("refuses CSS without a token it needs", () => {
    expect(() => coloursFromCss("@theme { --color-text: black; }")).toThrow(/text-secondary/);
  });
});
