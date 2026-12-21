// Storefront settings kept in businesses.settings.storefront (client-safe).
// Every field has a default, so a business that never saved settings, or an older
// shape of settings, still reads as a valid store.
import { z } from "zod";

export const storeAccents = ["green", "blue", "violet", "teal", "rose", "amber"] as const;
export type StoreAccent = (typeof storeAccents)[number];

export const storefrontSettings = z.object({
  accent: z.enum(storeAccents).catch("green"),
});
export type StorefrontSettings = z.infer<typeof storefrontSettings>;

/** Reads stored storefront settings, replacing anything missing or invalid with defaults. */
export function readStorefrontSettings(stored: unknown): StorefrontSettings {
  const object = stored !== null && typeof stored === "object" ? stored : {};
  return storefrontSettings.parse(object);
}
