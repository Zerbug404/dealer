import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@app/o/[token]/bill/pdf/route";
import { rateLimits } from "@/lib/rate-limit";
import { order } from "@/test/orders";
import { admin, createBusiness } from "@/test/tenancy";
import { issueBill } from "./bills";

const render = vi.hoisted(() => vi.fn(async () => new Uint8Array([1])));
vi.mock("@/modules/billing/pdf/bill-pdf", () => ({ renderBillPdf: render }));

const visitor = vi.hoisted(() => ({ userId: null as string | null, browserHash: null }));
vi.mock("@/modules/orders/order-visitor", () => ({ currentOrderVisitor: async () => visitor }));

const open = (token: string) =>
  GET(new Request("https://www.dealer.test/"), { params: Promise.resolve({ token }) });

async function billedOrder(name: string) {
  const a = await createBusiness({ name });
  const placed = await order(a);
  const issued = await issueBill(a.businessId, a.userId, placed.id);
  if (!issued.ok) throw new Error("not issued");
  return { token: placed.token, userId: a.userId };
}

describe("the buyer's bill PDF", () => {
  it("is made a limited number of times per order link, without storing the token", async () => {
    const { token, userId } = await billedOrder("Limit Lighting");
    const other = await billedOrder("Other Lighting");
    visitor.userId = userId;
    for (let count = 0; count < rateLimits.orderBillPdf.max; count += 1) {
      expect((await open(token)).status).toBe(200);
    }
    render.mockClear();
    const refused = await open(token);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("600");
    expect(render).not.toHaveBeenCalled();
    // Another order's link is counted on its own.
    visitor.userId = other.userId;
    expect((await open(other.token)).status).toBe(200);
    const keys = await admin().execute<{ key: string }>(
      sql`select key from rate_limits where key like 'order-bill-pdf:%'`,
    );
    expect(keys.length).toBeGreaterThan(0);
    expect(JSON.stringify(keys)).not.toContain(token);
  });

  it("is not found for an order without a bill", async () => {
    const a = await createBusiness({ name: "No Bill" });
    visitor.userId = a.userId;
    expect((await open((await order(a)).token)).status).toBe(404);
  });

  it("sends anyone else to the order page, the same with a bill, without one or for no order", async () => {
    const billed = await billedOrder("Private Lighting");
    const a = await createBusiness({ name: "No Bill" });
    const unbilled = (await order(a)).token;
    render.mockClear();
    for (const userId of [null, (await createBusiness()).userId]) {
      visitor.userId = userId;
      for (const token of [billed.token, unbilled, "x".repeat(43), "not a token/.."]) {
        const response = await open(token);
        expect(response.status).toBe(303);
        expect(response.headers.get("Location")).toBe(`/o/${encodeURIComponent(token)}`);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(await response.text()).toBe("");
      }
    }
    await admin().execute(sql`update businesses set status = 'suspended'
      where slug = (select b.slug from orders o join businesses b on b.id = o.business_id
        where o.token = ${billed.token})`);
    visitor.userId = billed.userId;
    expect((await open(billed.token)).status).toBe(303);
    expect(render).not.toHaveBeenCalled();
  });
});
