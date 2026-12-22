import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { admin, createBusiness } from "@/test/tenancy";
import { submitOrder } from "./submit";

// The order panel's server actions (docs/specs/M4-orders.md, ticket 8): every id is
// looked up inside the signed-in member's own, active business.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const actions = () => import("./panel-actions");

beforeEach(() => {
  session.userId = null;
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.dealer.test");
});

async function storeWithOrder(name: string) {
  const seller = await createBusiness({ name });
  await admin().execute(sql`update businesses set whatsapp = '+94771234567'
    where id = ${seller.businessId}`);
  await admin()
    .insert(priceLists)
    .values({ businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true });
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${productId}, ${seller.businessId}, 'Desk lamp')`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
    values (${variantId}, ${seller.businessId}, ${productId}, ${`L-${variantId.slice(0, 6)}`}, 100000)`);
  const result = await submitOrder({
    userId: null,
    buyerBusinessId: null,
    storeSlug: seller.slug,
    sessionId: randomUUID(),
    lines: [{ variantId, quantity: 1 }],
    details: {
      name: "Nimal",
      phone: "94771234567",
      shopName: "",
      method: "pickup",
      address: "",
      note: "",
    },
    expectedTotal: 100000,
  });
  if (result.outcome !== "created") throw new Error(result.outcome);
  return { ...seller, orderId: result.orderId };
}

async function status(orderId: string) {
  const [row] = await admin().execute<{ status: string }>(
    sql`select status from orders where id = ${orderId}`,
  );
  return row!.status;
}

describe("order panel actions", () => {
  it("work on the member's own orders and return the buyer's WhatsApp link", async () => {
    const { moveOrderAction, shareOrderAction, addOrderNoteAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    session.userId = a.userId;
    expect(await moveOrderAction(a.slug, a.orderId, "confirmed")).toEqual({ ok: true });
    expect(await addOrderNoteAction(a.slug, a.orderId, "Packed")).toEqual({ ok: true });
    const shared = await shareOrderAction(a.slug, a.orderId);
    expect(shared.ok).toBe(true);
    if (shared.ok) {
      expect(shared.url).toMatch(/^https:\/\/wa\.me\/94771234567\?text=/);
      expect(decodeURIComponent(shared.url)).toContain("https://www.dealer.test/o/");
    }
  });

  it("refuse another business's order, a foreign slug and a suspended business", async () => {
    const { moveOrderAction, editOrderAction, addOrderNoteAction, shareOrderAction } =
      await actions();
    const a = await storeWithOrder("Lanka Lighting");
    const b = await storeWithOrder("Matara Traders");
    session.userId = a.userId;
    const notFound = { ok: false, error: "This order was not found. Reload the page." };
    // A's slug with B's order.
    expect(await moveOrderAction(a.slug, b.orderId, "confirmed")).toEqual(notFound);
    expect(
      await editOrderAction(a.slug, b.orderId, { quantities: {}, removed: [], discount: 1 }),
    ).toEqual(notFound);
    expect(await addOrderNoteAction(a.slug, b.orderId, "hi")).toEqual(notFound);
    expect(await shareOrderAction(a.slug, b.orderId)).toEqual(notFound);
    // B's slug, which A does not belong to.
    expect(await moveOrderAction(b.slug, b.orderId, "confirmed")).toEqual(notFound);
    expect(await status(b.orderId)).toBe("pending");
    // A suspended business is not worked.
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await moveOrderAction(a.slug, a.orderId, "confirmed")).toEqual(notFound);
    expect(await status(a.orderId)).toBe("pending");
  });

  it("refuse malformed input", async () => {
    const { moveOrderAction, editOrderAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    session.userId = a.userId;
    expect((await moveOrderAction(a.slug, a.orderId, "pending")).ok).toBe(false);
    expect((await moveOrderAction(a.slug, "1 or 1=1", "confirmed")).ok).toBe(false);
    expect(
      (await editOrderAction(a.slug, a.orderId, { quantities: {}, removed: [], discount: -1 })).ok,
    ).toBe(false);
    expect(
      (await editOrderAction(a.slug, a.orderId, { quantities: {}, removed: [], discount: 0, x: 1 }))
        .ok,
    ).toBe(false);
    expect(await moveOrderAction(a.slug, a.orderId, "declined", "")).toMatchObject({
      ok: false,
      code: "field",
    });
    expect(await status(a.orderId)).toBe("pending");
  });
});
