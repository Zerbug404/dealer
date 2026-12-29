import { cn } from "@/lib/cn";
import type { StoreSummary } from "@/modules/storefront/queries";
import { storeGreeting, whatsappChatLink } from "@/modules/storefront/rules";
import { buttonClasses } from "@/ui/button";
import { WhatsAppMark } from "@/ui/whatsapp-mark";

/** Opens a chat with the store in WhatsApp, with a short greeting filled in. */
export function ContactOnWhatsApp({
  store,
  label = "Contact on WhatsApp",
  className,
}: {
  store: Pick<StoreSummary, "name" | "whatsapp">;
  /** What the button says; screen readers always hear the whole action. */
  label?: string;
  className?: string;
}) {
  const href = whatsappChatLink(store.whatsapp, storeGreeting(store.name));
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Contact on WhatsApp"
      className={buttonClasses({
        variant: "secondary",
        // Very large text wraps inside the button instead of pushing the page sideways.
        className: cn("min-h-touch max-sm:px-3 max-xs:h-auto max-xs:whitespace-normal", className),
      })}
    >
      {/* WhatsApp keeps one green, whatever the store's colour. */}
      <WhatsAppMark className="text-brand-600" />
      {label}
    </a>
  );
}
