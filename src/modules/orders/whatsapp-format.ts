// Reads WhatsApp's own text formatting (client-safe), so the order message preview shows
// what the seller's chat will show. It never changes the message that is sent.

export type WhatsappStyle = "bold" | "italic" | "strike" | "code" | "quote";
export type WhatsappPart = string | { style: WhatsappStyle; parts: WhatsappPart[] };

const styles: Record<string, WhatsappStyle> = {
  "*": "bold",
  _: "italic",
  "~": "strike",
  "`": "code",
};

// A link is never formatted inside; order links can contain "_".
const link = /https?:\/\/[^\s*~`]+/y;
// Combining marks count as letters: Sinhala and Tamil words often end in one.
const wordCharacter = /[\p{L}\p{M}\p{N}]/u;

function linkAt(text: string, index: number): string | null {
  link.lastIndex = index;
  return link.exec(text)?.[0] ?? null;
}

/** Where the mark opened at `open` closes on the same line, or -1 when it does not. */
function closingMark(text: string, open: number): number {
  const mark = text[open]!;
  if (wordCharacter.test(text[open - 1] ?? "") || !/\S/.test(text[open + 1] ?? "")) return -1;
  for (let i = open + 1; i < text.length && text[i] !== "\n"; i++) {
    const url = mark === "`" ? null : linkAt(text, i);
    if (url) {
      i += url.length - 1;
    } else if (
      text[i] === mark &&
      i > open + 1 &&
      /\S/.test(text[i - 1]!) &&
      !wordCharacter.test(text[i + 1] ?? "")
    ) {
      return i;
    }
  }
  return -1;
}

/** Splits a message into plain text (line breaks kept) and formatted parts. */
export function parseWhatsappText(text: string, lineStarts = true): WhatsappPart[] {
  const parts: WhatsappPart[] = [];
  let plain = "";
  const add = (style: WhatsappStyle, inner: WhatsappPart[]) => {
    if (plain) parts.push(plain);
    plain = "";
    parts.push({ style, parts: inner });
  };

  let i = 0;
  while (i < text.length) {
    if (lineStarts && (i === 0 || text[i - 1] === "\n")) {
      if (/^[*-] +\S/.test(text.slice(i, i + 80))) {
        plain += "• ";
        i += 2;
        continue;
      }
      if (/^> +\S/.test(text.slice(i, i + 80))) {
        const end = text.indexOf("\n", i) === -1 ? text.length : text.indexOf("\n", i);
        add("quote", parseWhatsappText(text.slice(i + 1, end).trimStart(), false));
        i = end;
        continue;
      }
    }
    if (text.startsWith("```", i)) {
      const end = text.indexOf("```", i + 3);
      if (end > i + 3) {
        add("code", [text.slice(i + 3, end)]);
        i = end + 3;
        continue;
      }
    }
    const url = linkAt(text, i);
    if (url) {
      plain += url;
      i += url.length;
      continue;
    }
    const style = styles[text[i]!];
    const end = style ? closingMark(text, i) : -1;
    if (style && end !== -1) {
      const inner = text.slice(i + 1, end);
      add(style, style === "code" ? [inner] : parseWhatsappText(inner, false));
      i = end + 1;
      continue;
    }
    plain += text[i];
    i++;
  }
  if (plain) parts.push(plain);
  return parts;
}
