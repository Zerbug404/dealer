import { z } from "zod";
import { demoKind } from "@/lib/demo";

// Demo businesses (decision 0045). A master is a prepared example that nobody can change. Each
// invited person works in their own copy of it. The database does the copying and the checks.

/** Which customer a person plays in their demo stores. */
export const demoBuyers = ["retail", "trade"] as const;
export type DemoBuyer = (typeof demoBuyers)[number];

export const openDemoInput = z.object({
  master: z.uuid(),
  view: z.enum(["seller", "store"]),
});

export const demoSlugInput = z.string().refine((slug) => demoKind(slug) === "copy");

/** How long access can be given for, in days. */
export const accessDays = [7, 14, 30, 90] as const;
export const defaultAccessDays = 14;
export const demoAccessInput = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter an email address.")),
  days: z.coerce.number().refine((days) => accessDays.some((choice) => choice === days), {
    error: "Choose how long.",
  }),
  /** Whether DEALER emails them the invitation too. */
  invite: z.boolean().default(false),
});

export type DemoAccessState = "active" | "expired" | "ended";

export function demoAccessState(
  access: { expiresAt: Date; endedAt: Date | null },
  now: Date,
): DemoAccessState {
  if (access.endedAt) return "ended";
  return access.expiresAt > now ? "active" : "expired";
}
