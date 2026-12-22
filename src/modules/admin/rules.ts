// Pure rules for platform admin (docs/specs/M6-launch.md, ticket 2).
import { z } from "zod";
import { cleanOrderText } from "@/modules/orders/rules";

export const auditActions = ["business_suspended", "business_restored"] as const;
export type AuditAction = (typeof auditActions)[number];

export const businessStatuses = ["active", "suspended"] as const;
export type BusinessStatus = (typeof businessStatuses)[number];

export const maxReasonLength = 500;
const reasonTooLong = `Keep the reason to ${maxReasonLength} characters.`;

/** What the suspend and restore dialogs send. The reason is kept in the audit log. */
export const statusChangeInput = z.object({
  businessId: z.uuid(),
  status: z.enum(businessStatuses),
  reason: z
    .string()
    .max(5_000, reasonTooLong)
    .transform(cleanOrderText)
    .pipe(z.string().min(1, "Enter a reason.").max(maxReasonLength, reasonTooLong)),
});
export type StatusChangeInput = z.input<typeof statusChangeInput>;
