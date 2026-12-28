import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withUser } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { deletePriceListAction } from "./actions";
import { priceLists } from "./schema";
import { approveTradeRequestAction, declineTradeRequestAction } from "./trade-request-actions";
import { countOpenTradeRequests, listTradeRequests } from "./trade-requests";

// The seller's side of trade access: owners see and answer only their own open
// requests (docs/rules/tenancy.md, rule 6).

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

type Business = Awaited<ReturnType<typeof createBusiness>>;

async function seller(name = "Seller") {
  const business = await createBusiness({ name });
  const [, reseller] = await admin()
    .insert(priceLists)
    .values([
      { businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true },
      { businessId: business.businessId, name: "Reseller", label: "Reseller price" },
    ])
    .returning();
  const [retail] = await admin()
    .select({ id: priceLists.id })
    .from(priceLists)
    .where(sql`${priceLists.businessId} = ${business.businessId} and ${priceLists.isRetail}`);
  return { ...business, resellerId: reseller!.id, retailId: retail!.id };
}

async function ask(store: Business, message: string | null = null) {
  const buyer = await createBusiness({ name: `Buyer of ${store.slug}` });
  await withUser(buyer.userId, ({ tx }) =>
    tx.execute(
      sql`select app.request_trade_access(${store.slug}, ${buyer.businessId}::uuid, ${message})`,
    ),
  );
  const [row] = await admin().execute<{ id: string }>(
    sql`select id from trade_access where business_id = ${store.businessId} and buyer_business_id = ${buyer.businessId}`,
  );
  return { buyer, requestId: row!.id };
}

async function statusOf(requestId: string) {
  const [row] = await admin().execute<{ status: string; price_list_id: string | null }>(
    sql`select status, price_list_id from trade_access where id = ${requestId}`,
  );
  return row;
}

beforeEach(() => {
  session.userId = null;
});

describe("listTradeRequests", () => {
  it("lists only this business's open requests, newest first, with public buyer fields", async () => {
    const s = await seller();
    const other = await seller();
    const first = await ask(s, "First");
    const second = await ask(s, "Second");
    await ask(other, "Elsewhere");
    await admin().execute(
      sql`update trade_access set requested_at = now() - interval '1 hour' where id = ${first.requestId}`,
    );
    const rows = await listTradeRequests(s.businessId, s.userId);
    expect(rows.map((row) => row.message)).toEqual(["Second", "First"]);
    expect(rows[0]).toMatchObject({
      id: second.requestId,
      buyerName: `Buyer of ${s.slug}`,
      buyerType: "wholesaler",
      buyerCity: "",
      buyerWhatsapp: "",
    });
    expect(await countOpenTradeRequests(s.businessId, s.userId)).toBe(2);
  });

  it("is for owners only", async () => {
    const s = await seller();
    await ask(s);
    const staff = await addMember(s.businessId, "staff");
    await expect(listTradeRequests(s.businessId, staff)).rejects.toThrow("Not allowed");
    await expect(countOpenTradeRequests(s.businessId, staff)).rejects.toThrow("Not allowed");
  });
});

describe("approveTradeRequestAction", () => {
  it("approves an open request with one of the business's lists", async () => {
    const s = await seller();
    const { requestId } = await ask(s);
    session.userId = s.userId;
    expect(await approveTradeRequestAction(s.slug, requestId, s.resellerId)).toEqual({ ok: true });
    expect(await statusOf(requestId)).toEqual({ status: "approved", price_list_id: s.resellerId });
    expect(await countOpenTradeRequests(s.businessId, s.userId)).toBe(0);
    // A second answer finds nothing open.
    expect(await approveTradeRequestAction(s.slug, requestId, s.resellerId)).toMatchObject({
      ok: false,
      error: "This request was already answered or withdrawn.",
    });
  });

  it("refuses Retail and another business's list", async () => {
    const s = await seller();
    const other = await seller();
    const { requestId } = await ask(s);
    session.userId = s.userId;
    for (const listId of [s.retailId, other.resellerId, "not-a-uuid"]) {
      expect(await approveTradeRequestAction(s.slug, requestId, listId)).toEqual({
        ok: false,
        error: "Choose one of your price lists.",
      });
    }
    expect((await statusOf(requestId))!.status).toBe("requested");
  });

  it("refuses another business's request and staff", async () => {
    const s = await seller();
    const other = await seller();
    const { requestId } = await ask(other);
    session.userId = s.userId;
    expect(await approveTradeRequestAction(s.slug, requestId, s.resellerId)).toMatchObject({
      ok: false,
    });
    // Using the other business's slug does not work for a non-member either.
    expect(await approveTradeRequestAction(other.slug, requestId, other.resellerId)).toEqual({
      ok: false,
      error: "This business was not found.",
    });
    expect((await statusOf(requestId))!.status).toBe("requested");

    const own = await ask(s);
    session.userId = await addMember(s.businessId, "staff");
    expect(await approveTradeRequestAction(s.slug, own.requestId, s.resellerId)).toEqual({
      ok: false,
      error: "Only an owner can answer trade requests.",
    });
    expect(await declineTradeRequestAction(s.slug, own.requestId)).toEqual({
      ok: false,
      error: "Only an owner can answer trade requests.",
    });
  });

  it("sends a signed-out person to sign in", async () => {
    const s = await seller();
    const { requestId } = await ask(s);
    await expect(approveTradeRequestAction(s.slug, requestId, s.resellerId)).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});

describe("declineTradeRequestAction", () => {
  it("declines an open request once", async () => {
    const s = await seller();
    const { requestId } = await ask(s);
    session.userId = s.userId;
    expect(await declineTradeRequestAction(s.slug, requestId)).toEqual({ ok: true });
    expect(await statusOf(requestId)).toEqual({ status: "declined", price_list_id: null });
    expect(await declineTradeRequestAction(s.slug, requestId)).toMatchObject({ ok: false });
  });

  it("cannot decline another business's request", async () => {
    const a = await seller();
    const b = await seller();
    const { requestId } = await ask(b);
    session.userId = a.userId;
    expect(await declineTradeRequestAction(a.slug, requestId)).toMatchObject({ ok: false });
    expect(await declineTradeRequestAction(b.slug, requestId)).toMatchObject({ ok: false });
    expect(await statusOf(requestId)).toEqual({ status: "requested", price_list_id: null });
  });
});

describe("deletePriceListAction with approved buyers", () => {
  it("refuses to delete a list buyers use, and says how many", async () => {
    const s = await seller();
    session.userId = s.userId;
    for (let i = 0; i < 2; i++) {
      const { requestId } = await ask(s);
      await approveTradeRequestAction(s.slug, requestId, s.resellerId);
    }
    expect(await deletePriceListAction(s.slug, s.resellerId)).toEqual({
      ok: false,
      error: "2 buyers use this list. Move them to another list before deleting it.",
    });
  });
});
