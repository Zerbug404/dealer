import { z } from "zod";
import { isReservedSlug } from "@/lib/reserved-slugs";
import { businessTypes } from "./business-types";
import { standardTown } from "./towns";

// Pure rules for creating a business. Shared by the form, the server action and tests.

export const slugMinLength = 3;
export const slugMaxLength = 40;

/** A store address suggested from the business name, e.g. "Perera & Sons (Pvt) Ltd" -> "perera-sons-pvt-ltd". */
export function suggestSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, slugMaxLength)
    .replace(/-+$/, "");
}

/** Why a store address cannot be used, or null when it can (uniqueness is checked in the database). */
export function slugProblem(slug: string): string | null {
  if (slug.length < slugMinLength || slug.length > slugMaxLength) {
    return `Use ${slugMinLength} to ${slugMaxLength} characters.`;
  }
  if (!/^[a-z0-9-]+$/.test(slug)) return "Use lowercase letters, numbers and hyphens only.";
  if (slug.startsWith("-") || slug.endsWith("-")) return "Start and end with a letter or number.";
  if (slug.includes("--")) return "Do not use two hyphens in a row.";
  if (isReservedSlug(slug)) return "This link is reserved. Choose another.";
  return null;
}

/**
 * A WhatsApp number in international form (+94771234567), or null when it is not
 * a valid number. Accepts Sri Lankan numbers written locally (077 123 4567) and
 * international numbers with a + or 00 prefix.
 */
export function normaliseWhatsapp(input: string): string | null {
  let number = input.replace(/[\s().-]/g, "");
  if (number.startsWith("00")) number = `+${number.slice(2)}`;
  if (number.startsWith("0") || /^\+?94/.test(number)) {
    // Sri Lanka: 9 digits after the country code or the leading 0.
    const sriLankan = /^(?:0|\+?940?)(\d{9})$/.exec(number);
    return sriLankan ? `+94${sriLankan[1]}` : null;
  }
  return /^\+[1-9]\d{7,14}$/.test(number) ? number : null;
}

/** A stored WhatsApp number for display: +94771234567 -> "+94 77 123 4567". */
export function formatWhatsapp(number: string): string {
  const sriLankan = /^\+94(\d{2})(\d{3})(\d{4})$/.exec(number);
  return sriLankan ? `+94 ${sriLankan[1]} ${sriLankan[2]} ${sriLankan[3]}` : number;
}

/**
 * Characters nobody can see that change how the text around them reads, such as a
 * right-to-left override that makes one name look like another. The two joiners that
 * Sinhala and Tamil names need (U+200C and U+200D) are allowed.
 */
const hiddenCharacters = /[\p{Cc}\p{Bidi_Control}\u200b\u2028\u2029\u2060-\u2064\ufeff]/u;
const visible = (text: string) => !hiddenCharacters.test(text);
const hiddenMessage = "Remove hidden characters. Type the text instead of pasting it.";

export const createBusinessInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter the business name.")
    .max(120, "Use 120 characters or fewer.")
    .refine(visible, hiddenMessage),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .superRefine((slug, context) => {
      const problem = slugProblem(slug);
      if (problem) context.addIssue({ code: "custom", message: problem });
    }),
  whatsapp: z.string().transform((value, context) => {
    const number = normaliseWhatsapp(value);
    if (!number) {
      context.addIssue({
        code: "custom",
        message: "Enter a WhatsApp number, for example 077 123 4567 or +44 7700 900123.",
      });
      return z.NEVER;
    }
    return number;
  }),
  businessType: z.enum(businessTypes, "Choose a business type."),
  city: z
    .string()
    .trim()
    .min(1, "Enter the city.")
    .max(80, "Use 80 characters or fewer.")
    .refine(visible, hiddenMessage)
    .transform(standardTown),
});

/** What a business that only buys gives: no store link, no business type. */
export const buyingBusinessInput = createBusinessInput.pick({
  name: true,
  whatsapp: true,
  city: true,
});

export type BuyingBusinessInput = z.infer<typeof buyingBusinessInput>;

/** What a buying-only business adds to get a store. */
export const startSellingInput = createBusinessInput.pick({ slug: true, businessType: true });

export type StartSellingInput = z.infer<typeof startSellingInput>;

export type CreateBusinessInput = z.infer<typeof createBusinessInput>;

/** Optional text: trimmed, at most `max` characters, and null when empty. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((value) => value || null);
}

/** Details an owner can change in Settings. The store link cannot be changed. */
export const businessDetailsInput = createBusinessInput.omit({ slug: true }).extend({
  legalName: optionalText(160).refine((text) => visible(text ?? ""), hiddenMessage),
  address: optionalText(300),
  description: optionalText(500),
});

export type BusinessDetailsInput = z.infer<typeof businessDetailsInput>;

/** Logos: PNG, JPG or WebP up to 2 MB (docs/specs/M0-foundation.md). */
export const maxLogoBytes = 2 * 1024 * 1024;

export type LogoType = { extension: "png" | "jpg" | "webp"; contentType: string };

/** The image type from the file's first bytes, or null. The name and stated type are not trusted. */
export function logoImageType(bytes: Uint8Array): LogoType | null {
  const starts = (offset: number, ...values: number[]) =>
    values.every((value, index) => bytes[offset + index] === value);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { extension: "png", contentType: "image/png" };
  }
  if (starts(0, 0xff, 0xd8, 0xff)) return { extension: "jpg", contentType: "image/jpeg" };
  // RIFF....WEBP
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) {
    return { extension: "webp", contentType: "image/webp" };
  }
  return null;
}

const logoPathPattern =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f-]{36}\.(png|jpg|webp)$/;

/** Whether a stored logo path is a file we created in this business's folder. */
export function isLogoPathFor(businessId: string, path: string): boolean {
  const match = logoPathPattern.exec(path);
  return match !== null && match[1] === businessId;
}
