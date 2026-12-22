import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@app/o/[token]/bill/pdf/route";
import { rateLimits } from "@/lib/rate-limit";
import { order } from "@/test/orders";
import { admin, createBusiness } from "@/test/tenancy";
import { issueBill } from "./bills";

const render = vi.hoisted(() => vi.fn(async () => new Uint8Array([1])));
vi.mock("@/modules/billing/pdf/bill-pdf", () => ({ renderBillPdf: render }));

const open = (token: string) =>
  GET(new Request("https://www.dealer.test/"), { params: Promise.resolve({ token }) });

async function billedOrder(name: string) {
  const a = await createBusiness({ name });
  const placed = await order(a);
  const issued = await issueBill(a.businessId, a.userId, placed.id);
  if (!issued.ok) throw new Error("not issued");
  return placed.token;
}

describe("the buyer's bill PDF", () => {
  it("is made a limited number of times per order link, without storing the token", async () => {
    const token = await billedOrder("Limit Lighting");
    const other = await billedOrder("Other Lighting");
    for (let count = 0; count < rateLimits.orderBillPdf.max; count += 1) {
      expect((await open(token)).status).toBe(200);
    }
    render.mockClear();
    const refused = await open(token);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("600");
    expect(render).not.toHaveBeenCalled();
    // Another order's link is counted on its own.
    expect((await open(other)).status).toBe(200);
    const keys = await admin().execute<{ key: string }>(
      sql`select key from rate_limits where key like 'order-bill-pdf:%'`,
    );
    expect(keys.length).toBeGreaterThan(0);
    expect(JSON.stringify(keys)).not.toContain(token);
  });

  it("is not found for an order without a bill or an unknown link", async () => {
    const placed = await order(await createBusiness({ name: "No Bill" }));
    expect((await open(placed.token)).status).toBe(404);
    expect((await open("x".repeat(64))).status).toBe(404);
  });
});
