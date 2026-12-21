import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import {
  addOrderNote,
  editOrder,
  getOrderDetail,
  moveOrder,
  OrderNotFoundError,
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
    const shared = await recordOrderShared(s.businessId, s.userId, orderId);
    expect(shared).toMatchObject({ number: "LL-00001", phone: "94771234567", status: "pending" });
    expect(shared.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { activity } = (await getOrderDetail(s.businessId, s.userId, orderId))!;
    expect(activity.slice(1)).toMatchObject([
      { kind: "note", details: { text: "Called the buyer" } },
      { kind: "shared", details: { status: "pending" } },
    ]);
  });
});
