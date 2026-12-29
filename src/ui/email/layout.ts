// The frame around every DEALER email: header, card, security notice and footer
// (docs/email.md). Tables and inline styles, because Outlook on Windows and Gmail need them.
import { contactEmail } from "@/lib/site";
import { escapeHtml, look, oneLine, table, webAddress, writeBlock, type Block } from "./blocks";
import { dark, type EmailColour } from "./tokens";

export type EmailContent = {
  subject: string;
  /** The line an inbox shows after the subject. */
  preview: string;
  heading: string;
  blocks: Block[];
  /** Why this person got the email, and how to stop it when that is possible. */
  reason: string;
  /** What to do when the reader did not expect it. For codes and account changes. */
  security?: string;
};

export type WrittenEmail = { subject: string; html: string; text: string };

/** What every email that asks for trust says; true of all of them, so it is not optional. */
const safety = "DEALER never asks for your password or a sign-in code by email.";

/** Swaps each colour class; `prefix` is how Outlook's own apps mark dark mode. */
function darkRules(prefix: { text: string; fill: string }): string {
  return (Object.keys(dark) as EmailColour[])
    .map(
      (name) =>
        `${prefix.text}.t-${name}{color:${dark[name]}!important}` +
        `${prefix.fill}.f-${name}{background-color:${dark[name]}!important}` +
        `${prefix.fill}.l-${name}{border-color:${dark[name]}!important}`,
    )
    .join("");
}

// Two style elements: Gmail drops a whole one when it meets something it does not know.
const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<!--[if mso]><style>*{font-family:Arial,sans-serif!important}.mono{font-family:Consolas,monospace!important}</style><xml><o:OfficeDocumentSettings xmlns:o="urn:schemas-microsoft-com:office:office"><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>body{margin:0;padding:0;-webkit-text-size-adjust:100%}@media (max-width:480px){.card{padding:24px 20px!important}.band{padding:16px 20px!important}.page{padding:16px 12px!important}}</style>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${darkRules({ text: "", fill: "" })}}${darkRules({ text: "[data-ogsc] ", fill: "[data-ogsb] " })}</style>`;

/** Writes an email as HTML and as plain text. `origin` is the site's own address. */
export function writeEmail(content: EmailContent, origin: string): WrittenEmail {
  const site = webAddress(origin).replace(/\/$/, "");
  const blocks = content.blocks.map(writeBlock);
  const support = contactEmail();
  const small = "margin:0 0 8px;font-size:13px;line-height:20px;overflow-wrap:anywhere";
  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" ${look({ text: "text-secondary" }, "text-decoration:underline")}>${escapeHtml(label)}</a>`;

  // White text, so the name still shows on the band when images are blocked.
  const header = `<img src="${escapeHtml(site)}/dealer-wordmark-white.png" width="111" height="24" alt="DEALER" ${look({ text: "text-on-brand" }, "display:block;border:0;font-size:18px;line-height:24px;font-weight:600")}>`;
  const card = `<h1 ${look({ text: "text" }, "margin:0;font-size:24px;line-height:32px;font-weight:600;overflow-wrap:anywhere")}>${escapeHtml(content.heading)}</h1>${blocks
    .map(({ html }) => table(`<tr><td style="padding-top:24px">${html}</td></tr>`))
    .join("")}${
    content.security
      ? `<p ${look({ text: "text-secondary" }, "margin:24px 0 0;font-size:14px;line-height:20px")}>${escapeHtml(content.security)}</p>`
      : ""
  }`;
  const footer = [
    escapeHtml(content.reason),
    escapeHtml(safety),
    [
      support ? `Help: ${link(`mailto:${support}`, support)}` : "",
      link(`${site}/terms`, "Terms"),
      link(`${site}/privacy`, "Privacy"),
    ]
      .filter(Boolean)
      .join(" &nbsp;·&nbsp; "),
  ]
    .map((line) => `<p ${look({ text: "text-secondary" }, small)}>${line}</p>`)
    .join("");

  const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
${head}
<title>${escapeHtml(content.subject)}</title>
</head>
<body ${look({ fill: "bg" }, "margin:0;padding:0")}>
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(content.preview)}${"&zwnj;&nbsp;".repeat(40)}</div>
${table(
  `<tr><td align="center" ${look({ fill: "bg" }, "padding:32px 16px", "page")}>
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<div style="max-width:560px;margin:0 auto;text-align:left">
${table(`<tr><td ${look({ fill: "brand-900" }, "padding:20px 32px;border-radius:12px 12px 0 0", "band")}>${header}</td></tr>
<tr><td ${look({ fill: "surface", line: "border" }, "padding:32px;border-width:0 1px 1px;border-style:solid;border-radius:0 0 12px 12px", "card")}>${card}</td></tr>
<tr><td style="padding:20px 0 0">${footer}</td></tr>`)}
</div>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>`,
)}
</body>
</html>`;

  const text = [
    oneLine(content.heading),
    ...blocks.map((block) => block.text),
    ...(content.security ? [oneLine(content.security)] : []),
    "--",
    [
      oneLine(content.reason),
      safety,
      support ? `Help: ${support}` : "",
      `Terms: ${site}/terms`,
      `Privacy: ${site}/privacy`,
    ]
      .filter(Boolean)
      .join("\n"),
  ].join("\n\n");

  return { subject: oneLine(content.subject), html, text };
}
