import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { NotFoundError, recordStoreEvent, withBusiness, withStore } from "@/lib/tenancy";
import { analyticsEvents } from "@/modules/analytics/schema";
import { categories, products, productVariants } from "@/modules/catalog/schema";
import { addMember, admin, asMember, createBusiness, expectDatabaseError } from "@/test/tenancy";

type Store = Awaited<ReturnType<typeof createBusiness>>;

async function seedStore(store: Store) {
  const made = await admin()
    .insert(categories)
    .values([
      { businessId: store.businessId, name: "Cables", slug: "cables" },
      { businessId: store.businessId, name: "Empty", slug: "empty" },
      { businessId: store.businessId, name: "Only hidden", slug: "only-hidden" },
    ])
    .returning({ id: categories.id, name: categories.name });
  const category = (name: string) => made.find((row) => row.name === name)!.id;
  const items = await admin()
    .insert(products)
    .values([
      { businessId: store.businessId, name: "Shown", categoryId: category("Cables") },
      {
        businessId: store.businessId,
        name: "Hidden",
        status: "hidden",
        categoryId: category("Only hidden"),
      },
    ])
    .returning({ id: products.id, name: products.name });
  const shown = items.find((row) => row.name === "Shown")!.id;
  const hidden = items.find((row) => row.name === "Hidden")!.id;
  const variants = await admin()
    .insert(productVariants)
    .values([
      { businessId: store.businessId, productId: shown, sku: "SHOWN", retailPrice: 1_000 },
      { businessId: store.businessId, productId: hidden, sku: "HIDDEN", retailPrice: 2_000 },
    ])
    .returning({ id: productVariants.id, sku: productVariants.sku });
  const hiddenVariant = variants.find((row) => row.sku === "HIDDEN")!.id;
  return { shown, hidden, hiddenVariant };
}

async function visible(slug: string) {
  return withStore(slug, async ({ tx, storeId }) => {
    const values = async (query: ReturnType<typeof sql>) =>
      (await tx.execute<{ v: string }>(query)).map((row) => row.v).sort();
    return {
      storeId,
      businesses: await values(sql`select slug as v from businesses`),
      categories: await values(sql`select name as v from categories`),
      products: await values(sql`select name as v from products`),
      variants: await values(sql`select sku as v from product_variants`),
      memberships: await values(sql`select role as v from memberships`),
      users: await values(sql`select id::text as v from users`),
      invitations: await values(sql`select id::text as v from invitations`),
      importJobs: await values(sql`select id::text as v from import_jobs`),
      priceLists: await values(sql`select name as v from price_lists`),
      events: await values(sql`select id::text as v from analytics_events`),
    };
  });
}

const session = () => randomUUID();

async function eventsOf(businessId: string) {
  return admin()
    .select({ kind: analyticsEvents.kind, productId: analyticsEvents.productId })
    .from(analyticsEvents)
    .where(eq(analyticsEvents.businessId, businessId));
}

describe("withStore", () => {
  it("shows only categories with active products, active products and their variants", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seedStore(a);
    await seedStore(b);
    await recordStoreEvent(a.slug, { sessionId: session(), kind: "visit" });
    expect(await visible(a.slug)).toEqual({
      storeId: a.businessId,
      businesses: [],
      categories: ["Cables"],
      products: ["Shown"],
      variants: ["SHOWN"],
      memberships: [],
      users: [],
      invitations: [],
      importJobs: [],
      priceLists: [],
      events: [],
    });
  });

  it("finds nothing by guessing ids of hidden products or other stores", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const mine = await seedStore(a);
    const theirs = await seedStore(b);
    const found = await withStore(a.slug, async ({ tx }) => {
      const count = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).length;
      return [
        await count(sql`select 1 from products where id = ${mine.hidden}`),
        await count(sql`select 1 from product_variants where id = ${mine.hiddenVariant}`),
        await count(sql`select 1 from products where id = ${theirs.shown}`),
        await count(sql`select 1 from product_variants where product_id = ${theirs.shown}`),
      ];
    });
    expect(found).toEqual([0, 0, 0, 0]);
  });

  it("gives the store's public profile and nothing private", async () => {
    const a = await createBusiness();
    await admin().execute(
      sql`update businesses set legal_name = 'Private Ltd', settings = ${JSON.stringify({
        storefront: { accent: "teal" },
        billing: { bankAccount: "secret" },
      })}::jsonb where id = ${a.businessId}`,
    );
    const profile = await withStore(a.slug, async ({ tx }) => {
      const [row] = await tx.execute<Record<string, unknown>>(
        sql`select * from app.store_profile()`,
      );
      return row;
    });
    expect(Object.keys(profile!).sort()).toEqual([
      "address",
      "business_type",
      "city",
      "currency",
      "description",
      "id",
      "logo_path",
      "name",
      "slug",
      "storefront",
      "time_zone",
      "whatsapp",
    ]);
    expect(profile).toMatchObject({ id: a.businessId, storefront: { accent: "teal" } });
    expect(JSON.stringify(profile)).not.toContain("secret");
    expect(JSON.stringify(profile)).not.toContain("Private Ltd");
  });

  it("accepts the slug in any case and refuses unknown, malformed and suspended stores", async () => {
    const a = await createBusiness();
    expect((await visible(a.slug.toUpperCase())).storeId).toBe(a.businessId);
    for (const slug of ["no-such-store", "", "a b", "x' or '1'='1", "a".repeat(61), "-a", "a--b"]) {
      await expect(withStore(slug, async () => "ran")).rejects.toThrow(NotFoundError);
    }
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    await expect(withStore(a.slug, async () => "ran")).rejects.toThrow(NotFoundError);
    expect(await recordStoreEvent(a.slug, { sessionId: session(), kind: "visit" })).toBe(false);
  });

  it("hides a store that is suspended while a request reads it", async () => {
    const a = await createBusiness();
    await seedStore(a);
    const counts = await withStore(a.slug, async ({ tx }) => {
      const before = await tx.execute(sql`select 1 from products`);
      await admin().execute(
        sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
      );
      const after = await tx.execute(sql`select 1 from products`);
      return [before.length, after.length];
    });
    expect(counts).toEqual([1, 0]);
  });

  it("is read-only and cannot record events directly", async () => {
    const a = await createBusiness();
    const ids = await seedStore(a);
    await expectDatabaseError(
      withStore(a.slug, ({ tx }) =>
        tx.execute(sql`update products set name = 'X' where id = ${ids.shown}`),
      ),
      /read-only transaction/,
    );
    await expectDatabaseError(
      withStore(a.slug, ({ tx }) =>
        tx.execute(sql`select app.record_store_event(${session()}::uuid, 'visit', null)`),
      ),
      /read-only transaction/,
    );
  });

  it("never combines with the workspace context, even when the store id is forged", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seedStore(a);
    await seedStore(b);
    await recordStoreEvent(a.slug, { sessionId: session(), kind: "visit" });
    await recordStoreEvent(b.slug, { sessionId: session(), kind: "visit" });
    const seen = await asMember(a, async ({ tx }) => {
      await tx.execute(sql`select set_config('app.store_id', ${b.businessId}, true)`);
      const count = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).length;
      return {
        storeId: (
          await tx.execute<{ id: string | null }>(sql`select app.current_store_id() as id`)
        )[0]?.id,
        otherProducts: await count(sql`select 1 from products where business_id = ${b.businessId}`),
        otherCategories: await count(
          sql`select 1 from categories where business_id = ${b.businessId}`,
        ),
        profile: await count(sql`select 1 from app.store_profile()`),
        events: await count(sql`select 1 from analytics_events`),
      };
    });
    expect(seen).toEqual({
      storeId: null,
      otherProducts: 0,
      otherCategories: 0,
      profile: 0,
      events: 1,
    });
  });
});

describe("recordStoreEvent", () => {
  it("records visits and views of active products of the store only", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const mine = await seedStore(a);
    const theirs = await seedStore(b);
    const sessionId = session();
    expect(await recordStoreEvent(a.slug, { sessionId, kind: "visit" })).toBe(true);
    expect(
      await recordStoreEvent(a.slug, { sessionId, kind: "product_view", productId: mine.shown }),
    ).toBe(true);
    for (const productId of [mine.hidden, theirs.shown, randomUUID(), "nope"]) {
      expect(await recordStoreEvent(a.slug, { sessionId, kind: "product_view", productId })).toBe(
        false,
      );
    }
    expect(await recordStoreEvent(a.slug, { sessionId: "nope", kind: "visit" })).toBe(false);
    expect(await recordStoreEvent("no-such-store", { sessionId, kind: "visit" })).toBe(false);
    expect(await recordStoreEvent(a.slug, { sessionId, kind: "other" } as never)).toBe(false);
    expect((await eventsOf(a.businessId)).map((row) => row.kind).sort()).toEqual([
      "product_view",
      "visit",
    ]);
    expect(await eventsOf(b.businessId)).toEqual([]);
  });

  it("keeps view events when their product is deleted", async () => {
    const a = await createBusiness();
    const ids = await seedStore(a);
    await recordStoreEvent(a.slug, {
      sessionId: session(),
      kind: "product_view",
      productId: ids.shown,
    });
    await asMember(a, ({ tx }) => tx.delete(products).where(eq(products.id, ids.shown)));
    expect(await eventsOf(a.businessId)).toEqual([{ kind: "product_view", productId: null }]);
  });

  it("gives the app no direct way to write events", async () => {
    const a = await createBusiness();
    await recordStoreEvent(a.slug, { sessionId: session(), kind: "visit" });
    for (const statement of [
      sql`insert into analytics_events (business_id, session_id, kind) values (${a.businessId}, ${session()}, 'visit')`,
      sql`update analytics_events set kind = 'visit'`,
      sql`delete from analytics_events`,
    ]) {
      await expectDatabaseError(
        asMember(a, ({ tx }) => tx.execute(statement)),
        /permission denied/,
      );
    }
  });
});

describe("new columns", () => {
  it("lets owners change settings, and every member feature products", async () => {
    const a = await createBusiness();
    const ids = await seedStore(a);
    const staffId = await addMember(a.businessId, "staff");
    const settings = JSON.stringify({ storefront: { accent: "teal" } });
    const ownerRows = await asMember(a, ({ tx }) =>
      tx.execute(
        sql`update businesses set settings = ${settings}::jsonb where id = ${a.businessId} returning id`,
      ),
    );
    expect(ownerRows).toHaveLength(1);
    const staffRows = await withBusiness(a.businessId, staffId, ({ tx }) =>
      tx.execute(
        sql`update businesses set settings = '{}'::jsonb where id = ${a.businessId} returning id`,
      ),
    );
    expect(staffRows).toHaveLength(0);
    const featured = await withBusiness(a.businessId, staffId, ({ tx }) =>
      tx.execute(sql`update products set featured = true where id = ${ids.shown} returning id`),
    );
    expect(featured).toHaveLength(1);
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.execute(sql`update businesses set settings = '[]'::jsonb where id = ${a.businessId}`),
      ),
      /check constraint/,
    );
  });
});
