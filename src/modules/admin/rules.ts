// Pure rules for platform admin (docs/specs/M6-launch.md, ticket 2).
import { z } from "zod";

export const auditActions = ["business_suspended", "business_restored"] as const;
export type AuditAction = (typeof auditActions)[number];

export const businessStatuses = ["active", "suspended"] as const;
export type BusinessStatus = (typeof businessStatuses)[number];

export const maxReasonLength = 500;

/** What the suspend and restore dialogs send. The reason is kept in the audit log. */
export const statusChangeInput = z.object({
  businessId: z.uuid(),
  status: z.enum(businessStatuses),
  reason: z
    .string()
    .trim()
    .min(1, "Enter a reason.")
    .max(maxReasonLength, `Keep the reason to ${maxReasonLength} characters.`),
});
export type StatusChangeInput = z.input<typeof statusChangeInput>;
