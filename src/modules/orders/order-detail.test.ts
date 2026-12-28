import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import {
  getOrderSummary,
  addOrderNote,
  editOrder,
  getOrderDetail,
  moveOrder,
  OrderNotFoundError,
  OrderNotShareableError,
  recordOrderShared,
} from "./order-detail";
import { submitOrder } from "./submit";

// The order panel's reads and changes (docs/specs/M4-orders.md, ticket 8).

async function store(name = "Lanka Lighting", prefix = "LL") {
  const seller = await createBusiness({ name });
  await admin().execute(sql`update businesses set whatsapp = '+94771234567',
      settings = ${JSON.stringify({ checkout: { orderPrefix: prefix, delivery: true, deliveryFee: 35000 } })}::jsonb
    where id = ${seller.businessId}`);
  await admin()
    .insert(priceLists)
    .values({ businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true });
  const variants: string[] = [];
  for (const [product, price] of [
    ["Desk lamp", 100000],
    ["Floor lamp", 300000],
  ] as const) {
    const productId = randomUUID();
    const variantId = randomUUID();
    await admin().execute(sql`insert into products (id, business_id, name)
      values (${productId}, ${seller.businessId}, ${product})`);
    await admin()
      .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
      values (${variantId}, ${seller.businessId}, ${productId}, ${`L-${variantId.slice(0, 6)}`}, ${price})`);
    variants.push(variantId);
  }
  return { ...seller, variants };
}

async function place(s: Awaited<ReturnType<typeof store>>) {
  const result = await submitOrder({
    userId: null,
    buyerBusinessId: null,
    storeSlug: s.slug,
    sessionId: randomUUID(),
    lines: [
      { variantId: s.variants[0]!, quantity: 2 },
      { variantId: s.variants[1]!, quantity: 1 },
    ],
    details: {
      name: "Nimal Perera",
      phone: "94771234567",
      shopName: "",
      method: "delivery",
      address: "12 Temple Road",
      note: "",
    },
    expectedTotal: 535000,
  });
  if (result.outcome !== "created") throw new Error(result.outcome);
  return result.orderId;
}

describe("getOrderDetail", () => {
  it("returns the order, its lines and the activity, for its own business only", async () => {
    const s = await store();
    const other = await store("Matara Traders", "MT");
    const orderId = await place(s);
    const order = await getOrderDetail(s.businessId, s.userId, orderId);
    expect(order).toMatchObject({
      number: "LL-00001",
      status: "pending",
      subtotal: 500000,
      deliveryFee: 35000,
      total: 535000,
      lines: [
        { productName: "Desk lamp", quantity: 2, lineTotal: 200000 },
        { productName: "Floor lamp", quantity: 1, lineTotal: 300000 },
      ],
    });
    expect(order!.activity.map((entry) => entry.kind)).toEqual(["created"]);
    expect(order).not.toHaveProperty("sessionId");
    expect(await getOrderDetail(other.businessId, other.userId, orderId)).toBeNull();
    expect(await getOrderDetail(s.businessId, s.userId, "not-an-id")).toBeNull();
  });
});

describe("getOrderSummary", () => {
  it("names the order for its own business only", async () => {
    const s = await store();
    const other = await store("Matara Traders", "MT");
    const orderId = await place(s);
    expect(await getOrderSummary(s.businessId, s.userId, orderId)).toEqual({
      id: orderId,
      status: "pending",
      number: "LL-00001",
    });
    expect(await getOrderSummary(other.businessId, other.userId, orderId)).toBeNull();
    expect(await getOrderSummary(s.businessId, s.userId, "not-an-id")).toBeNull();
  });
});

describe("editOrder", () => {
  it("changes quantities, removes lines and sets the discount, recording each", async () => {
    const s = await store();
    const orderId = await place(s);
    const before = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    const [desk, floor] = before.lines;
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: { [desk!.id]: 5 },
        removed: [floor!.id],
        discount: 50000,
      }),
    ).toEqual({ ok: true });
    const after = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(after).toMatchObject({ subtotal: 500000, discount: 50000, total: 485000 });
    expect(after.lines).toMatchObject([{ productName: "Desk lamp", quantity: 5 }]);
    expect(after.activity.map((entry) => entry.kind)).toEqual(["created", "edited"]);
    expect(after.activity[1]!.details).toMatchObject({
      changed: [{ product: "Desk lamp", from: 2, to: 5 }],
      removed: [{ product: "Floor lamp", quantity: 1 }],
      discount: { from: 0, to: 50000 },
    });
    // A discount alone is its own entry.
    await editOrder(s.businessId, s.userId, orderId, { quantities: {}, removed: [], discount: 0 });
    const last = (await getOrderDetail(s.businessId, s.userId, orderId))!.activity.at(-1);
    expect(last).toMatchObject({ kind: "discount", details: { from: 50000, to: 0 } });
    expect(after.activity[1]!.actorUserId).toBe(s.userId);
  });

  it("refuses an empty order, a discount over the subtotal and a confirmed order", async () => {
    const s = await store();
    const orderId = await place(s);
    const { lines } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    const ids = lines.map((line) => line.id);
    const edit = (input: Partial<Parameters<typeof editOrder>[3]>) =>
      editOrder(s.businessId, s.userId, orderId, {
        quantities: {},
        removed: [],
        discount: 0,
        ...input,
      });
    expect(await edit({ removed: ids })).toEqual({ ok: false, reason: "no-lines" });
    expect(await edit({ discount: 500001 })).toEqual({ ok: false, reason: "discount" });
    expect(await edit({ quantities: { [randomUUID()]: 1 } })).toEqual({
      ok: false,
      reason: "unknown-line",
    });
    await moveOrder(s.businessId, s.userId, orderId, "confirmed");
    expect(await edit({ discount: 100 })).toEqual({ ok: false, reason: "not-pending" });
  });
});

describe("moveOrder", () => {
  it("follows the allowed moves, needs reasons, and records each move", async () => {
    const s = await store();
    const staffId = await addMember(s.businessId, "staff");
    const first = await place(s);
    const second = await place(s);
    expect(await moveOrder(s.businessId, staffId, first, "completed")).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(await moveOrder(s.businessId, staffId, first, "confirmed")).toEqual({ ok: true });
    expect(await moveOrder(s.businessId, staffId, first, "cancelled", "  ")).toEqual({
      ok: false,
      reason: "reason",
    });
    expect(await moveOrder(s.businessId, staffId, first, "completed")).toEqual({ ok: true });
    expect(await moveOrder(s.businessId, s.userId, second, "declined", "Out of stock")).toEqual({
      ok: true,
    });
    const declined = (await getOrderDetail(s.businessId, s.userId, second))!;
    expect(declined).toMatchObject({ status: "declined", declineReason: "Out of stock" });
    expect(declined.activity.at(-1)).toMatchObject({
      kind: "declined",
      actorUserId: s.userId,
      details: { reason: "Out of stock" },
    });
    const done = (await getOrderDetail(s.businessId, s.userId, first))!;
    expect(done.activity.map((entry) => entry.kind)).toEqual(["created", "confirmed", "completed"]);
  });

  it("cannot touch another business's order", async () => {
    const a = await store();
    const b = await store("Matara Traders", "MT");
    const theirs = await place(b);
    await expect(moveOrder(a.businessId, a.userId, theirs, "confirmed")).rejects.toThrow(
      OrderNotFoundError,
    );
    await expect(
      editOrder(a.businessId, a.userId, theirs, { quantities: {}, removed: [], discount: 1 }),
    ).rejects.toThrow(OrderNotFoundError);
    await expect(addOrderNote(a.businessId, a.userId, theirs, "hello")).rejects.toThrow(
      OrderNotFoundError,
    );
    await expect(recordOrderShared(a.businessId, a.userId, theirs)).rejects.toThrow(
      OrderNotFoundError,
    );
    // A member of A passing B's business id is refused outright.
    await expect(moveOrder(b.businessId, a.userId, theirs, "confirmed")).rejects.toThrow();
    expect((await getOrderDetail(b.businessId, b.userId, theirs))!.status).toBe("pending");
  });
});

describe("notes and sharing", () => {
  it("adds notes and records shares", async () => {
    const s = await store();
    const orderId = await place(s);
    expect(await addOrderNote(s.businessId, s.userId, orderId, "  Called the buyer  ")).toBe(true);
    expect(await addOrderNote(s.businessId, s.userId, orderId, "   ")).toBe(false);
    // Only a confirmed order is sent to the buyer.
    await expect(recordOrderShared(s.businessId, s.userId, orderId)).rejects.toThrow(
      OrderNotShareableError,
    );
    await moveOrder(s.businessId, s.userId, orderId, "confirmed");
    const shared = await recordOrderShared(s.businessId, s.userId, orderId);
    expect(shared).toMatchObject({ number: "LL-00001", phone: "94771234567", status: "confirmed" });
    expect(shared.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { activity } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(activity.slice(1)).toMatchObject([
      { kind: "note", details: { text: "Called the buyer" } },
      { kind: "confirmed" },
      { kind: "shared", details: { status: "confirmed" } },
    ]);
  });
});

describe("staff and large edits", () => {
  it("lets staff edit and add notes", async () => {
    const s = await store();
    const staffId = await addMember(s.businessId, "staff");
    const orderId = await place(s);
    const { lines } = (await getOrderDetail(s.businessId, staffId, orderId))!;
    expect(
      await editOrder(s.businessId, staffId, orderId, {
        quantities: { [lines[0]!.id]: 3 },
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: true });
    expect(await addOrderNote(s.businessId, staffId, orderId, "Packed")).toBe(true);
    const { activity } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(activity.slice(1).map((entry) => [entry.kind, entry.actorUserId])).toEqual([
      ["edited", staffId],
      ["note", staffId],
    ]);
  });

  it("keeps an edit of many long-named lines within the activity size limit", async () => {
    const s = await store();
    const orderId = await place(s);
    // Twenty-five lines with long Sinhala names (three bytes a character).
    const name = "ශ්‍රී ලංකා විදුලි පහන් ".repeat(6);
    // The subtotal check runs at commit, so both writes share one transaction.
    await admin().transaction(async (tx) => {
      await tx.execute(sql`insert into order_items
          (business_id, order_id, product_name, sku, unit_price, quantity, line_total, position)
        select ${s.businessId}, ${orderId}, ${name} || n, 'X-' || n, 100, 1, 100, 10 + n
        from generate_series(1, 25) n`);
      await tx.execute(sql`update orders set subtotal = subtotal + 2500, total = total + 2500
        where id = ${orderId}`);
    });
    const { lines } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    const extra = lines.filter((line) => line.sku.startsWith("X-"));
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: Object.fromEntries(extra.slice(0, 12).map((line) => [line.id, 2])),
        removed: extra.slice(12).map((line) => line.id),
        discount: 0,
      }),
    ).toEqual({ ok: true });
    const entry = (await getOrderDetail(s.businessId, s.userId, orderId))!.activity.at(-1)!;
    expect(entry).toMatchObject({
      kind: "edited",
      details: { changedCount: 12, removedCount: 13 },
    });
    expect(new TextEncoder().encode(JSON.stringify(entry.details)).length).toBeLessThan(4096);
  });
});

describe("edit quantity rules", () => {
  it("applies the product's current pack size to changed quantities only", async () => {
    const s = await store();
    const orderId = await place(s);
    // After the order, the first product starts selling in packs of 4.
    await admin().execute(sql`update products set pack_size = 4 where id =
      (select product_id from product_variants where id = ${s.variants[0]!})`);
    const { lines } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    const [packed, other] = lines;
    // The packed line keeps its old quantity of 2 while another line changes.
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: { [other!.id]: 3 },
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: true });
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: { [packed!.id]: 3 },
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: false, reason: "quantity" });
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: { [packed!.id]: 8 },
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: true });
  });
});

describe("the unit on an order", () => {
  it("is the product's when ordered, and a new unit's pack size is not applied to it", async () => {
    const s = await store();
    const orderId = await place(s);
    const other = await store("Matara Traders", "MT");
    await admin().execute(sql`update products set unit = 'box', pack_size = 6, min_order_qty = 6
      where id = (select product_id from product_variants where id = ${s.variants[0]!})`);
    const { lines } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(lines[0]).toMatchObject({ unit: "piece", minOrderQty: 1, packSize: 1 });
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: { [lines[0]!.id]: 5 },
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: true });
    const after = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(after.lines[0]).toMatchObject({ unit: "piece", quantity: 5 });
    expect(await getOrderDetail(other.businessId, other.userId, orderId)).toBeNull();
  });
});

describe("edit activity size", () => {
  it("stores an edit of 200 short-named lines within the 4 KB limit", async () => {
    const s = await store();
    const orderId = await place(s);
    await admin().transaction(async (tx) => {
      await tx.execute(sql`insert into order_items
          (business_id, order_id, product_name, sku, unit_price, quantity, line_total, position)
        select ${s.businessId}, ${orderId}, 'Lamp ' || n, 'S-' || n, 100, 1, 100, 10 + n
        from generate_series(1, 198) n`);
      await tx.execute(sql`update orders set subtotal = subtotal + 19800, total = total + 19800
        where id = ${orderId}`);
    });
    const { lines } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(lines).toHaveLength(200);
    expect(
      await editOrder(s.businessId, s.userId, orderId, {
        quantities: Object.fromEntries(lines.map((line) => [line.id, line.quantity + 1])),
        removed: [],
        discount: 0,
      }),
    ).toEqual({ ok: true });
    const [row] = await admin().execute<{ size: number; count: number }>(sql`
      select pg_column_size(details)::int as size, (details ->> 'changedCount')::int as count
      from order_activity where order_id = ${orderId} and kind = 'edited'`);
    expect(row).toMatchObject({ count: 200 });
    expect(row!.size).toBeLessThanOrEqual(4096);
  });
});
