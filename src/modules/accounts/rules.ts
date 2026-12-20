import { z } from "zod";
import { isReservedSlug } from "@/lib/reserved-slugs";
import { businessTypes } from "./business-types";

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

export const createBusinessInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter the business name.")
    .max(120, "Use 120 characters or fewer."),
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
  city: z.string().trim().min(1, "Enter the city.").max(80, "Use 80 characters or fewer."),
});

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
  legalName: optionalText(160),
  address: optionalText(300),
  description: optionalText(500),
});

export type BusinessDetailsInput = z.infer<typeof businessDetailsInput>;
