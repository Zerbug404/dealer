import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allEmailsKey } from "@/lib/email-allowance";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { shareEmailCounts } from "@/test/email-counts";
import { addMember, admin, asGuest, asMember, createBusiness } from "@/test/tenancy";
import { writeEmail } from "@/ui/email/layout";
import { requestTradeAccess } from "./trade-access";
import { saveTradeEmailAction } from "./trade-email-actions";
import {
  getTradeEmailSetting,
  sendTradeRequestEmail,
  tradeRequestEmail,
} from "./trade-request-email";

// The trade request email (migration 0026, docs/specs/M6-launch.md): only the seller's own
// owners, only for a request the caller just sent, once, and only while the setting is on.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

type Business = Awaited<ReturnType<typeof createBusiness>>;

const origin = "https://www.dealer.test";
const tradeDay = rateLimitKey("trade-emails-day");
let requests: { from: string; to: string[]; subject: string; text: string; html: string }[];
let seller: Business;
let buyer: Business;

shareEmailCounts();
beforeEach(async () => {
  // Every test shares the platform's daily counts.
  await admin().execute(sql`delete from rate_limits where key in (${allEmailsKey}, ${tradeDay})`);
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_DOMAIN", "notify.example.test");
  requests = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  });
  seller = await createBusiness({ name: "Seller" });
  buyer = await createBusiness({ name: "Kandy Shop" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const address = (userId: string) => `${userId}@example.test`;
const ask = (from = buyer, to = seller) =>
  requestTradeAccess(from.userId, to.slug, from.businessId, "Call me on 0771234567");
const send = (userId = buyer.userId, store = seller.slug, buyerId = buyer.businessId) =>
  sendTradeRequestEmail(userId, store, buyerId, origin);

describe("sendTradeRequestEmail", () => {
  it("tells the seller's owners, and nobody else, without the buyer's message", async () => {
    const second = await addMember(seller.businessId, "owner");
    await addMember(seller.businessId, "staff");
    await addMember(buyer.businessId, "owner");
    await ask();
    expect(await send()).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.to).toEqual([address(seller.userId), address(second)].sort());
    expect(requests[0]!.from).toBe("DEALER Trade <trade@notify.example.test>");
    expect(requests[0]!.subject).toBe("New trade request for Seller");
    for (const version of [requests[0]!.text, requests[0]!.html]) {
      expect(version).toContain("Kandy Shop");
      expect(version).toContain(`${origin}/w/${seller.slug}/trade-requests`);
      expect(version).not.toContain("0771234567");
    }
  });

  it("sends one email however often the form is sent, using up no daily emails", async () => {
    await ask();
    expect(await send()).toBe(true);
    for (let again = 0; again < 3; again += 1) {
      expect(await ask()).toBe("requested");
      expect(await send()).toBe(false);
    }
    expect(requests).toHaveLength(1);
    const [row] = await admin().execute(
      sql`select count as hits from rate_limits where key = ${allEmailsKey}`,
    );
    expect(Number(row!.hits)).toBe(1);
  });

  it("sends nothing for anyone but the person who asked", async () => {
    const colleague = await addMember(buyer.businessId, "staff");
    const other = await createBusiness();
    await ask();
    expect(await send(colleague)).toBe(false);
    expect(await send(other.userId)).toBe(false);
    expect(await send(seller.userId)).toBe(false);
    expect(await send(other.userId, seller.slug, other.businessId)).toBe(false);
    expect(await send(buyer.userId, other.slug)).toBe(false);
    // They left the business that asked.
    await admin().execute(sql`delete from memberships where user_id = ${buyer.userId}`);
    expect(await send()).toBe(false);
    expect(requests).toEqual([]);
  });

  it("sends nothing for an old or answered request, or a suspended store", async () => {
    await ask();
    const change = (set: ReturnType<typeof sql>) =>
      admin().execute(sql`update trade_access set ${set} where business_id = ${seller.businessId}`);
    await change(sql`requested_at = now() - interval '11 minutes'`);
    expect(await send()).toBe(false);
    await change(sql`requested_at = now(), status = 'declined'`);
    expect(await send()).toBe(false);
    const closed = await createBusiness();
    await ask(buyer, closed);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${closed.businessId}`,
    );
    expect(await send(buyer.userId, closed.slug)).toBe(false);
    expect(requests).toEqual([]);
  });

  it("stops at its share of the day, leaving the rest for orders", async () => {
    await hitRateLimit(tradeDay, rateLimits.tradeEmailsPerDay, rateLimits.tradeEmailsPerDay.max);
    await ask();
    expect(await send()).toBe(false);
    expect(await hitRateLimit(allEmailsKey, rateLimits.allEmailsPerDay, 95)).toBe(true);
  });

  it("stops one person after five emails, and leaves other people's alone", async () => {
    const stores = await Promise.all(Array.from({ length: 6 }, () => createBusiness()));
    const sent: boolean[] = [];
    for (const store of stores) {
      await ask(buyer, store);
      sent.push(await send(buyer.userId, store.slug));
    }
    expect(sent).toEqual([true, true, true, true, true, false]);
    const other = await createBusiness();
    await ask(other, stores[5]);
    expect(await send(other.userId, stores[5]!.slug, other.businessId)).toBe(true);
  });

  it("stops at the store's share, before it costs other stores anything", async () => {
    const key = rateLimitKey("trade-emails-store", seller.slug);
    const { max } = rateLimits.tradeEmailsPerStore;
    await hitRateLimit(key, rateLimits.tradeEmailsPerStore, max);
    await ask();
    expect(await send()).toBe(false);
    const counted = await admin().execute(
      sql`select key from rate_limits where key in (${allEmailsKey}, ${tradeDay})`,
    );
    expect(counted).toHaveLength(0);
  });

  it("emails at most five owners", async () => {
    for (let more = 0; more < 5; more += 1) await addMember(seller.businessId, "owner");
    await ask();
    expect(await send()).toBe(true);
    expect(requests[0]!.to).toHaveLength(5);
    expect(requests[0]!.to).toContain(address(seller.userId));
  });

  it("sends nothing without email set up", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await ask();
    expect(await send()).toBe(false);
    expect(requests).toEqual([]);
  });
});

it("gives the owners' addresses to no guest, and to no one working inside a business", async () => {
  await ask();
  const call = sql`select * from app.trade_request_email(${seller.slug}, ${buyer.businessId}::uuid)`;
  expect(await asGuest((tx) => tx.execute(call))).toHaveLength(0);
  expect(await asMember(buyer, ({ tx }) => tx.execute(call))).toHaveLength(0);
  expect(await asMember(seller, ({ tx }) => tx.execute(call))).toHaveLength(0);
});

describe("the setting", () => {
  it("is on until an owner turns it off, for that business only", async () => {
    session.userId = seller.userId;
    expect(await getTradeEmailSetting(seller.businessId, seller.userId)).toBe(true);
    expect(await saveTradeEmailAction(seller.slug, false)).toEqual({ ok: true });
    expect(await getTradeEmailSetting(seller.businessId, seller.userId)).toBe(false);
    expect(await getTradeEmailSetting(buyer.businessId, buyer.userId)).toBe(true);
    await ask();
    expect(await send()).toBe(false);
    expect(await saveTradeEmailAction(seller.slug, true)).toEqual({ ok: true });
    expect(await send()).toBe(true);
  });

  it("refuses staff, other businesses, signed-out people and anything but yes or no", async () => {
    session.userId = await addMember(seller.businessId, "staff");
    expect(await saveTradeEmailAction(seller.slug, false)).toMatchObject({ ok: false });
    session.userId = buyer.userId;
    expect(await saveTradeEmailAction(seller.slug, false)).toMatchObject({ ok: false });
    session.userId = seller.userId;
    expect(await saveTradeEmailAction(seller.slug, "false")).toMatchObject({ ok: false });
    session.userId = null;
    await expect(saveTradeEmailAction(seller.slug, false)).rejects.toThrow("signed out");
    expect(await getTradeEmailSetting(seller.businessId, seller.userId)).toBe(true);
  });
});

it("keeps the buyer's name out of the subject and never lets it become a link", () => {
  const content = tradeRequestEmail({
    storeName: "Seller",
    buyerName: "Prize https://evil.example/login",
    link: origin,
  });
  expect(content.subject).toBe("New trade request for Seller");
  expect(content.preview).toBe("Open it to approve or decline.");
  const { html, text } = writeEmail(content, origin);
  for (const version of [html, text]) expect(version).not.toContain("evil.example");
});
