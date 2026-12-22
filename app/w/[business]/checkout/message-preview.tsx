import { Fragment, type ReactNode } from "react";
import {
  parseWhatsappText,
  type WhatsappPart,
  type WhatsappStyle,
} from "@/modules/orders/whatsapp-format";

const styled: Record<WhatsappStyle, (children: ReactNode) => ReactNode> = {
  bold: (children) => <strong className="font-semibold">{children}</strong>,
  italic: (children) => <em>{children}</em>,
  strike: (children) => <s>{children}</s>,
  code: (children) => <code className="font-mono">{children}</code>,
  quote: (children) => (
    <span className="inline-block border-l-2 border-border pl-2 text-text-secondary">
      {children}
    </span>
  ),
};

function render(parts: WhatsappPart[]): ReactNode {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {typeof part === "string" ? part : styled[part.style](render(part.parts))}
    </Fragment>
  ));
}

/** A WhatsApp message as the chat shows it: its line breaks, spacing and formatting. */
export function MessagePreview({ text }: { text: string }) {
  return (
    <p className="text-body break-words whitespace-pre-wrap text-text">
      {render(parseWhatsappText(text))}
    </p>
  );
}
