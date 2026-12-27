import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { admin, createBusiness } from "@/test/tenancy";
import { orders } from "./schema";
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
  return { ...seller, orderId: result.orderId, token: result.token! };
}

async function status(orderId: string) {
  const [row] = await admin().execute<{ status: string }>(
    sql`select status from orders where id = ${orderId}`,
  );
  return row!.status;
}

/** What the panel sends back: the order's `updatedAt`, as shown. */
async function version(orderId: string) {
  const [row] = await admin()
    .select({ updatedAt: orders.updatedAt })
    .from(orders)
    .where(eq(orders.id, orderId));
  return row!.updatedAt.toISOString();
}

describe("order panel actions", () => {
  it("work on the member's own orders and return the buyer's WhatsApp link", async () => {
    const { moveOrderAction, shareOrderAction, addOrderNoteAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    session.userId = a.userId;
    expect(
      await moveOrderAction(a.slug, a.orderId, "confirmed", "", await version(a.orderId)),
    ).toEqual({ ok: true });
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
    expect(
      await moveOrderAction(a.slug, b.orderId, "confirmed", "", await version(a.orderId)),
    ).toEqual(notFound);
    expect(
      await editOrderAction(
        a.slug,
        b.orderId,
        { quantities: {}, removed: [], discount: 1 },
        await version(a.orderId),
      ),
    ).toEqual(notFound);
    expect(await addOrderNoteAction(a.slug, b.orderId, "hi")).toEqual(notFound);
    expect(await shareOrderAction(a.slug, b.orderId)).toEqual(notFound);
    // B's slug, which A does not belong to.
    expect(
      await moveOrderAction(b.slug, b.orderId, "confirmed", "", await version(b.orderId)),
    ).toEqual(notFound);
    expect(await status(b.orderId)).toBe("pending");
    // A suspended business is not worked.
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(
      await moveOrderAction(a.slug, a.orderId, "confirmed", "", await version(a.orderId)),
    ).toEqual(notFound);
    expect(await status(a.orderId)).toBe("pending");
  });

  it("refuse malformed input", async () => {
    const { moveOrderAction, editOrderAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    session.userId = a.userId;
    expect(
      (await moveOrderAction(a.slug, a.orderId, "pending", "", await version(a.orderId))).ok,
    ).toBe(false);
    expect(
      (await moveOrderAction(a.slug, "1 or 1=1", "confirmed", "", await version(a.orderId))).ok,
    ).toBe(false);
    expect(
      (
        await editOrderAction(
          a.slug,
          a.orderId,
          { quantities: {}, removed: [], discount: -1 },
          await version(a.orderId),
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await editOrderAction(
          a.slug,
          a.orderId,
          { quantities: {}, removed: [], discount: 0, x: 1 },
          await version(a.orderId),
        )
      ).ok,
    ).toBe(false);
    expect(
      await moveOrderAction(a.slug, a.orderId, "declined", "", await version(a.orderId)),
    ).toMatchObject({
      ok: false,
      code: "field",
    });
    expect(await status(a.orderId)).toBe("pending");
  });

  it("refuse to confirm or edit a version the member has not seen", async () => {
    const { moveOrderAction, editOrderAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    session.userId = a.userId;
    const opened = await version(a.orderId);
    const discount = { quantities: {}, removed: [], discount: 5_000 };
    // A colleague gives a discount while this member has the order open.
    expect(await editOrderAction(a.slug, a.orderId, discount, opened)).toEqual({ ok: true });
    const changed = { ok: false, code: "conflict" };
    for (const stale of [opened, undefined, "yesterday"]) {
      expect(await moveOrderAction(a.slug, a.orderId, "confirmed", "", stale)).toMatchObject(
        changed,
      );
      expect(
        await editOrderAction(a.slug, a.orderId, { ...discount, discount: 0 }, stale),
      ).toMatchObject(changed);
    }
    expect(await status(a.orderId)).toBe("pending");
    const [row] = await admin()
      .select({ discount: orders.discount })
      .from(orders)
      .where(eq(orders.id, a.orderId));
    expect(row!.discount).toBe(5_000);
    // Once they see the latest version, it goes through.
    const latest = await version(a.orderId);
    expect(await moveOrderAction(a.slug, a.orderId, "confirmed", "", latest)).toEqual({ ok: true });
  });

  it("replace an order's link once, and send the new one for any status", async () => {
    const { replaceOrderLinkAction, shareNewLinkAction } = await actions();
    const a = await storeWithOrder("Lanka Lighting");
    const b = await storeWithOrder("Matara Traders");
    const token = async () =>
      (
        await admin().select({ token: orders.token }).from(orders).where(eq(orders.id, a.orderId))
      )[0]!.token;
    const opened = await version(a.orderId);

    session.userId = b.userId;
    for (const slug of [a.slug, b.slug]) {
      expect((await replaceOrderLinkAction(slug, a.orderId, opened)).ok).toBe(false);
      expect((await shareNewLinkAction(slug, a.orderId)).ok).toBe(false);
    }
    expect(await token()).toBe(a.token);

    session.userId = a.userId;
    expect(await replaceOrderLinkAction(a.slug, a.orderId, opened)).toEqual({ ok: true });
    const replaced = await token();
    expect(replaced).not.toBe(a.token);
    // A colleague who still has the old version open changes nothing.
    for (const stale of [opened, undefined]) {
      expect(await replaceOrderLinkAction(a.slug, a.orderId, stale)).toMatchObject({
        code: "conflict",
      });
    }
    expect(await token()).toBe(replaced);

    expect(await status(a.orderId)).toBe("pending");
    const share = await shareNewLinkAction(a.slug, a.orderId);
    if (!share.ok) throw new Error(share.error);
    const url = new URL(share.url);
    expect(url.pathname).toBe("/94771234567");
    expect(url.searchParams.get("text")).toBe(
      `Hello from Lanka Lighting. Here is the new link to your order LA-00001: https://www.dealer.test/o/${replaced}`,
    );
  });
});
