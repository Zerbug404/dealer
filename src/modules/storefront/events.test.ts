import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { products, productVariants } from "@/modules/catalog/schema";
import { addMember, admin, createBusiness, createUser } from "@/test/tenancy";
import { recordStorePage } from "./events";

async function activeProduct(businessId: string, status: "active" | "hidden" = "active") {
  const [row] = await admin()
    .insert(products)
    .values({ businessId, name: "Lamp", status })
    .returning({ id: products.id });
  await admin()
    .insert(productVariants)
    .values({ businessId, productId: row!.id, sku: `L-${row!.id.slice(0, 8)}`, retailPrice: 100 });
  return row!.id;
}

async function events(businessId: string) {
  return admin().execute<{ kind: string; product_id: string | null; session_id: string }>(
    sql`select kind, product_id, session_id from analytics_events
        where business_id = ${businessId} order by occurred_at, kind desc`,
  );
}

describe("recordStorePage", () => {
  it("counts one visit per session and each product view", async () => {
    const a = await createBusiness();
    const first = await activeProduct(a.businessId);
    const second = await activeProduct(a.businessId);
    const guest = (await createUser()).id;
    // Home, a category page, then two product pages, as a guest and as a signed-in buyer.
    for (const userId of [null, guest]) {
      const session = await recordStorePage({
        slug: a.slug,
        sessionId: null,
        productId: null,
        userId,
      });
      expect(session).toMatch(/^[0-9a-f-]{36}$/);
      expect(
        await recordStorePage({ slug: a.slug, sessionId: session, productId: null, userId }),
      ).toBe(session);
      for (const productId of [first, second]) {
        await recordStorePage({
          slug: a.slug.toUpperCase(),
          sessionId: session,
          productId,
          userId,
        });
      }
    }
    const rows = await events(a.businessId);
    expect(rows.filter((row) => row.kind === "visit")).toHaveLength(2);
    expect(
      rows
        .filter((row) => row.kind === "product_view")
        .map((row) => row.product_id)
        .sort(),
    ).toEqual([first, first, second, second].sort());
  });

  it("counts adds to cart only within a counted visit, for the store's own products", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const lamp = await activeProduct(a.businessId);
    const hidden = await activeProduct(a.businessId, "hidden");
    const other = await activeProduct(b.businessId);
    const add = (sessionId: string | null, productId: string) =>
      recordStorePage({ slug: a.slug, sessionId, productId, action: "add_to_cart", userId: null });
    // No visit yet: nothing is counted and no session is started.
    expect(await add(null, lamp)).toBeNull();
    const session = await recordStorePage({
      slug: a.slug,
      sessionId: null,
      productId: null,
      userId: null,
    });
    expect(await add(session, lamp)).toBe(session);
    expect(await add(session, hidden)).toBeNull();
    expect(await add(session, other)).toBeNull();
    const rows = await events(a.businessId);
    expect(rows.map((row) => [row.kind, row.product_id])).toEqual([
      ["visit", null],
      ["add_to_cart", lamp],
    ]);
    expect(await events(b.businessId)).toHaveLength(0);
    // Checkout opening is counted the same way, without a product.
    expect(
      await recordStorePage({
        slug: a.slug,
        sessionId: session,
        productId: null,
        action: "checkout_started",
        userId: null,
      }),
    ).toBe(session);
    expect((await events(a.businessId)).map((row) => row.kind)).toContain("checkout_started");
  });

  it("counts nothing for the store's own members", async () => {
    const a = await createBusiness();
    const staff = await addMember(a.businessId, "staff");
    for (const userId of [a.userId, staff]) {
      expect(
        await recordStorePage({ slug: a.slug, sessionId: null, productId: null, userId }),
      ).toBeNull();
    }
    expect(await events(a.businessId)).toHaveLength(0);
  });

  it("ignores unknown or suspended stores and another store's or hidden products", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const theirs = await activeProduct(b.businessId);
    const hidden = await activeProduct(a.businessId, "hidden");
    expect(
      await recordStorePage({
        slug: "no-such-store",
        sessionId: null,
        productId: null,
        userId: null,
      }),
    ).toBeNull();
    const session = await recordStorePage({
      slug: a.slug,
      sessionId: null,
      productId: null,
      userId: null,
    });
    for (const productId of [theirs, hidden]) {
      await recordStorePage({ slug: a.slug, sessionId: session, productId, userId: null });
    }
    expect((await events(a.businessId)).map((row) => row.kind)).toEqual(["visit"]);
    expect(await events(b.businessId)).toHaveLength(0);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(
      await recordStorePage({ slug: a.slug, sessionId: null, productId: null, userId: null }),
    ).toBeNull();
    // An existing session is not refreshed for a store that is no longer open.
    expect(
      await recordStorePage({ slug: a.slug, sessionId: session, productId: null, userId: null }),
    ).toBeNull();
    expect(
      await recordStorePage({
        slug: "no-such-store",
        sessionId: session,
        productId: null,
        userId: null,
      }),
    ).toBeNull();
    expect(await events(a.businessId)).toHaveLength(1);
  });
});
