import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { priceLists } from "@/modules/pricing/schema";
import { withBusiness } from "@/lib/tenancy";
import { admin, createBusiness, createUser } from "@/test/tenancy";
import { checkoutSettingsInput } from "./checkout-settings";
import { defaultMessageTemplate } from "./rules";
import { checkOrderAction, placeOrderAction, type PlaceOrderInput } from "./submit-actions";

// Checkout's server action (docs/specs/M4-orders.md, ticket 5): the order is saved
// with server prices before WhatsApp opens; a person orders only for their own
// business; malformed details are refused field by field.

const session = vi.hoisted(() => ({
  userId: null as string | null,
  buyingAs: undefined as string | undefined,
  storeSession: undefined as string | undefined,
}));
const cookiesSet = vi.hoisted(() => [] as [string, string, Record<string, unknown>][]);
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () =>
    session.userId ? { id: session.userId, email: "person@example.test" } : null,
  // Previews of stores that are not open read the whole session.
  getAdminSession: async () =>
    session.userId ? { id: session.userId, email: "", sessionId: "", twoStep: false } : null,
}));
// Work after the response runs at once here.
const sent = vi.hoisted(() => [] as [string, string][]);
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("./notifications", () => ({
  sendNewOrderEmail: async (token: string, origin: string) => sent.push([token, origin]),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === "dealer-buying-as" && session.buyingAs) return { value: session.buyingAs };
      if (name === "dealer_store_session" && session.storeSession) {
        return { value: session.storeSession };
      }
      return undefined;
    },
    set: (...cookie: [string, string, Record<string, unknown>]) => cookiesSet.push(cookie),
  }),
  headers: async () => new Headers(),
}));
const turnstile = vi.hoisted(() => ({
  outcome: "passed" as "passed" | "failed" | "missing" | "unavailable",
  tokens: [] as (string | undefined)[],
}));
vi.mock("@/lib/turnstile", () => ({
  maxTurnstileTokenLength: 2048,
  verifyTurnstile: async (token: string | undefined) => {
    turnstile.tokens.push(token);
    return turnstile.outcome;
  },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.dealer.test");
});
beforeEach(() => {
  session.userId = null;
  session.buyingAs = undefined;
  session.storeSession = undefined;
  turnstile.outcome = "passed";
  turnstile.tokens = [];
  sent.length = 0;
  cookiesSet.length = 0;
});

async function store(settings: Record<string, unknown> = {}, whatsapp = "+94771234567") {
  const seller = await createBusiness({ name: "Lanka Lighting" });
  await admin().execute(sql`update businesses
    set whatsapp = ${whatsapp},
      settings = jsonb_build_object('checkout', ${JSON.stringify(settings)}::jsonb)
    where id = ${seller.businessId}`);
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true },
      {
        businessId: seller.businessId,
        name: "Wholesale",
        label: "Wholesale price",
        percentOffBp: 2000,
      },
    ])
    .returning();
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${productId}, ${seller.businessId}, 'Lamp')`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
    values (${variantId}, ${seller.businessId}, ${productId}, ${`L-${variantId.slice(0, 6)}`}, 100000)`);
  return { ...seller, wholesaleId: lists[1]!.id, variantId };
}

const details = {
  name: "Nimal Perera",
  phone: "077 123 4567",
  shopName: "",
  method: "pickup" as const,
  address: "",
  note: "",
};

function order(slug: string, variantId: string, extra: Partial<PlaceOrderInput> = {}) {
  return placeOrderAction({
    slug,
    lines: [{ variantId, quantity: 2 }],
    details,
    expectedTotal: 200000,
    ...extra,
  });
}

async function saved(businessId: string) {
  return admin().execute<{
    number_prefix: string;
    number: string;
    customer_phone: string;
    buyer_business_id: string | null;
    total: string;
    session_id: string;
  }>(sql`select number_prefix, number, customer_phone, buyer_business_id, total, session_id
         from orders where business_id = ${businessId}`);
}

const sample = `Hello {store},
I would like to place the following order.

*ORDER SUMMARY*

Order Reference: {number}
Items: {items}
Order Total: {total}

*View Order Details:*
{link}

Please confirm product availability and order fulfilment arrangements.
Thank you.`;

describe("placeOrderAction", () => {
  it("saves a guest's order only after the Turnstile check passes", async () => {
    const s = await store();
    turnstile.outcome = "failed";
    expect(await order(s.slug, s.variantId, { turnstileToken: "bad" })).toEqual({
      ok: false,
      reason: "check",
    });
    turnstile.outcome = "unavailable";
    expect(await order(s.slug, s.variantId)).toEqual({ ok: false, reason: "check-unavailable" });
    turnstile.outcome = "missing";
    expect(await order(s.slug, s.variantId)).toEqual({ ok: false, reason: "check-unavailable" });
    expect(await saved(s.businessId)).toHaveLength(0);
    expect(sent).toEqual([]);

    turnstile.outcome = "passed";
    const placed = await order(s.slug, s.variantId, { turnstileToken: "good" });
    // The seller's email follows the saved order.
    expect(sent.map(([token, origin]) => `${origin}/o/${token}`)).toEqual([
      placed.ok ? placed.link : null,
    ]);
    expect(turnstile.tokens).toEqual(["bad", undefined, undefined, "good"]);
    expect(await saved(s.businessId)).toHaveLength(1);
  });

  it("does not ask a signed-in buyer for the Turnstile check", async () => {
    const s = await store();
    session.userId = (await createUser()).id;
    turnstile.outcome = "failed";
    expect((await order(s.slug, s.variantId)).ok).toBe(true);
    expect(turnstile.tokens).toEqual([]);
  });

  it("lets a signed-in person without a business order for themselves", async () => {
    const s = await store();
    const person = await createUser();
    session.userId = person.id;
    expect((await order(s.slug, s.variantId)).ok).toBe(true);
    const [row] = await admin().execute<{
      buyer_business_id: string | null;
      buyer_user_id: string;
    }>(
      sql`select buyer_business_id, buyer_user_id from orders where business_id = ${s.businessId}`,
    );
    expect(row).toEqual({ buyer_business_id: null, buyer_user_id: person.id });
  });

  it("stops a session after 10 submits an hour, and replaces a malformed session", async () => {
    const s = await store();
    session.storeSession = randomUUID();
    for (let count = 0; count < 10; count += 1) {
      expect((await order(s.slug, s.variantId, { expectedTotal: 1 })).ok).toBe(false);
    }
    expect(await order(s.slug, s.variantId)).toEqual({ ok: false, reason: "limited" });
    session.storeSession = "not-a-session";
    expect((await order(s.slug, s.variantId)).ok).toBe(true);
    const [row] = await saved(s.businessId);
    expect(row!.session_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("stops one signed-in buyer long before the store's own limit, with or without a session", async () => {
    const s = await store();
    const person = await createUser();
    session.userId = person.id;
    // As if they had ordered 29 times this hour, never sending the session cookie.
    for (let count = 0; count < 29; count += 1) {
      await hitRateLimit(rateLimitKey("order", "user", person.id), rateLimits.buyerOrders);
    }
    expect(await order(s.slug, s.variantId)).toMatchObject({ ok: true });
    expect(await order(s.slug, s.variantId)).toEqual({ ok: false, reason: "limited" });
    // Other buyers are not affected.
    session.userId = (await createUser()).id;
    expect(await order(s.slug, s.variantId)).toMatchObject({ ok: true });
  });

  it("saves a guest's order at Retail and returns the WhatsApp message with the link", async () => {
    const s = await store({ orderPrefix: "LL" });
    session.storeSession = randomUUID();
    const result = await order(s.slug, s.variantId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.number).toBe("LL-00001");
    expect(result.link).toMatch(/^https:\/\/www\.dealer\.test\/o\/[A-Za-z0-9_-]{43}$/);
    const message = decodeURIComponent(result.whatsappUrl!.split("?text=")[1]!);
    expect(result.whatsappUrl).toMatch(/^https:\/\/wa\.me\/94771234567\?text=/);
    expect(message).toBe(
      `Hello Lanka Lighting, I'd like to place order LL-00001: 1 product, total Rs 2,000. Order details: ${result.link}`,
    );
    const [row] = await saved(s.businessId);
    expect(row).toMatchObject({
      customer_phone: "94771234567",
      buyer_business_id: null,
      total: "200000",
      session_id: session.storeSession,
    });
  });

  it("uses the store's own message, and gives no WhatsApp link without a number", async () => {
    const s = await store(
      { messageTemplate: "Order {number} from {store}: {items} lines, {total}. {link}" },
      "",
    );
    const result = await order(s.slug, s.variantId);
    expect(result.ok && result.whatsappUrl).toBeNull();
    const t = await store({ messageTemplate: "Order {number}, {items}, {total}: {link}" });
    const withNumber = await order(t.slug, t.variantId);
    expect(
      withNumber.ok && decodeURIComponent(withNumber.whatsappUrl!.split("?text=")[1]!),
    ).toMatch(/^Order LA-00001, 1 product, Rs 2,000: https:\/\/www\.dealer\.test\/o\//);
  });

  it.each([
    ["customised", sample],
    ["default", defaultMessageTemplate],
  ])("sends the %s message with its formatting intact", async (_, messageTemplate) => {
    // Through the owner's save, the database and the link, as in the app.
    const settings = checkoutSettingsInput.parse({
      orderPrefix: "LL",
      pickup: true,
      delivery: false,
      deliveryFee: "",
      freeDeliveryOver: "",
      messageTemplate,
    });
    const s = await store(settings);
    const result = await order(s.slug, s.variantId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = messageTemplate
      .replace("{store}", "Lanka Lighting")
      .replace("{number}", "LL-00001")
      .replace("{items}", "1 product")
      .replace("{total}", "Rs 2,000")
      .replace("{link}", result.link!);
    expect(new URL(result.whatsappUrl!).searchParams.get("text")).toBe(expected);
    expect(result.whatsappUrl!.match(/%0A/g)?.length ?? 0).toBe(expected.split("\n").length - 1);
  });

  it("orders for the person's own business at its approved price, never a forged one", async () => {
    const s = await store();
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const other = await createBusiness({ name: "Galle Hardware" });
    await admin().execute(sql`insert into trade_access
        (business_id, buyer_business_id, status, price_list_id, decided_at)
      values (${s.businessId}, ${buyer.businessId}, 'approved', ${s.wholesaleId}, now())`);
    session.userId = buyer.userId;
    // A "buying as" cookie naming someone else's business is ignored.
    session.buyingAs = other.businessId;
    expect((await order(s.slug, s.variantId)).ok).toBe(false);
    const result = await order(s.slug, s.variantId, { expectedTotal: 160000 });
    expect(result.ok).toBe(true);
    const rows = await saved(s.businessId);
    expect(rows.map((row) => [row.buyer_business_id, row.total])).toEqual([
      [buyer.businessId, "160000"],
    ]);
  });

  it("saves nothing when the buyer is no longer the one checkout showed", async () => {
    const s = await store();
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const person = await createUser();
    const refused = { ok: false, reason: "buyer" };
    // Shown as personal, but the person has a business by now.
    session.userId = buyer.userId;
    expect(await order(s.slug, s.variantId, { buyingFor: null })).toEqual(refused);
    // Shown as for a business the person is not, or no longer, in.
    session.userId = person.id;
    expect(await order(s.slug, s.variantId, { buyingFor: buyer.businessId })).toEqual(refused);
    expect(await saved(s.businessId)).toEqual([]);

    expect((await order(s.slug, s.variantId, { buyingFor: null })).ok).toBe(true);
    session.userId = buyer.userId;
    const forBusiness = { buyingFor: buyer.businessId };
    expect((await order(s.slug, s.variantId, forBusiness)).ok).toBe(true);
    const buyers = (await saved(s.businessId)).map((row) => row.buyer_business_id);
    expect(buyers).toHaveLength(2);
    expect(new Set(buyers)).toEqual(new Set([null, buyer.businessId]));
  });

  it("never guesses between a person's businesses, and orders at the chosen one's price", async () => {
    const s = await store();
    const galle = await createBusiness({ name: "Galle Hardware" });
    const kandy = await createBusiness({ name: "Kandy Traders" });
    const other = await createBusiness({ name: "Someone Else" });
    const join = sql`insert into memberships (business_id, user_id, role)
      values (${kandy.businessId}, ${galle.userId}, 'staff')`;
    await admin().execute(join);
    await admin().execute(sql`insert into trade_access
        (business_id, buyer_business_id, status, price_list_id, decided_at)
      values (${s.businessId}, ${kandy.businessId}, 'approved', ${s.wholesaleId}, now())`);
    session.userId = galle.userId;
    const choose = { ok: false, reason: "choose" };
    const at = (buyingFor: string | null | undefined, expectedTotal: number) =>
      order(s.slug, s.variantId, { buyingFor, expectedTotal });

    // Nothing chosen on this device, whatever the page says: an old page, a page that shows
    // no buyer, a forged one. Someone else's business in the cookie is not a choice either.
    for (const buyingAs of [undefined, other.businessId]) {
      session.buyingAs = buyingAs;
      for (const buyingFor of [undefined, null, galle.businessId, other.businessId]) {
        expect(await at(buyingFor, 200000)).toEqual(choose);
      }
    }
    expect(await saved(s.businessId)).toHaveLength(0);

    // The page names one business and another tab chose the other.
    session.buyingAs = kandy.businessId;
    expect(await at(galle.businessId, 200000)).toEqual({ ok: false, reason: "buyer" });
    // Another business's price is not accepted for the chosen one.
    expect(await at(kandy.businessId, 200000)).toEqual({ ok: false, reason: "changed" });
    expect(await saved(s.businessId)).toHaveLength(0);

    expect((await at(kandy.businessId, 160000)).ok).toBe(true);
    session.buyingAs = galle.businessId;
    expect((await at(galle.businessId, 200000)).ok).toBe(true);
    const orders = await saved(s.businessId);
    expect(new Map(orders.map((o) => [o.buyer_business_id, String(o.total)]))).toEqual(
      new Map([
        [kandy.businessId, "160000"],
        [galle.businessId, "200000"],
      ]),
    );

    // Removed from the chosen business: the page still names it, so nothing is saved.
    session.buyingAs = kandy.businessId;
    await admin().execute(sql`delete from memberships
      where business_id = ${kandy.businessId} and user_id = ${galle.userId}`);
    expect(await at(kandy.businessId, 160000)).toEqual({ ok: false, reason: "buyer" });
    // The same when the chosen business is suspended.
    await admin().execute(join);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${kandy.businessId}`,
    );
    expect(await at(kandy.businessId, 160000)).toEqual({ ok: false, reason: "buyer" });
    expect(await saved(s.businessId)).toHaveLength(2);
  });

  it("refuses members of the store, changed totals and bad details", async () => {
    const s = await store();
    session.userId = s.userId;
    expect(await order(s.slug, s.variantId)).toEqual({ ok: false, reason: "own-store" });
    session.userId = null;
    expect(await order(s.slug, s.variantId, { expectedTotal: 100000 })).toEqual({
      ok: false,
      reason: "changed",
    });
    expect(
      await order(s.slug, s.variantId, { details: { ...details, phone: "12" } }),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
      field: "phone",
    });
    expect(
      await order(s.slug, s.variantId, { details: { ...details, method: "delivery" } }),
    ).toMatchObject({ ok: false, reason: "invalid", field: "address" });
    expect(await order(s.slug, s.variantId, { details: { ...details, name: " " } })).toMatchObject({
      ok: false,
      field: "name",
    });
    // Delivery is off at this store.
    expect(
      await order(s.slug, s.variantId, {
        details: { ...details, method: "delivery", address: "12 Main Street" },
      }),
    ).toEqual({ ok: false, reason: "method" });
    expect(
      await order(s.slug, s.variantId, { details: { ...details, name: "Nimal\u202Eevil" } }),
    ).toMatchObject({ ok: false, reason: "invalid", field: "name" });
    expect(
      await order(s.slug, s.variantId, {
        details: { ...details, note: "Line one\nLine two\u0007" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid", field: "note" });
    expect(
      await order(s.slug, s.variantId, {
        lines: [
          { variantId: s.variantId, quantity: 1 },
          { variantId: s.variantId.toUpperCase(), quantity: 1 },
        ],
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(await order("no-such-store", s.variantId)).toEqual({ ok: false, reason: "refused" });
    expect(await saved(s.businessId)).toHaveLength(0);
  });
});

describe("a checkout sent again", () => {
  const checkout = (slug: string, variantId: string, submissionId: string) => ({
    slug,
    submissionId,
    buyingFor: null,
    lines: [{ variantId, quantity: 2 }],
    details,
  });

  it("gets its saved order back with one email, though its security check is used up", async () => {
    const s = await store();
    const submissionId = randomUUID();
    const first = await order(s.slug, s.variantId, { submissionId, turnstileToken: "good" });
    expect(first).toMatchObject({ ok: true, number: "LA-00001", earlier: null });
    turnstile.outcome = "failed";
    await admin().execute(sql`update product_variants set retail_price = 5
      where business_id = ${s.businessId}`);
    expect(await order(s.slug, s.variantId, { submissionId, turnstileToken: "good" })).toEqual({
      ...first,
      earlier: "same",
    });
    expect(turnstile.tokens).toEqual(["good"]);
    expect(sent).toHaveLength(1);
    expect(await saved(s.businessId)).toHaveLength(1);
  });

  it("is told when the order was saved before a change, with the saved order's message", async () => {
    const s = await store();
    const submissionId = randomUUID();
    const first = await order(s.slug, s.variantId, { submissionId });
    const again = await order(s.slug, s.variantId, {
      submissionId,
      lines: [
        { variantId: s.variantId, quantity: 5 },
        { variantId: randomUUID(), quantity: 1 },
      ],
    });
    expect(again).toEqual({ ...first, earlier: "changed" });
    expect(sent).toHaveLength(1);
  });

  it("is told about the first order when the business was changed after a lost answer", async () => {
    const s = await store();
    const galle = await createBusiness({ name: "Galle Hardware" });
    const kandy = await createBusiness({ name: "Kandy Traders" });
    await admin().execute(sql`insert into memberships (business_id, user_id, role)
      values (${kandy.businessId}, ${galle.userId}, 'staff')`);
    session.userId = galle.userId;
    session.buyingAs = galle.businessId;
    const submissionId = randomUUID();
    const first = await order(s.slug, s.variantId, { submissionId, buyingFor: galle.businessId });
    expect(first.ok && first.earlier).toBe(null);
    session.buyingAs = kandy.businessId;
    const again = await order(s.slug, s.variantId, { submissionId, buyingFor: kandy.businessId });
    expect(again.ok && [again.number, again.earlier]).toEqual([
      first.ok && first.number,
      "changed",
    ]);
    // One order, still with the business it was placed for.
    expect((await saved(s.businessId)).map((o) => o.buyer_business_id)).toEqual([galle.businessId]);
  });

  it("is checked without sending, and tells another person only that the id was used", async () => {
    const s = await store();
    const person = await createUser();
    const submissionId = randomUUID();
    const ask = checkout(s.slug, s.variantId, submissionId);
    session.userId = person.id;
    expect(await checkOrderAction(ask)).toEqual({ status: "none" });
    const first = await order(s.slug, s.variantId, { submissionId });
    if (!first.ok) throw new Error(first.reason);
    const { number, link, whatsappUrl } = first;
    const answer = { number, link, whatsappUrl };
    expect(await checkOrderAction(ask)).toEqual({
      status: "saved",
      order: { ...answer, earlier: "same" },
    });
    // The page was reopened: it no longer has the details, and the cart was changed.
    expect(await checkOrderAction({ ...ask, details: null })).toMatchObject({
      status: "saved",
      order: { earlier: "same" },
    });
    expect(
      await checkOrderAction({
        ...ask,
        details: null,
        lines: [{ variantId: s.variantId, quantity: 3 }],
      }),
    ).toMatchObject({ status: "saved", order: { earlier: "changed" } });
    session.userId = null;
    expect(await checkOrderAction(ask)).toEqual({ status: "used" });
    expect(await order(s.slug, s.variantId, { submissionId })).toEqual({
      ok: false,
      reason: "used",
    });
    expect(await saved(s.businessId)).toHaveLength(1);
  });

  it("does not claim an answer it does not have", async () => {
    const s = await store();
    const ask = checkout(s.slug, s.variantId, randomUUID());
    expect(await checkOrderAction({ ...ask, slug: "no-such-store" })).toEqual({
      status: "unknown",
    });
    expect(await checkOrderAction({ ...ask, submissionId: "1" })).toEqual({ status: "unknown" });
  });

  it("opens in the browser that ordered, and gives no link once the seller replaced it", async () => {
    const s = await store();
    const submissionId = randomUUID();
    const placed = await order(s.slug, s.variantId, { submissionId });
    if (!placed.ok) throw new Error(placed.reason);
    const path = new URL(placed.link!).pathname;
    const remembered = ["dealer_order", expect.stringMatching(/^[\w-]{43}$/)];
    const kept = expect.objectContaining({ path, httpOnly: true, secure: true, maxAge: 7_776_000 });
    expect(cookiesSet).toEqual([[...remembered, kept]]);
    // The first answer may never have arrived, so a repeat gives the browser a new secret.
    expect(await order(s.slug, s.variantId, { submissionId })).toMatchObject({ earlier: "same" });
    expect(cookiesSet).toHaveLength(2);
    expect(cookiesSet[1]![2].path).toBe(path);
    expect(cookiesSet[1]![1]).not.toBe(cookiesSet[0]![1]);

    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`select app.replace_order_link(id) from orders`),
    );
    const again = await order(s.slug, s.variantId, { submissionId });
    const answer = { number: "LA-00001", link: null, whatsappUrl: null, earlier: "same" };
    expect(again).toEqual({ ok: true, ...answer });
    expect(cookiesSet).toHaveLength(2);
    expect(sent).toHaveLength(1);

    // A signed-in person's order opens by their account, so nothing is kept in the browser.
    session.userId = (await createUser()).id;
    expect((await order(s.slug, s.variantId)).ok).toBe(true);
    expect(cookiesSet).toHaveLength(2);
  });
});
