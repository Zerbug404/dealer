// Demo businesses (decision 0045), as the app recognises them. Client-safe. The database decides
// what a demo may do (migration 0034); this only picks the right words, pictures and links.

/** A prepared example, or one person's own copy of it. */
export type DemoKind = "master" | "copy";

/** Only a demo's address starts with "demo-": the database keeps it that way. */
export function demoKind(slug: string): DemoKind | null {
  if (!slug.startsWith("demo-")) return null;
  return /^demo-(?:[0-9a-f]{16})$/.test(slug) ? "copy" : "master";
}

/** A demo's picture: a file of the app itself, in public/demo. */
export function isDemoFile(path: string): boolean {
  return /^demo\/[a-z]+\/[a-z0-9-]+\.(?:png|webp)$/.test(path);
}

/** What a demo says instead of storing a file someone picks. */
export const demoNoFiles = "Demos keep no files. You can add your own pictures in your own store.";

/** No operator uses 010, so a demo's numbers reach nobody. */
const isDemoNumber = (digits: string) => digits.startsWith("9410");

/** The number an order in a demo gets when the person typed another one. */
export function demoPhone(digits: string): string {
  return isDemoNumber(digits) ? digits : "94100300199";
}

/**
 * Opens WhatsApp with a message, or without a number so the person picks a chat. For a demo
 * it opens a page that shows the message instead, so nothing is ever sent.
 */
export function whatsappUrl(number: string | null, message = "", demo = false): string {
  const digits = (number ?? "").replace(/\D/g, "");
  if (demo || isDemoNumber(digits)) {
    return `/demo/whatsapp?${new URLSearchParams({ to: digits, text: message })}`;
  }
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}
