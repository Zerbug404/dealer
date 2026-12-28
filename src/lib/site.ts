// The public domain stores live on (docs/decisions/0003-store-addresses.md):
// a store's link is {storeDomain}/{slug}. Set NEXT_PUBLIC_STORE_DOMAIN to change it.
export const storeDomain = process.env.NEXT_PUBLIC_STORE_DOMAIN || "dealer.lk";

// The website's own address, for search engines and link previews. Links that carry a
// token use siteOrigin() instead, which refuses to guess.
export const publicOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.dealer.lk").replace(
  /\/$/,
  "",
);

// Who runs DEALER today, named on the terms and privacy pages. An individual, not a company:
// never add "registered" or "(Pvt) Ltd" before a certificate exists. Replace this when the
// DEALER company takes over.
export const operator = {
  name: "Mohamed Amanullah",
  tradingAs: "HACTION Business Solutions",
  place: "Kattankudy, Sri Lanka",
} as const;

// Where people write to DEALER about their account and their data (terms and privacy
// pages). Set NEXT_PUBLIC_CONTACT_EMAIL before anyone outside the pilot signs in.
export function contactEmail(): string | null {
  return process.env.NEXT_PUBLIC_CONTACT_EMAIL || null;
}

// The public WhatsApp number for new businesses, with the country code. Without it the
// website shows no WhatsApp button. Set NEXT_PUBLIC_CONTACT_WHATSAPP to change it.
export function contactWhatsApp(): string | null {
  return process.env.NEXT_PUBLIC_CONTACT_WHATSAPP || null;
}
