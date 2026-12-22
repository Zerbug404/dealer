// The building blocks of every DEALER email (docs/email.md). Each block writes itself twice,
// as HTML and as plain text, so the two versions of an email always say the same. Everything
// passed in is plain text: it is escaped here, and callers never write HTML.
import { light, type EmailColour } from "./tokens";

export type Tone = "info" | "success" | "warning" | "danger";
export type Row = {
  label: string;
  value: string;
  detail?: string;
  /** `code` for order and bill numbers, `item` for a product line. */
  kind?: "code" | "item";
};

export type Block =
  | { type: "text"; text: string }
  /** A heading with a paragraph under it. */
  | { type: "section"; title: string; text: string }
  /** The one action of the email. The address is also printed for apps that drop buttons. */
  | { type: "button"; label: string; href: string }
  /** A one-time code. The note says how long it works. */
  | { type: "code"; code: string; note: string }
  /** Facts about an order, bill or account; `total` is set apart at the end. */
  | { type: "summary"; rows: Row[]; total?: Row }
  | { type: "alert"; tone: Tone; title: string; text: string };

type Written = { html: string; text: string };

const fontStack = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const monoStack = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";

/** One line: names typed by people must not add lines, or hidden characters, to an email. */
export function oneLine(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}\u200b\u2060-\u2064\ufeff]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function escapeHtml(value: string): string {
  return oneLine(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** A web address for a link. Refuses anything but http and https, such as `javascript:`. */
export function webAddress(href: string): string {
  const url = new URL(href);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Not a web address");
  return url.href;
}

/**
 * Attributes for coloured text or a coloured box. The inline style is the light version,
 * which every mail app reads; the classes let layout.ts swap colours in dark mode.
 */
export function look(
  colours: { text?: EmailColour; fill?: EmailColour; line?: EmailColour },
  style: string,
  className?: string,
): string {
  const { text, fill, line } = colours;
  const classes = [className, text && `t-${text}`, fill && `f-${fill}`, line && `l-${line}`].filter(
    Boolean,
  );
  const css = [
    `font-family:${fontStack}`,
    text && `color:${light[text]}`,
    fill && `background-color:${light[fill]}`,
    line && `border-color:${light[line]}`,
    style,
  ].filter(Boolean);
  const bgcolor = fill ? ` bgcolor="${light[fill]}"` : "";
  return `class="${classes.join(" ")}"${bgcolor} style="${css.join(";")}"`;
}

/** A layout table: Outlook on Windows ignores padding and width on anything else. */
export function table(rows: string, attributes = ""): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attributes}>${rows}</table>`;
}

const bodyText = "margin:0;font-size:16px;line-height:24px";
const wrap = "overflow-wrap:anywhere;word-break:break-word";

const paragraph = (text: string) =>
  `<p ${look({ text: "text" }, `${bodyText};${wrap}`)}>${escapeHtml(text)}</p>`;

function summaryRow(row: Row, place: "first" | "row" | "total"): string {
  const line = place === "first" ? "" : "border-top-width:1px;border-top-style:solid;";
  const size = place === "total" ? "font-size:16px;font-weight:600" : "font-size:14px";
  const cell = `${line}padding:12px 0;line-height:20px;vertical-align:top`;
  const mono = row.kind === "code";
  const detail = row.detail
    ? `<br><span ${look({ text: "text-secondary" }, "font-size:13px;font-weight:400")}>${escapeHtml(row.detail)}</span>`
    : "";
  const label = look(
    { text: place === "total" || row.kind === "item" ? "text" : "text-secondary", line: "border" },
    `${cell};${size};padding-right:16px;overflow-wrap:break-word`,
  );
  const value = look(
    { text: "text", line: "border" },
    `${cell};${size};font-variant-numeric:tabular-nums;${place === "total" ? "white-space:nowrap" : wrap}${mono ? `;font-family:${monoStack}` : ""}`,
    mono ? "mono" : undefined,
  );
  return `<tr><td align="left" ${label}>${escapeHtml(row.label)}${detail}</td><td align="right" ${value}>${escapeHtml(row.value)}</td></tr>`;
}

const toneColours = {
  info: { text: "info", fill: "info-bg" },
  success: { text: "brand-700", fill: "brand-50" },
  warning: { text: "warning", fill: "warning-bg" },
  danger: { text: "danger", fill: "danger-bg" },
} as const satisfies Record<Tone, { text: EmailColour; fill: EmailColour }>;

export function writeBlock(block: Block): Written {
  switch (block.type) {
    case "text":
      return { html: paragraph(block.text), text: oneLine(block.text) };

    case "section":
      return {
        html: `<h2 ${look({ text: "text" }, "margin:0 0 4px;font-size:16px;line-height:24px;font-weight:600")}>${escapeHtml(block.title)}</h2>${paragraph(block.text)}`,
        text: `${oneLine(block.title)}\n${oneLine(block.text)}`,
      };

    case "button": {
      const href = webAddress(block.href);
      const link = escapeHtml(href);
      // The padding sits on the cell for Outlook (mso-padding-alt) and on the link for the
      // rest, so the whole button can be pressed: 12 + 24 + 12 is over the 44 px minimum.
      const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" ${look({ fill: "brand-600" }, "border-radius:8px;mso-padding-alt:12px 24px")}><a href="${link}" ${look({ text: "text-on-brand" }, "display:inline-block;padding:12px 24px;font-size:16px;line-height:24px;font-weight:600;text-decoration:none")}>${escapeHtml(block.label)}</a></td></tr></table>`;
      const fallback = `<p ${look({ text: "text-secondary" }, `margin:16px 0 0;font-size:13px;line-height:20px;${wrap}`)}>Button not working? Open this link:<br><a href="${link}" ${look({ text: "brand-700" }, "text-decoration:underline")}>${link}</a></p>`;
      return { html: button + fallback, text: `${oneLine(block.label)}:\n${href}` };
    }

    case "code": {
      const code = `<tr><td align="center" ${look({ text: "text", fill: "muted" }, `padding:20px 16px;border-radius:12px;font-family:${monoStack};font-size:30px;line-height:38px;font-weight:600;letter-spacing:6px`, "mono")}>${escapeHtml(block.code)}</td></tr>`;
      const note = `<p ${look({ text: "text-secondary" }, "margin:8px 0 0;font-size:14px;line-height:20px")}>${escapeHtml(block.note)}</p>`;
      return {
        html: table(code) + note,
        text: `Code: ${oneLine(block.code)}\n${oneLine(block.note)}`,
      };
    }

    case "summary": {
      const rows = block.rows.map((row, index) => summaryRow(row, index === 0 ? "first" : "row"));
      if (block.total) rows.push(summaryRow(block.total, "total"));
      const box = `<tr><td ${look({ line: "border" }, "padding:4px 16px;border-width:1px;border-style:solid;border-radius:12px")}>${table(rows.join(""))}</td></tr>`;
      const lines = [...block.rows, ...(block.total ? [block.total] : [])].map(
        ({ label, value, detail }) =>
          `${oneLine(label)}${detail ? ` (${oneLine(detail)})` : ""}: ${oneLine(value)}`,
      );
      return { html: table(box, ' style="border-collapse:separate"'), text: lines.join("\n") };
    }

    case "alert": {
      const { text, fill } = toneColours[block.tone];
      const title = `<p ${look({ text }, `margin:0 0 4px;font-size:14px;line-height:20px;font-weight:600;${wrap}`)}>${escapeHtml(block.title)}</p>`;
      const body = `<p ${look({ text: "text" }, `margin:0;font-size:14px;line-height:20px;${wrap}`)}>${escapeHtml(block.text)}</p>`;
      return {
        html: table(
          `<tr><td ${look({ fill }, "padding:16px;border-radius:12px")}>${title}${body}</td></tr>`,
        ),
        text: `${oneLine(block.title)}\n${oneLine(block.text)}`,
      };
    }
  }
}
