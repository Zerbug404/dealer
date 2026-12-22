// Checkout settings kept in businesses.settings.checkout (client-safe). Every field
// has a default, so a business that never saved them can take orders: pickup only,
// no delivery fee, the default prefix and message. app.submit_order reads the same
// keys (db/migrations/0017_orders.sql).
import { z } from "zod";
import { maxCents, parseMoney } from "@/lib/money";
import {
  cleanTemplate,
  defaultMessageTemplate,
  defaultOrderPrefix,
  isValidTemplate,
  maxTemplateLength,
  messageParts,
  orderPrefixPattern,
} from "./rules";

export type CheckoutSettings = {
  /** Null means the default from the business name. */
  orderPrefix: string | null;
  pickup: boolean;
  delivery: boolean;
  /** Cents. */
  deliveryFee: number;
  /** Cents, or null for no free delivery. */
  freeDeliveryOver: number | null;
  messageTemplate: string;
};

export const defaultCheckoutSettings: CheckoutSettings = {
  orderPrefix: null,
  pickup: true,
  delivery: false,
  deliveryFee: 0,
  freeDeliveryOver: null,
  messageTemplate: defaultMessageTemplate,
};

const cents = z.number().int().min(0).max(maxCents);

const stored = z.object({
  orderPrefix: z.string().regex(orderPrefixPattern).nullable().catch(null),
  pickup: z.boolean().catch(true),
  delivery: z.boolean().catch(false),
  deliveryFee: cents.catch(0),
  freeDeliveryOver: cents.nullable().catch(null),
  messageTemplate: z.string().refine(isValidTemplate).catch(defaultMessageTemplate),
});

/** Reads stored checkout settings, replacing anything missing or invalid with defaults. */
export function readCheckoutSettings(value: unknown): CheckoutSettings {
  const object = value !== null && typeof value === "object" ? value : {};
  const settings = stored.parse(object);
  // The database treats a missing pickup as on, and delivery as on only when true.
  if (!settings.pickup && !settings.delivery) settings.pickup = true;
  return settings;
}

/** The prefix orders get: the saved one, or the default from the business name. */
export function effectivePrefix(settings: CheckoutSettings, businessName: string): string {
  return settings.orderPrefix ?? defaultOrderPrefix(businessName);
}

const money = (label: string) =>
  z
    .string()
    .max(30, `Enter the ${label} as an amount, for example 350.`)
    .transform((text, context) => {
      if (text.trim() === "") return null;
      const value = parseMoney(text);
      if (value === null) {
        context.addIssue({
          code: "custom",
          message: `Enter the ${label} as an amount, for example 350.`,
        });
        return z.NEVER;
      }
      return value;
    });

/** What an owner saves from the Checkout page. Amounts are typed in rupees. */
export const checkoutSettingsInput = z
  .object({
    orderPrefix: z
      .string()
      .max(20, "Use 2 to 6 letters.")
      .transform((text) => text.trim().toUpperCase())
      .pipe(z.string().regex(/^([A-Z]{2,6})?$/, "Use 2 to 6 letters, for example HL.")),
    pickup: z.boolean(),
    delivery: z.boolean(),
    deliveryFee: money("delivery fee"),
    freeDeliveryOver: money("free delivery amount"),
    messageTemplate: z
      .string()
      .max(maxTemplateLength * 2, `Keep the message to ${maxTemplateLength} characters.`)
      .transform((text) => cleanTemplate(text))
      .pipe(
        z
          .string()
          .max(maxTemplateLength, `Keep the message to ${maxTemplateLength} characters.`)
          .refine(
            (text) => !/[\p{Cc}\p{Cf}]/u.test(text.replaceAll("\n", "")),
            "Remove special characters.",
          )
          .superRefine((text, context) => {
            const missing = messageParts.filter((part) => !text.includes(part));
            if (missing.length === 0) return;
            const words =
              missing.length === 1
                ? missing[0]
                : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
            context.addIssue({ code: "custom", message: `Add ${words} to the message.` });
          }),
      ),
  })
  .refine((input) => input.pickup || input.delivery, {
    path: ["pickup"],
    message: "Offer pickup, delivery or both.",
  })
  .transform((input): CheckoutSettings => ({
    orderPrefix: input.orderPrefix === "" ? null : input.orderPrefix,
    pickup: input.pickup,
    delivery: input.delivery,
    deliveryFee: input.delivery ? (input.deliveryFee ?? 0) : 0,
    freeDeliveryOver: input.delivery ? input.freeDeliveryOver : null,
    messageTemplate: input.messageTemplate,
  }));
