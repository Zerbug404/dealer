"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logFailure } from "@/lib/log-failure";
import { withGuest } from "@/lib/tenancy";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { formatDateTime } from "@/lib/time";
import { maxTurnstileTokenLength, verifyTurnstile } from "@/lib/turnstile";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import type { AdminChangeResult } from "./actions";
import { maxBetaExport, readBetaExport } from "./beta-queries";
import {
  betaFields,
  betaPageTextInput,
  betaRegistrationInput,
  betaStatuses,
  betaStatusLabels,
  betaWantsLabels,
  parseBetaListQuery,
  type BetaField,
} from "./beta-rules";
import { asSuperAdmin, problem, type AdminRefusal } from "./super-admin";

export type BetaFormState = {
  registered?: true;
  errors?: Partial<Record<BetaField, string>>;
  formError?: string;
  values?: Partial<Record<BetaField, string>>;
};

/**
 * Registers a visitor for the beta. For anyone, so Cloudflare checks that it is a person and
 * the database limits how many arrive. Makes no account. The answer is the same for a number
 * that is already registered.
 */
export async function registerForBetaAction(formData: FormData): Promise<BetaFormState> {
  if (!(formData instanceof FormData)) return { formError: "Check the form." };
  const values = Object.fromEntries(
    betaFields.map((field) => [field, String(formData.get(field) ?? "").slice(0, 200)]),
  ) as Record<BetaField, string>;
  const parsed = betaRegistrationInput.safeParse(values);
  if (!parsed.success) {
    const errors: BetaFormState["errors"] = {};
    for (const issue of parsed.error.issues) errors[issue.path[0] as BetaField] ??= issue.message;
    return { errors, values };
  }
  const token = String(formData.get("check") ?? "").slice(0, maxTurnstileTokenLength + 1);
  const check = await verifyTurnstile(token || undefined, { action: "beta" });
  if (check !== "passed") {
    return { formError: "The security check did not finish. Try again.", values };
  }
  const { person, email, name, whatsapp, city, wants, businessType } = parsed.data;
  try {
    const outcome = await withGuest(async ({ tx }) => {
      const [row] = await tx.execute<{ outcome: "registered" | "closed" | "limited" }>(
        sql`select app.register_for_beta(${person}, ${name}, ${whatsapp}, ${city}, ${wants},
          ${businessType}, ${email}) as outcome`,
      );
      return row?.outcome;
    });
    if (outcome === "registered") return { registered: true };
    if (outcome === "closed") {
      return { formError: "Registration has just closed. Nothing was saved.", values };
    }
    if (outcome === "limited") {
      // Once a day: DEALER must hear that the form is turning people away.
      if (await hitRateLimit(rateLimitKey("beta-limit-alert-day"), rateLimits.betaLimitAlert)) {
        logFailure("Beta registration refused", new Error("The hourly limit is used up"));
      }
      return {
        formError: "Many people are registering right now. Try again in an hour.",
        values,
      };
    }
  } catch (error) {
    // No values: they are personal details.
    logFailure("registerForBetaAction failed", error);
  }
  return { formError: "Your registration was not saved. Try again.", values };
}

const words = {
  missing: "This registration was not found.",
  restricted: "Only a super admin can change registrations.",
};
const page = "/admin/registrations";

export async function setBetaStatusAction(input: {
  id: string;
  status: string;
}): Promise<AdminChangeResult> {
  const parsed = z.object({ id: z.uuid(), status: z.enum(betaStatuses) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: words.missing };
  const { id, status } = parsed.data;
  const result = await asSuperAdmin(words, async ({ tx }) => {
    const [row] = await tx.execute<{ outcome: "changed" | "unchanged" | "missing" }>(
      sql`select app.admin_set_beta_status(${id}, ${status}) as outcome`,
    );
    return row?.outcome;
  });
  if (!("value" in result)) return result;
  revalidatePath("/admin", "layout");
  if (result.value === "missing") return { ok: false, error: words.missing };
  return { ok: true, changed: result.value === "changed" };
}

/** Deletes a registration for good, such as when the person asks. */
export async function removeBetaRegistrationAction(input: {
  id: string;
}): Promise<AdminChangeResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: words.missing };
  const result = await asSuperAdmin(words, async ({ tx }) => {
    const [row] = await tx.execute<{ done: boolean }>(
      sql`select app.admin_remove_beta_registration(${parsed.data.id}) as done`,
    );
    return row?.done === true;
  });
  if (!("value" in result)) return result;
  revalidatePath("/admin", "layout");
  return { ok: true, changed: result.value };
}

export async function openBetaPageAction(open: boolean): Promise<AdminChangeResult> {
  const parsed = z.boolean().safeParse(open);
  if (!parsed.success) return problem(parsed.error);
  const result = await asSuperAdmin(words, async ({ tx }) => {
    await tx.execute(sql`select app.admin_open_beta_page(${parsed.data})`);
  });
  if (!("value" in result)) return result;
  revalidatePath(page);
  return { ok: true, changed: true };
}

export type BetaTextResult =
  { ok: true } | (AdminRefusal & { field?: keyof z.input<typeof betaPageTextInput> });

/** Saves the words of the page. An empty one goes back to the standard words. */
export async function saveBetaTextAction(
  input: z.input<typeof betaPageTextInput>,
): Promise<BetaTextResult> {
  const parsed = betaPageTextInput.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0] as keyof z.input<typeof betaPageTextInput>;
    return { ...problem(parsed.error), field };
  }
  const { heading, intro, thanks } = parsed.data;
  const result = await asSuperAdmin(words, async ({ tx }) => {
    await tx.execute(sql`select app.admin_write_beta_page(${heading}, ${intro}, ${thanks})`);
  });
  if (!("value" in result)) return result;
  revalidatePath(page);
  return { ok: true };
}

const headers = [
  "Registered",
  "Status",
  "Name",
  "Business",
  "WhatsApp",
  "Google email",
  "City",
  "Wants to",
  "Business type",
];

/** The registrations that match the list's address, as rows for a CSV file. */
export async function exportBetaRegistrationsAction(
  params: Record<string, string>,
): Promise<{ ok: true; headers: string[]; rows: string[][] } | AdminRefusal> {
  const query = parseBetaListQuery(z.record(z.string(), z.string()).catch({}).parse(params));
  const result = await asSuperAdmin(words, ({ tx }) => readBetaExport(tx, query));
  if (!("value" in result)) return result;
  if (result.value.length >= maxBetaExport) {
    return { ok: false, error: "Export fewer than 5,000 at a time. Filter the list first." };
  }
  return {
    ok: true,
    headers,
    rows: result.value.map((row) => [
      formatDateTime(row.createdAt, "Asia/Colombo"),
      betaStatusLabels[row.status],
      row.name,
      row.businessName,
      row.whatsapp,
      row.email ?? "",
      row.city,
      betaWantsLabels[row.wants],
      row.businessType ? businessTypeLabels[row.businessType] : "",
    ]),
  };
}
