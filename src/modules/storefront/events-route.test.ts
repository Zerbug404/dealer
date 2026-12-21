import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "../../../app/s/[store]/events/route";
import { admin, createBusiness } from "@/test/tenancy";

vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null }));

const browser =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

function beacon(slug: string, headers: Record<string, string> = {}, body = "{}") {
  return new NextRequest(`https://dealer.test/s/${slug}/events`, {
    method: "POST",
    body,
    headers: { "sec-fetch-site": "same-origin", "user-agent": browser, ...headers },
  });
}

const call = (request: NextRequest, slug: string) =>
  POST(request, { params: Promise.resolve({ store: slug }) });

async function count(businessId: string) {
  const [row] = await admin().execute<{ total: string }>(
    sql`select count(*) as total from analytics_events where business_id = ${businessId}`,
  );
  return Number(row!.total);
}

describe("POST /s/{slug}/events", () => {
  it("counts a visit and sets a 30 minute session cookie for this store only", async () => {
    const a = await createBusiness();
    const response = await call(beacon(a.slug), a.slug);
    expect(response.status).toBe(204);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/dealer_store_session=[0-9a-f-]{36}/);
    expect(cookie).toContain(`Path=/s/${a.slug}`);
    expect(cookie).toContain("Max-Age=1800");
    expect(cookie).toContain("HttpOnly");
    expect(await count(a.businessId)).toBe(1);
  });

  it("counts nothing for bots, other sites, prefetches and bad bodies", async () => {
    const a = await createBusiness();
    for (const request of [
      beacon(a.slug, { "user-agent": "WhatsApp/2.23.20.0 A" }),
      beacon(a.slug, { "sec-fetch-site": "cross-site" }),
      beacon(a.slug, { "sec-purpose": "prefetch" }),
      beacon(a.slug, {}, "not json"),
      beacon(a.slug, {}, JSON.stringify({ productId: "x" })),
      beacon(a.slug, {}, "x".repeat(600)),
    ]) {
      const response = await call(request, a.slug);
      expect(response.status).toBe(204);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(await count(a.businessId)).toBe(0);
  });
});
