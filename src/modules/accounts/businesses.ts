import { sql } from "drizzle-orm";
import { withUser } from "@/lib/tenancy";
import { slugProblem, type CreateBusinessInput } from "./rules";
import type { Role } from "./schema";

/** Another business already uses the store address. */
export class SlugTakenError extends Error {
  constructor() {
    super("This store address is taken.");
    this.name = "SlugTakenError";
  }
}

/** The person already owns the most businesses allowed. */
export class BusinessLimitError extends Error {
  constructor() {
    super("You can own up to 10 businesses.");
    this.name = "BusinessLimitError";
  }
}

function databaseError(error: unknown): { code?: string; constraint_name?: string } {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return typeof cause === "object" && cause !== null ? cause : {};
}

/** Whether the store address is valid, not reserved and not used by any business. */
export async function isSlugAvailable(userId: string, slug: string): Promise<boolean> {
  if (slugProblem(slug)) return false;
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ available: boolean }>(
      sql`select app.slug_available(${slug}) as available`,
    );
    return row?.available ?? false;
  });
}

/**
 * Creates a business owned by the user, with its Retail price list
 * (app.create_business does all of it in one call). `input` must come from
 * `createBusinessInput`, which also refuses reserved addresses and bad numbers.
 */
export async function createBusiness(userId: string, input: CreateBusinessInput) {
  try {
    return await withUser(userId, async ({ tx }) => {
      const [row] = await tx.execute<{ id: string }>(
        sql`select app.create_business(${input.slug}, ${input.name}, ${input.businessType},
              ${input.city}, ${input.whatsapp}) as id`,
      );
      return { businessId: row!.id, slug: input.slug };
    });
  } catch (error) {
    const { code, constraint_name } = databaseError(error);
    if (code === "23505" && constraint_name === "businesses_slug_key") throw new SlugTakenError();
    if (code === "DL001") throw new BusinessLimitError();
    throw error;
  }
}

export type MyBusiness = {
  id: string;
  slug: string;
  name: string;
  role: Role;
  status: "active" | "suspended";
};

/** The businesses the user belongs to, by name. */
export function listMyBusinesses(userId: string): Promise<MyBusiness[]> {
  return withUser(userId, async ({ tx }) => {
    const rows = await tx.execute<MyBusiness>(
      sql`select id, slug, name, role, status from app.my_businesses()`,
    );
    return [...rows];
  });
}
