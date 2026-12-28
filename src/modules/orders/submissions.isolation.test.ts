import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withBusiness, withGuest } from "@/lib/tenancy";
import { priceLists } from "@/modules/pricing/schema";
import { admin, createBusiness, createUser, expectDatabaseError } from "@/test/tenancy";
import { findSubmission, InvalidOrderError, submitOrder, type OrderDetails } from "./submit";

// A checkout sent again (migration 0028, decision 0028): the same submission id at the same
// store gives back the first order and never saves a second; it tells nothing to another
// person, at another store or after 24 hours (docs/rules/tenancy.md, rule 6).

const details: OrderDetails = {
  name: "Nimal Perera",
  phone: "94771234567",
  shopName: "",
  method: "pickup",
  address: "",
  note: "",
};

async function store() {
  const seller = await createBusiness({ name: "Lanka Lighting" });
  await admin()
    .insert(priceLists)
    .values({ businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true });
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${productId}, ${seller.businessId}, 'Lamp')`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
      values (${variantId}, ${seller.businessId}, ${productId}, 'LAMP', 100000)`);
  return { ...seller, productId, lines: [{ variantId, quantity: 2 }] };
}

type Store = Awaited<ReturnType<typeof store>>;
type Extra = Partial<Parameters<typeof submitOrder>[0]>;

const send = (s: Store, submissionId: string | null, extra: Extra = {}) =>
  submitOrder({
    userId: null,
    buyerBusinessId: null,
    storeSlug: s.slug,
    sessionId: randomUUID(),
    lines: s.lines,
    details,
    expectedTotal: 200000,
    submissionId,
    ...extra,
  });

const find = (
  s: Store,
  submissionId: string,
  extra: Partial<Parameters<typeof findSubmission>[0]> = {},
) =>
  findSubmission({
    userId: null,
    storeSlug: s.slug,
    submissionId,
    buyerBusinessId: null,
    lines: s.lines,
    details,
    ...extra,
  });

async function counts(businessId: string) {
  const [row] = await admin().execute<Record<string, number>>(sql`select
    (select count(*)::int from orders where business_id = ${businessId}) as orders,
    (select count(*)::int from order_activity where business_id = ${businessId}) as activity,
    (select count(*)::int from analytics_events
      where business_id = ${businessId} and kind = 'order_submitted') as events,
    (select next_order_no::int from businesses where id = ${businessId}) as next`);
  return row;
}
const oneOrder = { orders: 1, activity: 1, events: 1, next: 2 };

describe("sending a checkout again", () => {
  it("gives back the first order, also after a price change and a hidden product", async () => {
    const s = await store();
    const id = randomUUID();
    const first = await send(s, id);
    expect(first).toMatchObject({ outcome: "created", number: 1, lines: 1, total: 200000 });
    await admin().execute(sql`update product_variants set retail_price = 5
      where business_id = ${s.businessId}`);
    await admin().execute(sql`update products set status = 'hidden' where id = ${s.productId}`);
    const saved = { ...first, outcome: "saved", same: true };
    expect(await send(s, id)).toEqual(saved);
    expect(await find(s, id)).toEqual(saved);
    expect(await counts(s.businessId)).toEqual(oneOrder);
  });

  it("saves one order when 20 sends arrive at once", async () => {
    const s = await store();
    const id = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, () => send(s, id)));
    expect(results.filter((result) => result.outcome === "created")).toHaveLength(1);
    expect(results.filter((result) => result.outcome === "saved")).toHaveLength(19);
    expect(await counts(s.businessId)).toEqual(oneOrder);
  });

  it("saves a second order for a new id, or without one, whatever is in it", async () => {
    const s = await store();
    for (const id of [randomUUID(), randomUUID(), null, null]) {
      expect(await send(s, id)).toMatchObject({ outcome: "created" });
    }
    expect(await counts(s.businessId)).toMatchObject({ orders: 4, next: 5 });
  });

  it("leaves the id free when nothing was saved", async () => {
    const s = await store();
    const id = randomUUID();
    expect(await send(s, id, { expectedTotal: 1 })).toEqual({ outcome: "changed" });
    expect(await find(s, id)).toEqual({ outcome: "none" });
    expect(await send(s, id)).toMatchObject({ outcome: "created", number: 1 });
  });

  it("does not count repeats against the session's limit", async () => {
    const s = await store();
    const id = randomUUID();
    const sessionId = randomUUID();
    await send(s, id, { sessionId });
    for (let count = 0; count < 12; count += 1) {
      expect(await send(s, id, { sessionId })).toMatchObject({ outcome: "saved" });
    }
  });

  it("says when the order does not hold what is asked about", async () => {
    const s = await store();
    const id = randomUUID();
    const delivery = { ...details, method: "delivery" as const, address: "12 Main Street" };
    await admin().execute(sql`update businesses
      set settings = '{"checkout": {"delivery": true}}' where id = ${s.businessId}`);
    // Spaces around a value are dropped when the order is saved, so they are no change.
    await send(s, id, { details: { ...delivery, note: " Ring the bell " } });
    const asked = { ...delivery, note: "Ring the bell" };
    const line = s.lines[0]!;
    const buyer = await createBusiness({ name: "Kandy Traders" });
    for (const [same, change] of [
      [true, { details: asked }],
      [true, { details: null }],
      [true, { details: asked, lines: [{ ...line, variantId: line.variantId.toUpperCase() }] }],
      [false, { details: { ...asked, note: "" } }],
      [false, { details: { ...asked, phone: "94770000000" } }],
      [false, { details: { ...asked, method: "pickup" as const } }],
      [false, { details: null, lines: [{ ...line, quantity: 3 }] }],
      [false, { details: null, lines: [line, { variantId: randomUUID(), quantity: 1 }] }],
      [false, { details: null, lines: [{ variantId: randomUUID(), quantity: 2 }] }],
      [false, { details: null, buyerBusinessId: buyer.businessId }],
    ] as const) {
      expect(await find(s, id, change)).toMatchObject({ outcome: "saved", number: 1, same });
    }
    expect(await send(s, id, { details })).toMatchObject({ outcome: "saved", same: false });
    expect(await counts(s.businessId)).toEqual(oneOrder);
  });
});

describe("a submission id", () => {
  it("means nothing at another store", async () => {
    const [a, b] = [await store(), await store()];
    const id = randomUUID();
    await send(a, id);
    expect(await find(b, id)).toEqual({ outcome: "none" });
    expect(await send(b, id)).toMatchObject({ outcome: "created", number: 1 });
    expect(await counts(a.businessId)).toEqual(oneOrder);
    expect(await counts(b.businessId)).toEqual(oneOrder);
  });

  it("gives a signed-in person's order only to them", async () => {
    const s = await store();
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const other = await createUser();
    const own = randomUUID();
    const business = randomUUID();
    const userId = buyer.userId;
    const buyerBusinessId = buyer.businessId;
    await send(s, own, { userId });
    await send(s, business, { userId, buyerBusinessId });
    for (const id of [own, business]) {
      for (const someone of [null, other.id, s.userId]) {
        expect(await find(s, id, { userId: someone })).toEqual({ outcome: "used" });
        expect(await send(s, id, { userId: someone })).toEqual({ outcome: "used" });
      }
    }
    expect(await find(s, own, { userId })).toMatchObject({ outcome: "saved", same: true });
    expect(await find(s, business, { userId, buyerBusinessId })).toMatchObject({
      outcome: "saved",
      same: true,
    });
    // A guest who signs in afterwards still finds the order.
    const guest = randomUUID();
    await send(s, guest);
    expect(await find(s, guest, { userId })).toMatchObject({ outcome: "saved" });
  });

  it("gives nothing after 24 hours, for a deleted customer or at a suspended store", async () => {
    const s = await store();
    const [old, deleted, last] = [randomUUID(), randomUUID(), randomUUID()];
    await send(s, old);
    await admin().execute(sql`update orders set submitted_at = now() - interval '24 hours 1 second'
      where business_id = ${s.businessId}`);
    expect(await find(s, old)).toEqual({ outcome: "used" });
    expect(await send(s, old)).toEqual({ outcome: "used" });

    await send(s, deleted, { details: { ...details, phone: "94770000001" } });
    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`select app.delete_guest_order_details('94770000001')`),
    );
    expect(await find(s, deleted)).toEqual({ outcome: "used" });

    await send(s, last);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${s.businessId}`,
    );
    expect(await find(s, last)).toEqual({ outcome: "refused" });
    expect(await send(s, last)).toEqual({ outcome: "refused" });
  });

  it("cannot be read or set by the seller's members", async () => {
    const s = await store();
    await send(s, randomUUID());
    for (const query of [
      sql`select submission_id from orders`,
      sql`update orders set submission_id = null`,
    ]) {
      await expectDatabaseError(
        withBusiness(s.businessId, s.userId, ({ tx }) => tx.execute(query)),
        /permission denied/,
      );
    }
  });

  it("is looked up only outside a business, with well-formed input", async () => {
    const s = await store();
    const lookup = sql`select * from app.find_submission(${s.slug}, ${randomUUID()}::uuid, null,
      ${JSON.stringify(s.lines)}::jsonb, null)`;
    await expectDatabaseError(
      withBusiness(s.businessId, s.userId, ({ tx }) => tx.execute(lookup)),
      /not a checkout/,
    );
    for (const [id, lines] of [
      [null, "[]"],
      [randomUUID(), "{}"],
    ]) {
      await expectDatabaseError(
        withGuest(({ tx }) =>
          tx.execute(sql`select * from app.find_submission(${s.slug}, ${id}::uuid, null,
            ${lines}::jsonb, null)`),
        ),
        /not a checkout/,
      );
    }
    await expect(send(s, randomUUID(), { lines: [] })).rejects.toThrow(InvalidOrderError);
  });
});

describe("the unit the buyer reviewed", () => {
  const reviewed = (s: Store, unit: string) => s.lines.map((line) => ({ ...line, unit }));
  const setUnit = (s: Store, unit: string) =>
    admin().execute(sql`update products set unit = ${unit} where id = ${s.productId}`);
  const savedUnits = (s: Store) =>
    admin().execute(sql`select unit from order_items where business_id = ${s.businessId}`);

  it("is saved, and a changed one stops the order until the buyer reviews it", async () => {
    const s = await store();
    await setUnit(s, "box");
    const id = randomUUID();
    expect(await send(s, id, { lines: reviewed(s, "piece") })).toEqual({ outcome: "unit" });
    expect(await counts(s.businessId)).toMatchObject({ orders: 0, next: 1 });
    expect((await send(s, id, { lines: reviewed(s, "box") })).outcome).toBe("created");
    expect(await savedUnits(s)).toEqual([{ unit: "box" }]);
    // The product changing later alters nothing, and the same send still finds its order.
    await setUnit(s, "carton");
    expect(await savedUnits(s)).toEqual([{ unit: "box" }]);
    const again = await find(s, id, { lines: reviewed(s, "box") });
    expect(again).toMatchObject({ outcome: "saved", same: true });
    expect(await find(s, id, { lines: reviewed(s, "carton") })).toMatchObject({ same: false });
    expect(await find(s, id)).toMatchObject({ same: true });
  });

  it("must be text", async () => {
    const s = await store();
    await expectDatabaseError(
      withGuest(({ tx }) =>
        tx.execute(sql`select * from app.submit_order(${s.slug}, null, ${randomUUID()}::uuid,
          ${JSON.stringify([{ ...s.lines[0], unit: 5 }])}::jsonb,
          ${JSON.stringify(details)}::jsonb, 200000::bigint)`),
      ),
      /./,
    );
    expect(await counts(s.businessId)).toMatchObject({ orders: 0 });
  });

  it("cannot be changed by the app, even in the seller's own order", async () => {
    const s = await store();
    await send(s, randomUUID());
    await expectDatabaseError(
      withBusiness(s.businessId, s.userId, ({ tx }) =>
        tx.execute(sql`update order_items set unit = 'box' where business_id = ${s.businessId}`),
      ),
      /permission denied/,
    );
  });
});

it("the app from before the release still saves orders", async () => {
  const s = await store();
  const before = () =>
    withGuest(({ tx }) =>
      tx.execute<{ outcome: string }>(sql`select * from app.submit_order(${s.slug}, null,
        ${randomUUID()}::uuid, ${JSON.stringify(s.lines)}::jsonb,
        ${JSON.stringify(details)}::jsonb, 200000::bigint)`),
    );
  expect((await before())[0]!.outcome).toBe("created");
  expect((await before())[0]!.outcome).toBe("created");
  expect(await counts(s.businessId)).toMatchObject({ orders: 2, next: 3 });
});
