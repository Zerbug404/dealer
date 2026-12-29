// Storefront settings kept in businesses.settings.storefront (client-safe).
// Every field has a default, so a business that never saved settings, or an older
// shape of settings, still reads as a valid store.
import { z } from "zod";
import { isDemoFile } from "@/lib/demo";

export const storeAccents = ["green", "blue", "violet", "teal", "rose", "amber"] as const;
export type StoreAccent = (typeof storeAccents)[number];

/** Home page sections, in their default order. Banners sit above them (M2 ticket 7). */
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

export const maxStoreBanners = 6;
export const maxBannerAltLength = 120;
export const maxBannerLinkLength = 500;
export const maxBannerLabelLength = 30;
/** A banner file in the store-banners bucket: {business_id}/{uuid}.webp (migration 0010). */
const bannerPathPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

export function isBannerPath(businessId: string, path: string): boolean {
  return (bannerPathPattern.test(path) && path.startsWith(`${businessId}/`)) || isDemoFile(path);
}

/** A stored banner file: the business's own, or a demo's (public/demo). */
const bannerFile = z.string().refine((path) => bannerPathPattern.test(path) || isDemoFile(path));

const bannerAlt = z
  .string()
  .max(1000, `Keep the description to ${maxBannerAltLength} characters.`)
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(maxBannerAltLength, `Keep the description to ${maxBannerAltLength} characters.`)
      .refine((text) => !/[\p{Cc}\p{Cf}]/u.test(text), "Remove special characters."),
  );

// A banner may link somewhere: a web address (https only) or a path on this site
// such as /{store}/products. Nothing else (no javascript:, mailto:, http: or
// protocol-relative //host links), and never a user name or password in the address.
const sitePathPattern = /^\/(?![/\\])[^\s\\]*$/;

export function isBannerLink(link: string): boolean {
  if (link.length > maxBannerLinkLength) return false;
  if (sitePathPattern.test(link)) return true;
  if (!link.startsWith("https://")) return false;
  try {
    const url = new URL(link);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname !== "";
  } catch {
    return false;
  }
}

const bannerLink = z
  .string()
  .max(2000, `Keep the link to ${maxBannerLinkLength} characters.`)
  .transform((text) => text.trim())
  .refine(
    (text) => text === "" || (!/[\p{Cc}\p{Cf}]/u.test(text) && isBannerLink(text)),
    "Use a web address that starts with https://, or a page of your store such as /your-store/products.",
  )
  // Web addresses are kept in their normal form, as the browser would read them.
  .transform((text) => (text.startsWith("https://") ? new URL(text).href : text))
  .refine(
    (text) => text.length <= maxBannerLinkLength,
    `Keep the link to ${maxBannerLinkLength} characters.`,
  );

const bannerLabel = z
  .string()
  .max(1000, `Keep the button text to ${maxBannerLabelLength} characters.`)
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(maxBannerLabelLength, `Keep the button text to ${maxBannerLabelLength} characters.`)
      .refine((text) => !/[\p{Cc}\p{Cf}]/u.test(text), "Remove special characters."),
  );

/**
 * One slide. `phonePath` is an optional separate picture for phones (empty when
 * phones show the wide one). A new slide is `waiting` until the
 * owner saves the Storefront page; buyers don't see it before. `link` and `label` are empty when the
 * banner links nowhere. A link always has button text, shown on the banner.
 */
export type StoreBanner = {
  path: string;
  phonePath: string;
  alt: string;
  link: string;
  label: string;
  waiting: boolean;
};
/** Banners are off until the owner turns them on; turning them off keeps the slides. */
export type StoreBanners = { enabled: boolean; slides: StoreBanner[] };
export const noBanners: StoreBanners = { enabled: false, slides: [] };

function normaliseBanners(value: unknown): StoreBanners {
  const parsed = z
    .object({ enabled: z.boolean().catch(false), slides: z.array(z.unknown()).catch([]) })
    .safeParse(value);
  if (!parsed.success) return noBanners;
  const seen = new Set<string>();
  const slides: StoreBanner[] = [];
  for (const entry of parsed.data.slides) {
    const slide = z
      .object({
        path: bannerFile,
        phonePath: bannerFile.catch(""),
        alt: bannerAlt.catch(""),
        link: bannerLink.catch(""),
        label: bannerLabel.catch(""),
        // Slides from before this field were on the store already.
        waiting: z.boolean().catch(false),
      })
      .safeParse(entry);
    if (!slide.success || seen.has(slide.data.path) || slides.length >= maxStoreBanners) continue;
    seen.add(slide.data.path);
    const { link, label } = slide.data;
    // A link without button text (or text without a link) is dropped as a pair.
    slides.push(link && label ? slide.data : { ...slide.data, link: "", label: "" });
  }
  // A phone picture that repeats any slide's wide picture or an earlier phone
  // picture is dropped; the slides themselves are kept.
  const used = new Set(slides.map((slide) => slide.path));
  for (const slide of slides) {
    if (used.has(slide.phonePath)) slide.phonePath = "";
    else if (slide.phonePath) used.add(slide.phonePath);
  }
  return { enabled: parsed.data.enabled, slides };
}

export const storefrontSettings = z.object({
  accent: z.enum(storeAccents).catch("green"),
  announcement: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(maxAnnouncementLength))
    .catch(""),
  sections: z.unknown().optional().transform(normaliseSections),
  banners: z.unknown().optional().transform(normaliseBanners),
  /**
   * The store invites buyers to ask for business pricing. On unless the owner turned it off,
   * so stores from before this setting keep their invitation (decision 0044). Changed only by
   * its own action, never by the Storefront page.
   */
  askForPricing: z.boolean().catch(true),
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
  // Order, descriptions and on/off for banners already uploaded. Files are added and
  // removed by their own actions; the server keeps only slides it already has.
  banners: z
    .object({
      enabled: z.boolean(),
      slides: z
        .array(
          z
            .object({
              path: z.string().max(200),
              alt: bannerAlt,
              link: bannerLink.default(""),
              label: bannerLabel.default(""),
            })
            .superRefine((slide, context) => {
              if (slide.link && !slide.label) {
                context.addIssue({
                  code: "custom",
                  path: ["label"],
                  message: "Add button text for the link.",
                });
              }
              if (slide.label && !slide.link) {
                context.addIssue({
                  code: "custom",
                  path: ["link"],
                  message: "Add a link for the button, or clear the button text.",
                });
              }
            }),
        )
        .max(maxStoreBanners),
    })
    .optional(),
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

/**
 * The banners to store when an owner saves the Storefront page: their order,
 * descriptions and on/off, but only for slides already stored. A slide uploaded or
 * removed in another tab since the page loaded is kept or stays removed. The slides the
 * form had stop waiting.
 */
export function mergeBanners(
  stored: StoreBanners,
  input: StorefrontSettingsInput["banners"],
): StoreBanners {
  if (!input) return stored;
  const slides: StoreBanner[] = [];
  for (const slide of input.slides) {
    const kept = stored.slides.find((item) => item.path === slide.path);
    if (kept && !slides.some((item) => item.path === slide.path)) {
      // Phone pictures change only through their own actions, never from the form.
      slides.push({ ...slide, phonePath: kept.phonePath, waiting: false });
    }
  }
  for (const slide of stored.slides) {
    if (!slides.some((kept) => kept.path === slide.path)) slides.push(slide);
  }
  return { enabled: input.enabled, slides };
}

/** The banners a store shows: none while they are off, saved ones, and only this business's files. */
export function visibleBanners(businessId: string, banners: StoreBanners): StoreBanner[] {
  if (!banners.enabled) return [];
  return banners.slides
    .filter((slide) => !slide.waiting && isBannerPath(businessId, slide.path))
    .map((slide) =>
      slide.phonePath && !isBannerPath(businessId, slide.phonePath)
        ? { ...slide, phonePath: "" }
        : slide,
    );
}

/** Every file the banners use: the wide pictures and their phone pictures. */
export function bannerFiles(banners: StoreBanners): string[] {
  return banners.slides.flatMap((slide) =>
    slide.phonePath ? [slide.path, slide.phonePath] : [slide.path],
  );
}
