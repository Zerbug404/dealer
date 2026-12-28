import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { reservedSlugs } from "@/lib/reserved-slugs";
import { ForbiddenError, NotFoundError, withBusiness, withUser } from "@/lib/tenancy";
import { businesses, memberships } from "@/modules/accounts/schema";
import { priceLists } from "@/modules/pricing/schema";
import {
  addMember,
  admin,
  asGuest,
  createBusiness as createTestBusiness,
  createUser,
  expectDatabaseError,
  inviteSeller,
} from "@/test/tenancy";
import {
  BusinessLimitError,
  createBusiness,
  getBusinessDetails,
  getMyProfile,
  isSlugAvailable,
  NotInvitedError,
  listMyBusinesses,
  SlugTakenError,
  updateBusinessDetails,
} from "./businesses";
import { businessDetailsInput, createBusinessInput } from "./rules";

function input(slug = `shop-${randomUUID().slice(0, 8)}`) {
  return createBusinessInput.parse({
    name: "Perera Traders",
    slug,
    whatsapp: "077 123 4567",
    businessType: "importer",
    city: "Colombo",
  });
}

/** A person DEALER has invited to set up one store. */
async function invitedUser() {
  const user = await createUser();
  await inviteSeller(user.id);
  return user;
}

const addBuyingBusiness = (userId: string) =>
  withUser(userId, ({ tx }) =>
    tx.execute(sql`select * from app.create_buying_business('Shop', 'Kandy', '+94771234567')`),
  );

describe("createBusiness", () => {
  it("creates the business, the owner membership and the Retail price list", async () => {
    const user = await invitedUser();
    const { businessId, slug } = await createBusiness(user.id, input());

    const [business] = await admin().select().from(businesses).where(eq(businesses.id, businessId));
    expect(business).toMatchObject({
      slug,
      name: "Perera Traders",
      businessType: "importer",
      city: "Colombo",
      whatsapp: "+94771234567",
      currency: "LKR",
      status: "active",
    });
    const members = await admin()
      .select()
      .from(memberships)
      .where(eq(memberships.businessId, businessId));
    expect(members.map(({ userId, role }) => ({ userId, role }))).toEqual([
      { userId: user.id, role: "owner" },
    ]);
    const lists = await admin()
      .select()
      .from(priceLists)
      .where(eq(priceLists.businessId, businessId));
    expect(lists.map(({ name, label, isRetail }) => ({ name, label, isRetail }))).toEqual([
      { name: "Retail", label: "Retail", isRetail: true },
    ]);
  });

  it("lets the new owner work in the business straight away", async () => {
    const user = await invitedUser();
    const { businessId } = await createBusiness(user.id, input());
    const role = await withBusiness(businessId, user.id, async ({ role }) => role);
    expect(role).toBe("owner");
  });

  it("refuses a store address that is taken, and creates nothing", async () => {
    const first = await invitedUser();
    const second = await invitedUser();
    const { slug } = await createBusiness(first.id, input());
    await expect(createBusiness(second.id, input(slug))).rejects.toBeInstanceOf(SlugTakenError);
    const owned = await admin().select().from(memberships).where(eq(memberships.userId, second.id));
    expect(owned).toEqual([]);
  });

  it("allows at most 10 owned businesses per person", async () => {
    const user = await invitedUser();
    for (let i = 0; i < 10; i++) await addBuyingBusiness(user.id);
    await expect(createBusiness(user.id, input())).rejects.toBeInstanceOf(BusinessLimitError);
  });

  it("refuses a user id that has not signed in", async () => {
    await expect(createBusiness(randomUUID(), input())).rejects.toBeInstanceOf(NotInvitedError);
    await expectDatabaseError(addBuyingBusiness(randomUUID()), /no_user/);
  });

  it("cannot be called without a user", async () => {
    await expectDatabaseError(
      asGuest((tx) =>
        tx.execute(
          sql`select app.create_business('no-user-shop', 'Shop', 'other', 'Kandy', '+94771234567')`,
        ),
      ),
      /no_user/,
    );
  });

  it("refuses reserved addresses and bad numbers in the database too", async () => {
    const user = await invitedUser();
    const call = (slug: string, whatsapp: string) =>
      withUser(user.id, ({ tx }) =>
        tx.execute(sql`select app.create_business(${slug}, 'Shop', 'other', 'Kandy', ${whatsapp})`),
      );
    await expectDatabaseError(call("admin", "+94771234567"), /slug_reserved/);
    await expectDatabaseError(call("dealer-official", "+94771234567"), /slug_reserved/);
    await expectDatabaseError(call(`ok-${randomUUID().slice(0, 8)}`, ""), /invalid_whatsapp/);
    await expectDatabaseError(
      call(`ok-${randomUUID().slice(0, 8)}`, "0771234567"),
      /invalid_whatsapp/,
    );
  });

  it("keeps the limit when requests arrive at the same time", async () => {
    const user = await createUser();
    const results = await Promise.allSettled(
      Array.from({ length: 11 }, () => addBuyingBusiness(user.id)),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(10);
    const rejected = results.find((result) => result.status === "rejected")!;
    await expectDatabaseError(Promise.reject(rejected.reason), /business_limit/);
  });

  it("gives a taken address to only one of two requests at the same time", async () => {
    const [first, second] = [await invitedUser(), await invitedUser()];
    const slug = `race-${randomUUID().slice(0, 8)}`;
    const results = await Promise.allSettled([
      createBusiness(first.id, input(slug)),
      createBusiness(second.id, input(slug)),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")?.reason).toBeInstanceOf(
      SlugTakenError,
    );
    const [count] = await admin().execute<{ n: number }>(
      sql`select count(*)::int as n from memberships m join businesses b on b.id = m.business_id
          where b.slug = ${slug}`,
    );
    expect(count?.n).toBe(1);
  });

  it("the app cannot create businesses or members without the function", async () => {
    const user = await createUser();
    await expectDatabaseError(
      withUser(user.id, ({ tx }) =>
        tx.insert(businesses).values({ slug: "direct-shop", name: "Shop", businessType: "other" }),
      ),
      /permission denied/,
    );
  });

  it("its functions are closed to the Supabase API roles and pin their search path", async () => {
    for (const fn of [
      "app.create_business(text, text, text, text, text)",
      "app.slug_available(text)",
    ]) {
      const [row] = await admin().execute<{ anon: boolean; authenticated: boolean; app: boolean }>(
        sql`select has_function_privilege('anon', ${fn}, 'execute') as anon,
                   has_function_privilege('authenticated', ${fn}, 'execute') as authenticated,
                   has_function_privilege('dealer_app', ${fn}, 'execute') as app`,
      );
      expect(row).toEqual({ anon: false, authenticated: false, app: true });
      const [config] = await admin().execute<{ proconfig: string[] }>(
        sql`select proconfig from pg_proc where oid = ${fn}::regprocedure`,
      );
      expect(config?.proconfig).toContain('search_path=""');
    }
  });

  it("uses the same reserved addresses as the form", async () => {
    const rows = await admin().execute<{ slug: string }>(sql`select slug from app.reserved_slugs`);
    expect(rows.map((row) => row.slug).sort()).toEqual([...reservedSlugs].sort());
  });
});

describe("isSlugAvailable", () => {
  it("reports whether any business uses the address", async () => {
    const user = await createUser();
    const other = await createTestBusiness();
    expect(await isSlugAvailable(user.id, other.slug)).toBe(false);
    expect(await isSlugAvailable(user.id, `free-${randomUUID().slice(0, 8)}`)).toBe(true);
  });

  it("reports reserved and invalid addresses as unavailable", async () => {
    const user = await createUser();
    expect(await isSlugAvailable(user.id, "admin")).toBe(false);
    expect(await isSlugAvailable(user.id, "dealer-shop")).toBe(false);
    expect(await isSlugAvailable(user.id, "No Spaces")).toBe(false);
  });
});

describe("whatsapp", () => {
  it("is stored only in international form", async () => {
    const a = await createTestBusiness();
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx
          .update(businesses)
          .set({ whatsapp: "0771234567" })
          .where(eq(businesses.id, a.businessId)),
      ),
      /businesses_whatsapp_format/,
    );
  });
});

describe("listMyBusinesses", () => {
  it("lists only the businesses the person belongs to, with their role", async () => {
    const user = await invitedUser();
    const owned = await createBusiness(user.id, input());
    const other = await createTestBusiness({ name: "Other business" });
    const staffOf = await createTestBusiness({ name: "Staff business" });
    await admin().execute(
      sql`insert into memberships (business_id, user_id, role) values (${staffOf.businessId}, ${user.id}, 'staff')`,
    );

    const list = await listMyBusinesses(user.id);
    expect(
      list.map(({ id, role }) => ({ id, role })).sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(
      [
        { id: owned.businessId, role: "owner" },
        { id: staffOf.businessId, role: "staff" },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(list.some(({ id }) => id === other.businessId)).toBe(false);
  });

  it("is empty for a person with no business and without a user", async () => {
    const user = await createUser();
    expect(await listMyBusinesses(user.id)).toEqual([]);
    const rows = await asGuest((tx) => tx.execute(sql`select * from app.my_businesses()`));
    expect([...rows]).toEqual([]);
  });

  it("is closed to the Supabase API roles and pins its search path", async () => {
    const [row] = await admin().execute<{ anon: boolean; authenticated: boolean }>(
      sql`select has_function_privilege('anon', 'app.my_businesses()', 'execute') as anon,
                 has_function_privilege('authenticated', 'app.my_businesses()', 'execute') as authenticated`,
    );
    expect(row).toEqual({ anon: false, authenticated: false });
    const [config] = await admin().execute<{ proconfig: string[] }>(
      sql`select proconfig from pg_proc where oid = 'app.my_businesses()'::regprocedure`,
    );
    expect(config?.proconfig).toContain('search_path=""');
  });
});

describe("getMyProfile", () => {
  it("returns only the person's own name and email", async () => {
    const user = await createUser("Nimal Perera");
    expect(await getMyProfile(user.id)).toMatchObject({ name: "Nimal Perera" });
    expect(await getMyProfile(randomUUID())).toBeNull();
  });
});

describe("getBusinessDetails", () => {
  it("returns the business for a member and not found for anyone else", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    expect(await getBusinessDetails(a.businessId, a.userId)).toMatchObject({ name: "Business A" });
    await expect(getBusinessDetails(b.businessId, a.userId)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("updateBusinessDetails", () => {
  const details = businessDetailsInput.parse({
    name: "Perera Traders",
    legalName: "Perera Traders (Pvt) Ltd",
    businessType: "wholesaler",
    city: "Galle",
    address: "12 Main Street",
    whatsapp: "077 123 4567",
    description: "",
  });

  it("lets an owner save the details", async () => {
    const a = await createTestBusiness();
    await updateBusinessDetails(a.businessId, a.userId, details);
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row).toMatchObject({
      legalName: "Perera Traders (Pvt) Ltd",
      city: "Galle",
      whatsapp: "+94771234567",
      description: null,
    });
  });

  it("refuses staff and people from other businesses", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    await expect(updateBusinessDetails(a.businessId, staff, details)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(updateBusinessDetails(a.businessId, b.userId, details)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row?.name).toBe("Business A");
  });

  it("refuses a suspended business", async () => {
    const a = await createTestBusiness();
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    await expect(updateBusinessDetails(a.businessId, a.userId, details)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
