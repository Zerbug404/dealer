import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { webAddress, writeBlock } from "./blocks";
import { writeEmail, type EmailContent } from "./layout";
import { samples } from "./samples";
import { dark, light, type EmailColour } from "./tokens";

const origin = "https://www.dealer.test";
const content: EmailContent = {
  subject: "Hello",
  preview: "Preview line",
  heading: "Heading",
  blocks: [{ type: "text", text: "Body" }],
  reason: "You are a member.",
};

afterEach(() => vi.unstubAllEnvs());

describe("colours", () => {
  it("keeps the light values equal to the design tokens", () => {
    const css = readFileSync("app/globals.css", "utf8");
    for (const [name, value] of Object.entries(light)) {
      expect(css).toContain(`--color-${name}: ${value};`);
    }
  });

  it("documents every dark value", () => {
    const docs = readFileSync("docs/design/tokens.md", "utf8").toLowerCase();
    for (const value of Object.values(dark)) expect(docs).toContain(value);
  });

  const channel = (hex: string, at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex: string) =>
    0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
  const pairs: [EmailColour, EmailColour][] = [
    ["text", "surface"],
    ["text", "muted"],
    ["text-secondary", "surface"],
    ["text-secondary", "bg"],
    ["text-on-brand", "brand-600"],
    ["text-on-brand", "brand-900"],
    ["brand-700", "surface"],
    ["brand-700", "brand-50"],
    ["warning", "warning-bg"],
    ["danger", "danger-bg"],
    ["info", "info-bg"],
    ["text", "danger-bg"],
  ];
  it.each(pairs)("%s on %s passes 4.5:1 in light and dark", (front, back) => {
    for (const colours of [light, dark]) {
      const [high = 0, low = 0] = [luminance(colours[front]), luminance(colours[back])].sort(
        (a, b) => b - a,
      );
      expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("blocks", () => {
  it("escapes what people type, in every block", () => {
    const typed = `<img src=x onerror="x">'&`;
    const row = { label: typed, value: typed, detail: typed };
    const written = [
      writeBlock({ type: "text", text: typed }),
      writeBlock({ type: "section", title: typed, text: typed }),
      writeBlock({ type: "button", label: typed, href: `${origin}/?q=${typed}` }),
      writeBlock({ type: "code", code: typed, note: typed }),
      writeBlock({ type: "summary", rows: [row], total: row }),
      writeBlock({ type: "alert", tone: "info", title: typed, text: typed }),
    ];
    for (const { html } of written) {
      expect(html).not.toMatch(/<img|onerror="/);
      expect(html).toContain("&lt;img src=x onerror=&quot;x&quot;&gt;&#39;&amp;");
    }
  });

  it("keeps a typed name on one line, without hidden characters", () => {
    const { text } = writeBlock({
      type: "summary",
      rows: [{ label: "Customer", value: "Nimal\r\nTotal: Rs 0\u202e\u2028x" }],
    });
    expect(text).toBe("Customer: Nimal Total: Rs 0 x");
  });

  it("links only to web addresses", () => {
    expect(webAddress("https://www.dealer.lk/w/a")).toBe("https://www.dealer.lk/w/a");
    for (const href of ["javascript:alert(1)", "data:text/html,x", "/w/a", ""]) {
      expect(() => webAddress(href)).toThrow();
    }
  });
});

describe("writeEmail", () => {
  it("frames the content with the logo, reason, safety notice and links", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "help@dealer.test");
    const email = writeEmail(content, `${origin}/`);
    expect(email.html).toContain(`src="${origin}/dealer-wordmark-white.png"`);
    expect(existsSync("public/dealer-wordmark-white.png")).toBe(true);
    // Emails already sent still show it.
    expect(existsSync("public/dealer-mark.png")).toBe(true);
    expect(email.html).toContain("mailto:help@dealer.test");
    expect(email.text).toBe(
      [
        "Heading",
        "Body",
        "--",
        [
          "You are a member.",
          "DEALER never asks for your password or a sign-in code by email.",
          "Help: help@dealer.test",
          `Terms: ${origin}/terms`,
          `Privacy: ${origin}/privacy`,
        ].join("\n"),
      ].join("\n\n"),
    );
  });

  it("puts what to do about an unexpected email in the card, not the footer", () => {
    const { html, text } = writeEmail({ ...content, security: "Not you? Tell us." }, origin);
    expect(html.indexOf("Not you?")).toBeLessThan(html.indexOf(content.reason));
    expect(text).toContain("Body\n\nNot you? Tell us.\n\n--");
  });

  it("leaves the help address out until there is one", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "");
    const { html, text } = writeEmail(content, origin);
    expect(html + text).not.toMatch(/Help:|mailto:/);
  });

  it.each(Object.entries(samples))("writes %s for every mail app", (_name, sample) => {
    const { html, text } = writeEmail(sample, origin);
    expect(text).not.toMatch(/<\w|undefined/);
    expect(html).not.toContain("undefined");
    // Gmail cuts an email off at 102 KB.
    expect(Buffer.byteLength(html)).toBeLessThan(60_000);
    // Every colour used in the body can be swapped in dark mode.
    for (const [, name = ""] of html.matchAll(/[" ][tfl]-([a-z0-9-]+)/g)) {
      expect(dark).toHaveProperty([name]);
    }
    expect(html).toContain("prefers-color-scheme:dark");
    expect(html).toContain("[data-ogsc] .t-text{");
  });
});
