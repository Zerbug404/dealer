// Pure rules for platform admin (docs/specs/M6-launch.md, ticket 2).
import { z } from "zod";
import type { AdminLevel } from "@/lib/tenancy";
import { cleanOrderText } from "@/modules/orders/rules";

export const auditActions = [
  "business_suspended",
  "business_restored",
  "store_opened",
  "demo_changed",
  "store_declined",
  "store_closed",
] as const;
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

const messageTooLong = `Keep the message to ${maxReasonLength} characters.`;

/** What opening, declining or closing a store sends. The seller reads the message. */
export const storeDecisionInput = z
  .object({
    businessId: z.uuid(),
    decision: z.enum(["open", "declined", "closed"]),
    message: z
      .string()
      .max(5_000, messageTooLong)
      .transform(cleanOrderText)
      .pipe(z.string().max(maxReasonLength, messageTooLong)),
  })
  .refine(({ decision, message }) => decision === "open" || message !== "", "Enter a message.");
export type StoreDecisionInput = z.input<typeof storeDecisionInput>;

/** The Google account a seller will sign in with. */
export const invitationInput = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter an email address.")),
});

export type AccessChange = {
  change: "added" | "changed" | "authenticator_changed" | "removed";
  oldLevel: AdminLevel | null;
  newLevel: AdminLevel | null;
  /** Whether the person was the founder after the change. */
  isFounder: boolean;
};

const levelNames: Record<AdminLevel, string> = {
  super: "super admin",
  restricted: "restricted admin",
};

/** One plain sentence for a line of the admin access log (decision 0014). */
export function describeAccessChange({ change, oldLevel, newLevel, isFounder }: AccessChange) {
  const before = oldLevel ? levelNames[oldLevel] : "admin";
  const after = newLevel ? levelNames[newLevel] : "admin";
  if (change === "added") return `Became a ${after}${isFounder ? " and the founder" : ""}.`;
  if (change === "removed") return `Is no longer a ${before}.`;
  if (change === "authenticator_changed") return "Their approved authenticator was changed.";
  // Level and founder mark can only stay equal here if the founder mark is what changed.
  if (oldLevel === newLevel) return isFounder ? "Became the founder." : "Is no longer the founder.";
  return `Changed from ${before} to ${after}${isFounder ? " and became the founder" : ""}.`;
}
