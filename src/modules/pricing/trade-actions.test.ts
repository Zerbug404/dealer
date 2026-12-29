import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness, createUser } from "@/test/tenancy";
import { setAskForPricing } from "@/modules/accounts/businesses";
import { buyingAsCookie } from "./buying-as";
import { chooseBuyerAction, chooseBuyingAsAction, requestTradeAccessAction } from "./trade-actions";
import { myTradeAccess } from "./trade-access";

// The signed-in user for each test (null when signed out) and the cookie jar.
const session = vi.hoisted(() => ({
  userId: null as string | null,
  cookies: new Map<string, string>(),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      session.cookies.has(name) ? { name, value: session.cookies.get(name)! } : undefined,
    set: (name: string, value: string) => session.cookies.set(name, value),
  }),
}));
// The email is tested in trade-request-email.isolation.test.ts; here only that it follows.
const later = vi.hoisted(() => ({ jobs: 0 }));
vi.mock("next/server", () => ({ after: () => void (later.jobs += 1) }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () =>
    session.userId ? { id: session.userId, email: "person@example.test" } : null,
  requireUser: async (next?: string) => {
    if (!session.userId) throw new Error(`redirect:/sign-in?next=${next ?? ""}`);
    return { id: session.userId, email: "person@example.test" };
  },
}));

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function errorOf(promise: Promise<unknown>) {
  return promise.then(
    () => undefined,
    (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)),
  );
}

beforeEach(() => {
  session.userId = null;
  session.cookies.clear();
  later.jobs = 0;
});

describe("requestTradeAccessAction", () => {
  it("sends a signed-out person to sign in, back to the trade page", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    const message = await errorOf(
      requestTradeAccessAction({}, form({ store: store.slug, buyer: buyer.businessId })),
    );
    expect(message).toBe(`redirect:/sign-in?next=/${store.slug}/trade`);
  });

  it("sends the request and remembers the business it was sent as", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: buyer.businessId, message: "We sell in Kandy" }),
    );
    expect(state).toEqual({});
    expect(later.jobs).toBe(1);
    expect(session.cookies.get(buyingAsCookie)).toBe(buyer.businessId);
    const access = await myTradeAccess(buyer.userId, store.slug, buyer.businessId);
    expect(access).toMatchObject({ status: "requested", listLabel: null, decidedAt: null });
  });

  it("refuses a business the person is not a member of, and sets no cookie", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    const other = await createBusiness();
    session.userId = other.userId;
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: buyer.businessId }),
    );
    expect(state.error).toBe("This business cannot ask this store for business pricing.");
    expect(later.jobs).toBe(0);
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
    const [row] = await admin().execute(
      sql`select count(*)::int as n from trade_access where buyer_business_id = ${buyer.businessId}`,
    );
    expect(row).toEqual({ n: 0 });
  });

  it("refuses a request to the person's own store", async () => {
    const store = await createBusiness();
    session.userId = store.userId;
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: store.businessId }),
    );
    expect(state.error).toBe("This business cannot ask this store for business pricing.");
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
    const [row] = await admin().execute(
      sql`select count(*)::int as n from trade_access where business_id = ${store.businessId}`,
    );
    expect(row).toEqual({ n: 0 });
  });

  it("refuses a suspended buyer business", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${buyer.businessId}`,
    );
    session.userId = buyer.userId;
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: buyer.businessId }),
    );
    expect(state.error).toBe("This business cannot ask this store for business pricing.");
  });

  it("refuses a new request while the owner has requests turned off, and only there", async () => {
    const store = await createBusiness();
    const elsewhere = await createBusiness();
    const buyer = await createBusiness();
    await setAskForPricing(store.businessId, store.userId, false);
    session.userId = buyer.userId;
    const request = (slug: string) =>
      requestTradeAccessAction({}, form({ store: slug, buyer: buyer.businessId, message: "Hi" }));
    expect(await request(store.slug)).toEqual({
      error: "This store is not taking requests for business pricing now.",
      message: "Hi",
    });
    expect(await myTradeAccess(buyer.userId, store.slug, buyer.businessId)).toBeNull();
    expect(later.jobs).toBe(0);
    expect(await request(elsewhere.slug)).toEqual({});
    await setAskForPricing(store.businessId, store.userId, true);
    expect(await request(store.slug)).toEqual({});
  });

  it("says when to ask again after a recent decline", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    await requestTradeAccessAction({}, form({ store: store.slug, buyer: buyer.businessId }));
    await admin().execute(
      sql`update trade_access set status = 'declined' where buyer_business_id = ${buyer.businessId}`,
    );
    session.cookies.clear();
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: buyer.businessId, message: "Again" }),
    );
    expect(state).toEqual({
      error: "You can ask again 7 days after the store's last answer.",
      message: "Again",
    });
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
  });

  it("explains the rate limit", async () => {
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    for (let i = 0; i < 10; i++) {
      const store = await createBusiness();
      await requestTradeAccessAction({}, form({ store: store.slug, buyer: buyer.businessId }));
    }
    const last = await createBusiness();
    const state = await requestTradeAccessAction(
      {},
      form({ store: last.slug, buyer: buyer.businessId }),
    );
    expect(state.error).toBe("Too many requests in a short time. Try again later.");
  });

  it("explains a message that is too long and keeps it", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    const long = "x".repeat(501);
    const state = await requestTradeAccessAction(
      {},
      form({ store: store.slug, buyer: buyer.businessId, message: long }),
    );
    expect(state).toEqual({ error: "Keep the message to 500 characters.", message: long });
  });

  it("refuses malformed input without touching the database", async () => {
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    const state = await requestTradeAccessAction(
      {},
      form({ store: "Not a slug!", buyer: "not-a-uuid" }),
    );
    expect(state.error).toBe("This request could not be sent. Reload the page.");
  });
});

describe("chooseBuyingAsAction", () => {
  it("sends a signed-out person to sign in, and malformed input home", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    expect(
      await errorOf(chooseBuyingAsAction(form({ store: store.slug, buyer: buyer.businessId }))),
    ).toBe(`redirect:/sign-in?next=/${store.slug}/trade`);
    expect(await errorOf(chooseBuyingAsAction(form({ store: "x!", buyer: "y" })))).toBe(
      "redirect:/",
    );
  });

  it("never remembers the store's own business for that store", async () => {
    const store = await createBusiness();
    session.userId = store.userId;
    await errorOf(chooseBuyingAsAction(form({ store: store.slug, buyer: store.businessId })));
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
  });

  it("remembers one of the person's own businesses", async () => {
    const store = await createBusiness();
    const first = await createBusiness();
    const second = await createBusiness();
    await admin().execute(
      sql`insert into memberships (business_id, user_id, role) values (${second.businessId}, ${first.userId}, 'staff')`,
    );
    session.userId = first.userId;
    const result = await errorOf(
      chooseBuyingAsAction(form({ store: store.slug, buyer: second.businessId })),
    );
    expect(result).toBe(`redirect:/${store.slug}/trade`);
    expect(session.cookies.get(buyingAsCookie)).toBe(second.businessId);
  });

  it("ignores a business the person does not belong to", async () => {
    const store = await createBusiness();
    const mine = await createBusiness();
    const theirs = await createBusiness();
    session.userId = mine.userId;
    await errorOf(chooseBuyingAsAction(form({ store: store.slug, buyer: theirs.businessId })));
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
  });

  it("ignores a staff member's guess at a business id after leaving it", async () => {
    const store = await createBusiness();
    const owner = await createBusiness();
    const staffId = await addMember(owner.businessId, "staff");
    await admin().execute(sql`delete from memberships where user_id = ${staffId}`);
    session.userId = staffId;
    await errorOf(chooseBuyingAsAction(form({ store: store.slug, buyer: owner.businessId })));
    expect(session.cookies.has(buyingAsCookie)).toBe(false);
  });
});

describe("myTradeAccess", () => {
  it("returns nothing to someone outside the buyer business", async () => {
    const store = await createBusiness();
    const buyer = await createBusiness();
    session.userId = buyer.userId;
    await requestTradeAccessAction({}, form({ store: store.slug, buyer: buyer.businessId }));
    const stranger = await createUser();
    expect(await myTradeAccess(stranger.id, store.slug, buyer.businessId)).toBeNull();
  });
});

describe("chooseBuyerAction", () => {
  it("remembers a business the person belongs to, as owner or staff", async () => {
    const store = await createBusiness();
    const first = await createBusiness();
    const second = await createBusiness();
    await admin().execute(
      sql`insert into memberships (business_id, user_id, role) values (${second.businessId}, ${first.userId}, 'staff')`,
    );
    session.userId = first.userId;
    for (const buyer of [first.businessId, second.businessId]) {
      expect(await chooseBuyerAction({ store: store.slug, buyer })).toEqual({ ok: true });
      expect(session.cookies.get(buyingAsCookie)).toBe(buyer);
    }
  });

  it("refuses everything else and keeps the earlier choice", async () => {
    const store = await createBusiness();
    const mine = await createBusiness();
    const theirs = await createBusiness();
    const suspended = await createBusiness();
    await admin().execute(
      sql`insert into memberships (business_id, user_id, role) values (${suspended.businessId}, ${mine.userId}, 'staff')`,
    );
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${suspended.businessId}`,
    );
    const refused = { ok: false };
    // Signed out.
    expect(await chooseBuyerAction({ store: store.slug, buyer: mine.businessId })).toEqual(refused);
    expect(session.cookies.has(buyingAsCookie)).toBe(false);

    session.userId = mine.userId;
    session.cookies.set(buyingAsCookie, mine.businessId);
    for (const input of [
      { store: store.slug, buyer: theirs.businessId },
      { store: store.slug, buyer: suspended.businessId },
      { store: suspended.slug, buyer: mine.businessId },
      { store: "no-such-store", buyer: mine.businessId },
      { store: "Not a slug!", buyer: mine.businessId },
      { store: store.slug, buyer: "not-a-uuid" },
    ]) {
      expect(await chooseBuyerAction(input)).toEqual(refused);
    }
    // Their own store is not a buyer there.
    expect(await chooseBuyerAction({ store: mine.slug, buyer: mine.businessId })).toEqual(refused);
    expect(session.cookies.get(buyingAsCookie)).toBe(mine.businessId);
  });
});
