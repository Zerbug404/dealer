import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, createBusiness } from "@/test/tenancy";
import { countEvents } from "./queries";

// Range counts of storefront events (docs/specs/M5-billing.md, ticket 8). "Now" is
// 22 Dec 2026, 5:30 PM in Colombo: the last 7 days start at 15 Dec 18:30 UTC.
const range = { days: 7, timeZone: "Asia/Colombo", now: new Date("2026-12-22T12:00:00Z") } as const;

async function event(businessId: string, kind: string, occurredAt: string) {
  await admin()
    .execute(sql`insert into analytics_events (business_id, session_id, kind, occurred_at)
    values (${businessId}, ${randomUUID()}, ${kind}, ${occurredAt}::timestamptz)`);
}

describe("countEvents", () => {
  it("counts one kind in the range and the period before, by day in the time zone", async () => {
    const a = await createBusiness({ name: "Visits" });
    await event(a.businessId, "visit", "2026-12-15T18:30:00Z");
    await event(a.businessId, "visit", "2026-12-22T18:29:59Z");
    await event(a.businessId, "visit", "2026-12-22T18:30:00Z");
    await event(a.businessId, "visit", "2026-12-15T18:29:59Z");
    await event(a.businessId, "visit", "2026-12-08T18:29:59Z");
    await event(a.businessId, "checkout_started", "2026-12-20T10:00:00Z");
    expect(await countEvents(a.businessId, a.userId, "visit", range)).toEqual({
      current: 2,
      previous: 1,
    });
  });

  it("never counts another business's events", async () => {
    const a = await createBusiness({ name: "Mine" });
    const b = await createBusiness({ name: "Theirs" });
    await event(b.businessId, "visit", "2026-12-20T10:00:00Z");
    expect(await countEvents(a.businessId, a.userId, "visit", range)).toEqual({
      current: 0,
      previous: 0,
    });
    await expect(countEvents(b.businessId, a.userId, "visit", range)).rejects.toThrow();
  });
});
