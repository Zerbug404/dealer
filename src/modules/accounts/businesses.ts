import { and, eq, sql } from "drizzle-orm";
import { NotFoundError, withBusiness, withUser } from "@/lib/tenancy";
import {
  isLogoPathFor,
  slugProblem,
  type BusinessDetailsInput,
  type CreateBusinessInput,
} from "./rules";
import { businesses, users, type Role } from "./schema";
import { readStorefrontSettings, type StorefrontSettingsInput } from "./settings";

/** Another business already uses the store address. */
export class SlugTakenError extends Error {
  constructor() {
    super("This store link is taken.");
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

/** The signed-in person's own name and picture. */
export function getMyProfile(userId: string) {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx
      .select({ name: users.name, email: users.email, avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.id, userId));
    return row ?? null;
  });
}

/** Details of a business the user belongs to. Throws NotFoundError for anyone else. */
export function getBusinessDetails(businessId: string, userId: string) {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        name: businesses.name,
        slug: businesses.slug,
        businessType: businesses.businessType,
        city: businesses.city,
        whatsapp: businesses.whatsapp,
        timeZone: businesses.timeZone,
        legalName: businesses.legalName,
        address: businesses.address,
        description: businesses.description,
        logoPath: businesses.logoPath,
      })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    return row!;
  });
}

/** Saves the business details. Owners only: staff get ForbiddenError, others NotFoundError. */
export function updateBusinessDetails(
  businessId: string,
  userId: string,
  input: BusinessDetailsInput,
) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // A suspended business cannot be edited.
      const updated = await tx
        .update(businesses)
        .set(input)
        .where(and(eq(businesses.id, businessId), eq(businesses.status, "active")))
        .returning({ id: businesses.id });
      if (updated.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}

/**
 * Points the business at a new logo file (or none) and returns the previous file's
 * path, so the caller can delete it. Owners of active businesses only. The path
 * must be inside the business's own folder.
 */
export function setBusinessLogo(businessId: string, userId: string, path: string | null) {
  if (path !== null && !isLogoPathFor(businessId, path)) {
    throw new Error("Logo path is outside the business folder");
  }
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const [current] = await tx
        .select({ logoPath: businesses.logoPath })
        .from(businesses)
        .where(and(eq(businesses.id, businessId), eq(businesses.status, "active")))
        .for("update");
      if (!current) throw new NotFoundError();
      await tx.update(businesses).set({ logoPath: path }).where(eq(businesses.id, businessId));
      return current.logoPath;
    },
    { requireRole: "owner" },
  );
}

/** The storefront settings as stored (with defaults), and whether the owner has ever saved them. */
export function getStorefrontSettings(businessId: string, userId: string) {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({ storefront: sql<unknown>`${businesses.settings} -> 'storefront'` })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    return {
      settings: readStorefrontSettings(row?.storefront ?? null),
      saved: row?.storefront !== null && row?.storefront !== undefined,
    };
  });
}

/** Saves the storefront settings, leaving other settings untouched. Owners of active businesses only. */
export function updateStorefrontSettings(
  businessId: string,
  userId: string,
  input: StorefrontSettingsInput,
) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const updated = await tx
        .update(businesses)
        .set({
          settings: sql`jsonb_set(${businesses.settings}, '{storefront}', ${JSON.stringify(input)}::jsonb, true)`,
        })
        .where(and(eq(businesses.id, businessId), eq(businesses.status, "active")))
        .returning({ id: businesses.id });
      if (updated.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}
