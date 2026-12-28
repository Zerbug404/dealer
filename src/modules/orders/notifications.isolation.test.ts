import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allEmailsKey, limitAlertKey } from "@/lib/email-allowance";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { shareEmailCounts } from "@/test/email-counts";
import { order, type Business } from "@/test/orders";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { writeEmail } from "@/ui/email/layout";
import { saveOrderEmailAction } from "./notification-actions";
import { getOrderEmailSetting, newOrderEmail, sendNewOrderEmail } from "./notifications";

// The new-order email (migration 0023, docs/specs/M6-launch.md): only the seller's own
// members, only for an order just placed, and only while the setting is on.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const failures = vi.hoisted(() => vi.fn());
vi.mock("@/lib/log-failure", () => ({ logFailure: failures }));

const origin = "https://www.dealer.test";
let requests: { from: string; to: string[]; subject: string; text: string; html: string }[];
let a: Business;
let b: Business;

shareEmailCounts();
beforeEach(async () => {
  // Every test shares the platform's daily count.
  await admin().execute(
    sql`delete from rate_limits where key in (${allEmailsKey}, ${limitAlertKey})`,
  );
  failures.mockClear();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_DOMAIN", "notify.example.test");
  requests = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  });
  a = await createBusiness({ name: "A" });
  b = await createBusiness({ name: "B" });
  session.userId = a.userId;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const address = (userId: string) => `${userId}@example.test`;

describe("sendNewOrderEmail", () => {
  it("tells the seller's members, and nobody else, with the total and a link", async () => {
    const staff = await addMember(a.businessId, "staff");
    await addMember(b.businessId, "staff");
    const placed = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(placed.token, origin)).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.to).toEqual([address(a.userId), address(staff)].sort());
    expect(requests[0]!.from).toBe("DEALER Orders <orders@notify.example.test>");
    expect(requests[0]!.subject).toBe("New order TB-00001 for Test business");
    expect(requests[0]!.text).toContain(
      "Customer (As they typed it): Nimal Perera\nProducts: 2\nTotal: Rs 2,039.96",
    );
    expect(requests[0]!.text).toContain(
      `${origin}/w/${a.slug}/orders?status=all&order=${placed.id}`,
    );
    // Never the buyer's phone or address, or the link that opens the order without signing in.
    for (const version of [requests[0]!.text, requests[0]!.html]) {
      expect(version).toContain("Nimal Perera");
      expect(version).not.toMatch(/94771234567|Main Street/);
      expect(version).not.toContain(placed.token);
    }
  });

  it("sends nothing for an old, decided or unknown order, or a suspended business", async () => {
    const old = await order(a, { status: "pending" });
    await admin().execute(sql`update orders set submitted_at = now() - interval '11 minutes'
      where id = ${old.id}`);
    const confirmed = await order(a);
    const fresh = await order(a, { status: "pending" });
    await admin().execute(sql`update businesses set status = 'suspended'
      where id = ${a.businessId}`);
    for (const token of [old.token, confirmed.token, fresh.token, "x".repeat(43), "'"]) {
      expect(await sendNewOrderEmail(token, origin)).toBe(false);
    }
    expect(requests).toEqual([]);
  });

  it("stops at the hourly limit for that business only", async () => {
    const key = rateLimitKey("new-order-email", a.slug);
    await Promise.all(
      Array.from({ length: rateLimits.newOrderEmail.max }, () =>
        hitRateLimit(key, rateLimits.newOrderEmail),
      ),
    );
    const limited = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(limited.token, origin)).toBe(false);
    const other = await order(b, { status: "pending" });
    expect(await sendNewOrderEmail(other.token, origin)).toBe(true);
  });

  it("counts each recipient towards the store's day, for that store only", async () => {
    await addMember(a.businessId, "staff");
    const key = rateLimitKey("store-emails-day", a.slug);
    const { max } = rateLimits.storeEmailsPerDay;
    await hitRateLimit(key, rateLimits.storeEmailsPerDay, max - 3);
    // Two recipients fit in the three left; the next two do not fit in the one left.
    const fits = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(fits.token, origin)).toBe(true);
    const over = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(over.token, origin)).toBe(false);
    const other = await order(b, { status: "pending" });
    expect(await sendNewOrderEmail(other.token, origin)).toBe(true);
    expect(requests).toHaveLength(2);
  });

  it("stops every store at the platform's daily limit, and says so in the logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { max } = rateLimits.allEmailsPerDay;
    await hitRateLimit(allEmailsKey, rateLimits.allEmailsPerDay, max - 1);
    const last = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(last.token, origin)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    const over = await order(b, { status: "pending" });
    expect(await sendNewOrderEmail(over.token, origin)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(requests).toHaveLength(1);
    // One alert a day: a flood of orders must not become a flood of alerts.
    const again = await order(b, { status: "pending" });
    expect(await sendNewOrderEmail(again.token, origin)).toBe(false);
    expect(failures).toHaveBeenCalledOnce();
    expect(failures).toHaveBeenCalledWith(
      "Email skipped",
      expect.objectContaining({ message: "Today's email limit is used up" }),
    );
    warn.mockRestore();
  });

  it("alerts when the email could not be prepared, and never throws", async () => {
    const placed = await order(a, { status: "pending" });
    // An origin that is no web address makes writing the email fail.
    await expect(sendNewOrderEmail(placed.token, "not an address")).resolves.toBe(false);
    expect(failures).toHaveBeenCalledWith("sendNewOrderEmail failed", expect.any(Error));
  });

  it("sends nothing without email set up", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const placed = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(placed.token, origin)).toBe(false);
    expect(requests).toEqual([]);
  });
});

describe("the setting", () => {
  it("is on until an owner turns it off, for that business only", async () => {
    expect(await getOrderEmailSetting(a.businessId, a.userId)).toBe(true);
    expect(await saveOrderEmailAction(a.slug, false)).toEqual({ ok: true });
    expect(await getOrderEmailSetting(a.businessId, a.userId)).toBe(false);
    expect(await getOrderEmailSetting(b.businessId, b.userId)).toBe(true);
    const placed = await order(a, { status: "pending" });
    expect(await sendNewOrderEmail(placed.token, origin)).toBe(false);
    expect(await saveOrderEmailAction(a.slug, true)).toEqual({ ok: true });
    expect(await sendNewOrderEmail(placed.token, origin)).toBe(true);
  });

  it("refuses staff, other businesses, signed-out people and anything but yes or no", async () => {
    session.userId = await addMember(a.businessId, "staff");
    expect(await saveOrderEmailAction(a.slug, false)).toMatchObject({ ok: false });
    session.userId = b.userId;
    expect(await saveOrderEmailAction(a.slug, false)).toMatchObject({ ok: false });
    session.userId = a.userId;
    expect(await saveOrderEmailAction(a.slug, "false")).toMatchObject({ ok: false });
    session.userId = null;
    await expect(saveOrderEmailAction(a.slug, false)).rejects.toThrow("signed out");
    expect(await getOrderEmailSetting(a.businessId, a.userId)).toBe(true);
  });
});

it("keeps the customer's name out of the subject and the preview line", () => {
  const { subject, preview } = newOrderEmail({
    number: "TB-00001",
    storeName: "A",
    customerName: "Win a prize at example.com",
    items: 1,
    total: 100,
    link: origin,
  });
  expect(subject).toBe("New order TB-00001 for A");
  expect(preview).toBe("1 product, Rs 1. Open it to confirm or decline.");
});

it("never lets a customer's name become a link", () => {
  const { html, text } = writeEmail(
    newOrderEmail({
      number: "TB-00001",
      storeName: "A",
      customerName: "S.Perera https://evil.example/login",
      items: 1,
      total: 100,
      link: origin,
    }),
    origin,
  );
  for (const version of [html, text]) {
    expect(version).toContain("S. Perera https:/ /evil. example/login");
    expect(version).not.toContain("evil.example");
  }
});
