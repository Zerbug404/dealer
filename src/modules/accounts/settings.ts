// Storefront settings kept in businesses.settings.storefront (client-safe).
// Every field has a default, so a business that never saved settings, or an older
// shape of settings, still reads as a valid store.
import { z } from "zod";

export const storeAccents = ["green", "blue", "violet", "teal", "rose", "amber"] as const;
export type StoreAccent = (typeof storeAccents)[number];

/** Home page sections, in their default order. Banner slides join in M2 ticket 7. */
export const homeSectionKinds = ["categories", "featured", "new_arrivals"] as const;
export type HomeSectionKind = (typeof homeSectionKinds)[number];
export type HomeSection = { kind: HomeSectionKind; enabled: boolean };

export const maxAnnouncementLength = 120;

const defaultSections: HomeSection[] = homeSectionKinds.map((kind) => ({ kind, enabled: true }));

/**
 * Each known section once, in the stored order; unknown or repeated entries are
 * dropped and sections missing from storage are added at the end, turned on.
 */
function normaliseSections(value: unknown): HomeSection[] {
  if (!Array.isArray(value)) return defaultSections;
  const seen = new Set<HomeSectionKind>();
  const sections: HomeSection[] = [];
  for (const entry of value) {
    const parsed = z
      .object({ kind: z.enum(homeSectionKinds), enabled: z.boolean() })
      .safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.kind)) continue;
    seen.add(parsed.data.kind);
    sections.push(parsed.data);
  }
  for (const kind of homeSectionKinds) {
    if (!seen.has(kind)) sections.push({ kind, enabled: true });
  }
  return sections;
}

export const storefrontSettings = z.object({
  accent: z.enum(storeAccents).catch("green"),
  announcement: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(maxAnnouncementLength))
    .catch(""),
  sections: z.unknown().optional().transform(normaliseSections),
});
export type StorefrontSettings = z.infer<typeof storefrontSettings>;

/** Reads stored storefront settings, replacing anything missing or invalid with defaults. */
export function readStorefrontSettings(stored: unknown): StorefrontSettings {
  const object = stored !== null && typeof stored === "object" ? stored : {};
  return storefrontSettings.parse(object);
}

/** What an owner saves from the Storefront page: the whole set, each section once. Unknown keys are dropped. */
export const storefrontSettingsInput = z.object({
  accent: z.enum(storeAccents, { error: "Choose a colour." }),
  announcement: z
    .string()
    .max(1000, `Keep the announcement to ${maxAnnouncementLength} characters.`)
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .max(maxAnnouncementLength, `Keep the announcement to ${maxAnnouncementLength} characters.`)
        // Control and invisible formatting characters (NUL, bidi overrides) never belong in it.
        .refine(
          (text) => !/[\p{Cc}\p{Cf}]/u.test(text),
          "Remove special characters from the announcement.",
        ),
    ),
  sections: z
    .array(z.object({ kind: z.enum(homeSectionKinds), enabled: z.boolean() }))
    .refine(
      (sections) =>
        sections.length === homeSectionKinds.length &&
        new Set(sections.map((section) => section.kind)).size === homeSectionKinds.length,
      "Every home section must be listed once.",
    ),
});
export type StorefrontSettingsInput = z.infer<typeof storefrontSettingsInput>;

export const storeAccentLabels: Record<StoreAccent, string> = {
  green: "Green",
  blue: "Blue",
  violet: "Violet",
  teal: "Teal",
  rose: "Rose",
  amber: "Amber",
};

export const homeSectionLabels: Record<HomeSectionKind, { title: string; description: string }> = {
  categories: { title: "Categories", description: "Tiles for categories with active products." },
  featured: { title: "Featured", description: "Products you mark as featured." },
  new_arrivals: { title: "New arrivals", description: "Your newest active products." },
};
