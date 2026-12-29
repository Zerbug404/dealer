import Link from "next/link";
import { contactWhatsApp } from "@/lib/site";
import { whatsappChatLink } from "@/modules/storefront/rules";
import { join, site } from "./content";

/** The way in for a new business: the beta registration, or sign-in once anyone may join. */
export function JoinLink({ className, short }: { className?: string; short?: boolean }) {
  const words = join[site.access];
  return (
    <Link href={words.href} className={className}>
      {words[short ? "short" : "label"]}
    </Link>
  );
}

/** Questions to DEALER on WhatsApp, or null until there is a number. Never the way to join. */
export function whatsappHref(): string | null {
  const number = contactWhatsApp();
  return number && whatsappChatLink(number, join.pilot.message);
}
