import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../../app/s/[store]/events/route";
import { addMember, admin, createBusiness } from "@/test/tenancy";

const auth = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => (auth.userId ? { id: auth.userId } : null),
}));

const browser =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

function beacon(slug: string, headers: Record<string, string> = {}, body = "{}") {
  return new NextRequest(`https://dealer.test/s/${slug}/events`, {
    method: "POST",
    body,
    headers: {
      "sec-fetch-site": "same-origin",
      "user-agent": browser,
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
      ...headers,
    },
  });
}

const call = (request: NextRequest, slug: string) =>
  POST(request, { params: Promise.resolve({ store: slug }) });

async function events(businessId: string) {
  return admin().execute<{ kind: string }>(
    sql`select kind from analytics_events where business_id = ${businessId}`,
  );
}

function sessionFrom(response: Response) {
  return /dealer_store_session=([0-9a-f-]{36})/.exec(response.headers.get("set-cookie") ?? "")?.[1];
}

beforeEach(() => {
  auth.userId = null;
});

describe("POST /s/{slug}/events", () => {
  it("counts a visit and sets a 30 minute session cookie for this store only", async () => {
    const a = await createBusiness();
    const response = await call(beacon(a.slug), a.slug.toUpperCase());
    expect(response.status).toBe(204);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/dealer_store_session=[0-9a-f-]{36}/);
    expect(cookie).toContain(`Path=/s/${a.slug};`);
    expect(cookie).toContain("Max-Age=1800");
    expect(cookie).toContain("HttpOnly");
    expect(await events(a.businessId)).toHaveLength(1);
  });

  it("refreshes an existing session without counting a second visit", async () => {
    const a = await createBusiness();
    const session = sessionFrom(await call(beacon(a.slug), a.slug));
    const again = await call(beacon(a.slug, { cookie: `dealer_store_session=${session}` }), a.slug);
    expect(sessionFrom(again)).toBe(session);
    expect(again.headers.get("set-cookie")).toContain("Max-Age=1800");
    expect(await events(a.businessId)).toHaveLength(1);
  });

  it("stops counting a session that sends too many beacons", async () => {
    const a = await createBusiness();
    const session = sessionFrom(await call(beacon(a.slug), a.slug))!;
    // Fill this session's window to the limit, as 120 earlier beacons would.
    await admin().execute(sql`
      insert into rate_limits (key, window_start, window_seconds, count)
      values (${`store-event:store:${a.slug}:session:${session}`},
        to_timestamp(floor(extract(epoch from now()) / 600) * 600), 600, 120)`);
    const over = await call(beacon(a.slug, { cookie: `dealer_store_session=${session}` }), a.slug);
    expect(over.status).toBe(204);
    expect(over.headers.get("set-cookie")).toBeNull();
    expect(await events(a.businessId)).toHaveLength(1);
  });

  it("adds no counters for an unknown store, and caps every beacon of a store", async () => {
    const missing = `gone-${Date.now()}`;
    await call(beacon(missing), missing);
    const counters = await admin().execute(
      sql`select 1 from rate_limits where key like ${`store-event:store:${missing}%`}`,
    );
    expect(counters).toHaveLength(0);

    const a = await createBusiness();
    await admin().execute(sql`
      insert into rate_limits (key, window_start, window_seconds, count)
      values (${`store-event:store:${a.slug}`},
        to_timestamp(floor(extract(epoch from now()) / 600) * 600), 600, 3000)`);
    // A made-up session per request is still stopped by the store's own limit.
    const response = await call(
      beacon(a.slug, { cookie: `dealer_store_session=${crypto.randomUUID()}` }),
      a.slug,
    );
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await events(a.businessId)).toHaveLength(0);
  });

  it("replaces a cookie that is not a session id with a new visit", async () => {
    const a = await createBusiness();
    const response = await call(
      beacon(a.slug, { cookie: "dealer_store_session=not-a-session" }),
      a.slug,
    );
    expect(sessionFrom(response)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await events(a.businessId)).toHaveLength(1);
  });

  it("sets no cookie for unknown or suspended stores, with or without a session", async () => {
    const a = await createBusiness();
    const session = sessionFrom(await call(beacon(a.slug), a.slug));
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    for (const slug of [a.slug, "no-such-store"]) {
      for (const cookie of [undefined, `dealer_store_session=${session}`]) {
        const response = await call(beacon(slug, cookie ? { cookie } : {}), slug);
        expect(response.status).toBe(204);
        expect(response.headers.get("set-cookie")).toBeNull();
      }
    }
    expect(await events(a.businessId)).toHaveLength(1);
  });

  it("counts nothing for bots, other sites, prefetches and bad requests", async () => {
    const a = await createBusiness();
    const tooBig = JSON.stringify({ productId: null, pad: "x".repeat(600) });
    for (const [request, slug] of [
      [beacon(a.slug, { "user-agent": "WhatsApp/2.23.20.0 A" }), a.slug],
      [beacon(a.slug, { "sec-fetch-site": "cross-site" }), a.slug],
      [beacon(a.slug, { "sec-purpose": "prefetch" }), a.slug],
      [beacon(a.slug, { "content-type": "text/plain" }), a.slug],
      [beacon(a.slug, { "content-length": "" }), a.slug],
      [beacon(a.slug, {}, tooBig), a.slug],
      [beacon(a.slug, { "content-length": "2" }, tooBig), a.slug],
      [beacon(a.slug, {}, "not json"), a.slug],
      [beacon(a.slug, {}, JSON.stringify({ productId: "x" })), a.slug],
      [beacon("a b"), "a b"],
      [beacon("x"), "../x"],
      [beacon("x"), "-x"],
    ] as const) {
      const response = await call(request, slug);
      expect(response.status).toBe(204);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(await events(a.businessId)).toHaveLength(0);
  });

  it("counts nothing for the store's own members", async () => {
    const a = await createBusiness();
    for (const userId of [a.userId, await addMember(a.businessId, "staff")]) {
      auth.userId = userId;
      const response = await call(beacon(a.slug), a.slug);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(await events(a.businessId)).toHaveLength(0);
  });
});
