// What a member types to record or void a payment (client-safe). The database checks
// everything again (app.check_payment, 0019_bills.sql).
import { z } from "zod";
import { parseMoney } from "@/lib/money";
import { cleanOrderText, singleLine } from "@/modules/orders/rules";
import { paymentMethods, type PaymentMethod } from "./schema";

export const maxReferenceLength = 120;
export const maxVoidReasonLength = 500;

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  card: "Card",
  other: "Other",
};

export const paymentInput = z.object({
  billId: z.uuid(),
  amount: z
    .string()
    .max(30)
    .transform((text) => parseMoney(text))
    .pipe(
      z.number({ message: "Enter an amount in rupees, for example 2500." }).int().min(1, {
        message: "Enter an amount more than zero.",
      }),
    ),
  method: z.enum(paymentMethods, { message: "Choose how it was paid." }),
  paidOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date it was paid.")
    // A real calendar date (not 30 February) from 2000. The action refuses dates after
    // today in the business's time zone; the database also refuses dates after tomorrow.
    .refine((value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, "Enter a real date.")
    .refine((value) => value >= "2000-01-01", "Enter a date from 2000 up to today."),
  reference: z
    .string()
    .max(maxReferenceLength * 2)
    .transform((text) => singleLine(cleanOrderText(text)))
    .pipe(
      z.string().max(maxReferenceLength, `Keep the reference to ${maxReferenceLength} characters.`),
    ),
});
export type PaymentInput = z.infer<typeof paymentInput>;

export const voidInput = z.object({
  paymentId: z.uuid(),
  reason: z
    .string()
    .max(maxVoidReasonLength * 2)
    .transform((text) => cleanOrderText(text))
    .pipe(
      z
        .string()
        .min(1, "Say why the payment is void.")
        .max(maxVoidReasonLength, `Keep the reason to ${maxVoidReasonLength} characters.`),
    ),
});
