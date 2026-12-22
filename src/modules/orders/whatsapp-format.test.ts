import { describe, expect, it } from "vitest";
import { parseWhatsappText, type WhatsappPart } from "./whatsapp-format";

const bold = (...parts: WhatsappPart[]) => ({ style: "bold" as const, parts });

/** Everything the parts show, with the formatting marks gone. */
const shown = (parts: WhatsappPart[]): string =>
  parts.map((part) => (typeof part === "string" ? part : shown(part.parts))).join("");

describe("WhatsApp formatting in the preview", () => {
  it("keeps line breaks and blank lines as typed", () => {
    expect(parseWhatsappText("Hello,\nplease order.\n\n\nThank you.")).toEqual([
      "Hello,\nplease order.\n\n\nThank you.",
    ]);
  });

  it("shows bold, italic, strikethrough and code", () => {
    expect(parseWhatsappText("*ORDER SUMMARY*\n\nRef: 1")).toEqual([
      bold("ORDER SUMMARY"),
      "\n\nRef: 1",
    ]);
    expect(parseWhatsappText("_a b_, ~c~, `d *e*`")).toEqual([
      { style: "italic", parts: ["a b"] },
      ", ",
      { style: "strike", parts: ["c"] },
      ", ",
      { style: "code", parts: ["d *e*"] },
    ]);
    expect(parseWhatsappText("```x\n*y*```")).toEqual([{ style: "code", parts: ["x\n*y*"] }]);
    expect(parseWhatsappText("*Total _now_*")).toEqual([
      bold("Total ", { style: "italic", parts: ["now"] }),
    ]);
    expect(parseWhatsappText("*View Order Details:*")).toEqual([bold("View Order Details:")]);
    expect(parseWhatsappText("*ඇණවුම*")).toEqual([bold("ඇණවුම")]);
  });

  it("leaves marks WhatsApp would not format", () => {
    for (const text of [
      "3 * 4 * 5",
      "* not bold*",
      "*not bold *",
      "a*b*c",
      "*open",
      "*two\nlines*",
      "**",
      "snake_case_name",
    ]) {
      expect(shown(parseWhatsappText(text)).replace("• ", "* ")).toBe(text);
      expect(JSON.stringify(parseWhatsappText(text))).not.toContain("style");
    }
  });

  it("never formats inside a link, and formats around one", () => {
    const link = "https://www.dealer.lk/o/_ab_-c_d_";
    expect(parseWhatsappText(`_See_ ${link}\n*Thanks*`)).toEqual([
      { style: "italic", parts: ["See"] },
      ` ${link}\n`,
      bold("Thanks"),
    ]);
    expect(parseWhatsappText(`*Link: ${link}*`)).toEqual([bold(`Link: ${link}`)]);
  });

  it("shows list items and quotes at the start of a line only", () => {
    expect(parseWhatsappText("- one\n* *two*\na - b")).toEqual([
      "• one\n• ",
      bold("two"),
      "\na - b",
    ]);
    expect(parseWhatsappText("Note\n> *Pay* later\nBye")).toEqual([
      "Note\n",
      { style: "quote", parts: [bold("Pay"), " later"] },
      "\nBye",
    ]);
  });

  it("stays quick on a message full of marks", () => {
    const started = performance.now();
    parseWhatsappText("*a _b ~c ".repeat(60));
    parseWhatsappText("*_~".repeat(170));
    expect(performance.now() - started).toBeLessThan(500);
  });
});
