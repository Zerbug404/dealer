import { and, eq, sql } from "drizzle-orm";
import { NotFoundError, withBusiness, withUser } from "@/lib/tenancy";
import {
  isLogoPathFor,
  slugProblem,
  type BusinessDetailsInput,
  type BuyingBusinessInput,
  type CreateBusinessInput,
  type StartSellingInput,
} from "./rules";
import { businesses, users, type Role, type StoreState } from "./schema";
import {
  isBannerPath,
  maxStoreBanners,
  mergeBanners,
  readStorefrontSettings,
  type StoreBanner,
  type StoreBanners,
  type StorefrontSettingsInput,
} from "./settings";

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

/** DEALER has not invited the person's Google account to set up a store. */
export class NotInvitedError extends Error {
  constructor() {
    super("Setting up a store is by invitation.");
    this.name = "NotInvitedError";
  }
}

function databaseError(error: unknown): { code?: string; constraint_name?: string } {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return typeof cause === "object" && cause !== null ? cause : {};
}

/** The refusals of the functions that make a business, as errors the forms can explain. */
function refusal(error: unknown): unknown {
  const { code, constraint_name } = databaseError(error);
  if (code === "23505" && constraint_name === "businesses_slug_key") return new SlugTakenError();
  if (code === "DL001") return new BusinessLimitError();
  if (code === "DL004") return new NotInvitedError();
  return error;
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
 * `createBusinessInput`, which also refuses reserved addresses and bad numbers. Uses up the
 * person's seller invitation; the store starts closed (decision 0032).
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
    throw refusal(error);
  }
}

/** Whether DEALER invited the person's Google account to set up a store (decision 0032). */
export function maySetUpStore(userId: string): Promise<boolean> {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ may: boolean }>(sql`select app.may_set_up_store() as may`);
    return row?.may ?? false;
  });
}

/**
 * Creates a business that only buys, owned by the user. It has no store; its address is an
 * internal one, made by the database. `input` must come from `buyingBusinessInput`.
 */
export async function createBuyingBusiness(userId: string, input: BuyingBusinessInput) {
  try {
    return await withUser(userId, async ({ tx }) => {
      const [row] = await tx.execute<{ id: string; slug: string }>(
        sql`select id, slug from app.create_buying_business(${input.name}, ${input.city}, ${input.whatsapp})`,
      );
      return { businessId: row!.id, slug: row!.slug };
    });
  } catch (error) {
    throw refusal(error);
  }
}

/**
 * Gives a buying-only business a store, which starts closed, and uses up its owner's
 * invitation. Purchases and team stay. `input` must come from `startSellingInput`.
 */
export async function startSelling(businessId: string, userId: string, input: StartSellingInput) {
  try {
    await withBusiness(
      businessId,
      userId,
      ({ tx }) => tx.execute(sql`select app.start_selling(${input.slug}, ${input.businessType})`),
      { requireRole: "owner" },
    );
  } catch (error) {
    throw refusal(error);
  }
}

export type MyBusiness = {
  id: string;
  slug: string;
  name: string;
  role: Role;
  status: "active" | "suspended";
  storeState: StoreState;
  /** One of the person's demo businesses (decision 0045). */
  demo: boolean;
};

/** The businesses the user belongs to, by name; their demos last. */
export function listMyBusinesses(userId: string): Promise<MyBusiness[]> {
  return withUser(userId, async ({ tx }) => {
    const rows = await tx.execute<MyBusiness>(
      sql`select id, slug, name, role, status, store_state as "storeState", demo from app.my_businesses()`,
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

/**
 * Saves the business details. Owners only: staff get ForbiddenError, others NotFoundError.
 * Returns the name before the change, and the store's state.
 */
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
      const [before] = await tx
        .select({ name: businesses.name, storeState: businesses.storeState })
        .from(businesses)
        .where(and(eq(businesses.id, businessId), eq(businesses.status, "active")))
        .for("update");
      if (!before) throw new NotFoundError();
      await tx.update(businesses).set(input).where(eq(businesses.id, businessId));
      return before;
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
    const stored = row?.storefront;
    return {
      settings: readStorefrontSettings(stored ?? null),
      // The switch for pricing requests alone says nothing about the design (setAskForPricing).
      saved: typeof stored === "object" && stored !== null && "accent" in stored,
    };
  });
}

/** Saves the storefront settings, leaving other settings untouched. Owners of active businesses only. */
export function updateStorefrontSettings(
  businessId: string,
  userId: string,
  input: StorefrontSettingsInput,
) {
  return changeStorefront(businessId, userId, (current) => ({
    accent: input.accent,
    announcement: input.announcement,
    sections: input.sections,
    banners: mergeBanners(current.banners, input.banners),
    askForPricing: current.askForPricing,
  }));
}

/**
 * Turns the invitation to ask for business pricing on or off and touches no other setting, so a
 * store that never saved its design still reads as such. Owners of active businesses only.
 */
export function setAskForPricing(businessId: string, userId: string, on: boolean) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx
        .update(businesses)
        .set({
          settings: sql`jsonb_set(${businesses.settings}, '{storefront}',
            coalesce(${businesses.settings} -> 'storefront', '{}'::jsonb)
              || jsonb_build_object('askForPricing', ${on}::boolean), true)`,
        })
        .where(and(eq(businesses.id, businessId), eq(businesses.status, "active")))
        .returning({ id: businesses.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}

/** Thrown when a business already has the most banners allowed. */
export class TooManyBannersError extends Error {
  constructor() {
    super(`A store can have up to ${maxStoreBanners} banners.`);
    this.name = "TooManyBannersError";
  }
}

/**
 * Reads the stored storefront settings with the business row locked, applies
 * `change` and stores the result. Owners of active businesses only.
 */
function changeStorefront(
  businessId: string,
  userId: string,
  change: (current: ReturnType<typeof readStorefrontSettings>) => object,
) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const [row] = await tx.execute<{ storefront: unknown }>(
        sql`select settings -> 'storefront' as storefront from businesses
            where id = ${businessId} and status = 'active' for update`,
      );
      if (!row) throw new NotFoundError();
      const next = change(readStorefrontSettings(row.storefront));
      await tx
        .update(businesses)
        .set({
          settings: sql`jsonb_set(${businesses.settings}, '{storefront}', ${JSON.stringify(next)}::jsonb, true)`,
        })
        .where(eq(businesses.id, businessId));
      return next;
    },
    { requireRole: "owner" },
  );
}

/** Adds an uploaded banner file as the last slide. It waits for the page to be saved. */
export async function addStoreBanner(
  businessId: string,
  userId: string,
  path: string,
): Promise<StoreBanners> {
  if (!isBannerPath(businessId, path)) throw new NotFoundError();
  let banners: StoreBanners = { enabled: false, slides: [] };
  await changeStorefront(businessId, userId, (current) => {
    if (current.banners.slides.length >= maxStoreBanners) throw new TooManyBannersError();
    banners = {
      ...current.banners,
      slides: [
        ...current.banners.slides,
        {
          path,
          phonePath: "",
          alt: "",
          link: "",
          label: "",
          waiting: true,
        },
      ],
    };
    return { ...current, banners };
  });
  return banners;
}

/** Removes one slide. Returns the banners left and the removed slide; the caller deletes its files. */
export async function removeStoreBanner(
  businessId: string,
  userId: string,
  path: string,
): Promise<{ banners: StoreBanners; removed: StoreBanner }> {
  if (!isBannerPath(businessId, path)) throw new NotFoundError();
  let banners: StoreBanners = { enabled: false, slides: [] };
  let removed: StoreBanner | undefined;
  await changeStorefront(businessId, userId, (current) => {
    removed = current.banners.slides.find((slide) => slide.path === path);
    if (!removed) throw new NotFoundError();
    banners = {
      ...current.banners,
      slides: current.banners.slides.filter((slide) => slide.path !== path),
    };
    return { ...current, banners };
  });
  return { banners, removed: removed! };
}

/**
 * Deletes those of the banners at `paths` that still wait for a save, for "Undo
 * changes". One that was saved meanwhile, in another tab, is what buyers see: it stays.
 * Returns the banners left and the removed slides; the caller deletes their files.
 */
export async function discardWaitingBanners(
  businessId: string,
  userId: string,
  paths: string[],
): Promise<{ banners: StoreBanners; removed: StoreBanner[] }> {
  let banners: StoreBanners = { enabled: false, slides: [] };
  let removed: StoreBanner[] = [];
  await changeStorefront(businessId, userId, (current) => {
    removed = current.banners.slides.filter((slide) => slide.waiting && paths.includes(slide.path));
    banners = {
      ...current.banners,
      slides: current.banners.slides.filter((slide) => !removed.includes(slide)),
    };
    return { ...current, banners };
  });
  return { banners, removed };
}

/**
 * Sets or clears (`phonePath` empty) the phone picture of one slide. Returns the
 * banners and the phone picture it replaced, if any; the caller deletes that file.
 */
export async function setStoreBannerPhone(
  businessId: string,
  userId: string,
  path: string,
  phonePath: string,
): Promise<{ banners: StoreBanners; replaced: string }> {
  if (!isBannerPath(businessId, path)) throw new NotFoundError();
  if (phonePath && (!isBannerPath(businessId, phonePath) || phonePath === path)) {
    throw new NotFoundError();
  }
  let banners: StoreBanners = { enabled: false, slides: [] };
  let replaced = "";
  await changeStorefront(businessId, userId, (current) => {
    const slide = current.banners.slides.find((item) => item.path === path);
    if (!slide) throw new NotFoundError();
    replaced = slide.phonePath;
    banners = {
      ...current.banners,
      slides: current.banners.slides.map((item) =>
        item.path === path ? { ...item, phonePath } : item,
      ),
    };
    return { ...current, banners };
  });
  return { banners, replaced };
}

/** Sections of businesses.settings that other modules own the shape of. */
export type SettingsSection = "checkout" | "billing" | "notifications" | "tradeNotifications";

/**
 * One settings section as stored (unparsed; its owning module reads it with
 * defaults), the business name, and whether the section was ever saved. Members.
 */
export function getSettingsSection(businessId: string, userId: string, section: SettingsSection) {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx.execute<{ value: unknown; name: string }>(
      sql`select settings -> ${section}::text as value, name from businesses where id = ${businessId}`,
    );
    if (!row) throw new NotFoundError();
    return { value: row.value ?? null, saved: row.value != null, businessName: row.name };
  });
}

/**
 * Replaces one settings section, leaving the others untouched, with the business
 * row locked. Owners of active businesses only; `value` is already validated by
 * the module that owns the section.
 */
export function saveSettingsSection(
  businessId: string,
  userId: string,
  section: SettingsSection,
  value: object,
) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const updated = await tx.execute(
        sql`update businesses
            set settings = jsonb_set(settings, array[${section}::text], ${JSON.stringify(value)}::jsonb, true)
            where id = ${businessId} and status = 'active' returning id`,
      );
      if (updated.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}
