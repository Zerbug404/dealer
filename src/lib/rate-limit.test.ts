import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, asGuest, expectDatabaseError } from "@/test/tenancy";
import { hitRateLimit, rateLimitKey } from "./rate-limit";

// The shared rate limiter (decision 0010, migration 0013).

const limit = { max: 3, seconds: 3_600 };

describe("rate limits", () => {
  it("allows hits up to the limit per key, then refuses", async () => {
    const key = rateLimitKey("test", "user", randomUUID());
    const other = rateLimitKey("test", "user", randomUUID());
    const results = [];
    for (let hit = 0; hit < 5; hit += 1) results.push(await hitRateLimit(key, limit));
    expect(results).toEqual([true, true, true, false, false]);
    expect(await hitRateLimit(other, limit)).toBe(true);
  });

  it("allows exactly the limit when hits arrive at the same time", async () => {
    const key = rateLimitKey("test", "burst", randomUUID());
    const results = await Promise.all(Array.from({ length: 10 }, () => hitRateLimit(key, limit)));
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("starts a new count in the next window", async () => {
    const key = rateLimitKey("test", "window", randomUUID());
    // A window that ended an hour ago, full, does not count against this one.
    await admin().execute(sql`
      insert into rate_limits (key, window_start, window_seconds, count)
      values (${key}, date_trunc('hour', now()) - interval '1 hour', 3600, 99)`);
    expect(await hitRateLimit(key, limit)).toBe(true);
  });

  it("removes windows that ended more than a day ago, of any key", async () => {
    const old = rateLimitKey("test", "old", randomUUID());
    const recent = rateLimitKey("test", "recent", randomUUID());
    const longWindow = rateLimitKey("test", "long", randomUUID());
    await admin().execute(sql`
      insert into rate_limits (key, window_start, window_seconds, count) values
        (${old}, now() - interval '3 days', 60, 1),
        (${recent}, now() - interval '2 hours', 60, 1),
        -- A day-long window that ended less than a day ago stays.
        (${longWindow}, now() - interval '36 hours', 86400, 1)`);
    await hitRateLimit(rateLimitKey("test", "cleanup", randomUUID()), limit);
    const left = await admin().execute<{ key: string }>(
      sql`select key from rate_limits where key in (${old}, ${recent}, ${longWindow})`,
    );
    expect(left.map((row) => row.key).sort()).toEqual([longWindow, recent].sort());
  });

  it("keeps the table out of reach of the app role", async () => {
    await expectDatabaseError(
      asGuest((tx) => tx.execute(sql`select * from rate_limits`)),
      /permission denied/,
    );
    await expectDatabaseError(
      asGuest((tx) =>
        tx.execute(
          sql`insert into rate_limits (key, window_start, window_seconds) values ('x', now(), 60)`,
        ),
      ),
      /permission denied/,
    );
  });

  it("refuses malformed limits and keys", async () => {
    for (const call of [
      sql`select app.hit_rate_limit('', 1, 60)`,
      sql`select app.hit_rate_limit('k', 0, 60)`,
      sql`select app.hit_rate_limit('k', 1, 0)`,
      sql`select app.hit_rate_limit('k', 1, 100000)`,
    ]) {
      await expectDatabaseError(
        asGuest((tx) => tx.execute(call)),
        /invalid rate limit/,
      );
    }
    expect(() => rateLimitKey("store-event", "a b")).toThrow(RangeError);
    expect(() => rateLimitKey("a:b", "c")).toThrow(RangeError);
    expect(() => rateLimitKey("a", "")).toThrow(RangeError);
    expect(() => rateLimitKey("x".repeat(201))).toThrow(RangeError);
  });
});
