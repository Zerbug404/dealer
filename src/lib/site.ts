// The public domain stores live on (docs/decisions/0003-store-addresses.md):
// a store's link is {storeDomain}/{slug}. Set NEXT_PUBLIC_STORE_DOMAIN to change it.
export const storeDomain = process.env.NEXT_PUBLIC_STORE_DOMAIN || "dealer.lk";

// Where people write to DEALER about their account and their data (terms and privacy
// pages). Set NEXT_PUBLIC_CONTACT_EMAIL before anyone outside the pilot signs in.
export function contactEmail(): string | null {
  return process.env.NEXT_PUBLIC_CONTACT_EMAIL || null;
}
