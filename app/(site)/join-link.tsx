import Link from "next/link";
import { contactEmail, contactWhatsApp } from "@/lib/site";
import { whatsappChatLink } from "@/modules/storefront/rules";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { join, site } from "./content";

/**
 * The way in for a new business. During the pilot it writes to DEALER; without a contact
 * address there is nobody to write to, so it goes to sign in instead.
 */
export function joinHref(): string {
  const email = contactEmail();
  if (site.access === "pilot" && email) {
    return `mailto:${email}?subject=${encodeURIComponent(join.pilot.subject)}`;
  }
  return "/sign-in";
}

export function JoinLink({ className, short }: { className?: string; short?: boolean }) {
  const words = join[site.access];
  const href = joinHref();
  const label =
    href === "/sign-in" && site.access === "pilot" ? "Sign in" : words[short ? "short" : "label"];
  return href.startsWith("mailto:") ? (
    <a href={href} className={className}>
      {label}
    </a>
  ) : (
    <Link href={href} className={className}>
      {label}
    </Link>
  );
}

/** The same way in for people without an email app. Absent until there is a number. */
export function WhatsAppLink({ className, short }: { className?: string; short?: boolean }) {
  const number = contactWhatsApp();
  const href = number && whatsappChatLink(number, join.pilot.message);
  if (site.access !== "pilot" || !href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {short ? (
        "WhatsApp"
      ) : (
        <>
          <WhatsAppMark />
          {join.pilot.whatsapp}
        </>
      )}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
