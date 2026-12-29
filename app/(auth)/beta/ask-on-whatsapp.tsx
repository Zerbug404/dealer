import { buttonClasses } from "@/ui/button";
import { WhatsAppMark } from "@/ui/whatsapp-mark";

/** DEALER's WhatsApp, for questions. Nothing while no number is set. */
export function AskOnWhatsApp({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonClasses({ variant: "secondary", size: "lg" })}
    >
      <WhatsAppMark />
      Ask on WhatsApp
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
