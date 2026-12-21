import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withBusiness, withUser } from "@/lib/tenancy";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { priceLists } from "./schema";
import { changeCustomerListAction, revokeCustomerAction } from "./trade-customer-actions";
import { countBuyersByList, countCustomers, listCustomers } from "./trade-customers";

// The seller's customers: owners see and change only their own approved buyers
// (docs/rules/tenancy.md, rule 6).

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

type Seller = Awaited<ReturnType<typeof seller>>;

async function seller(name = "Seller") {
  const business = await createBusiness({ name });
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true },
      { businessId: business.businessId, name: "Reseller", label: "Reseller price" },
      { businessId: business.businessId, name: "Wholesale", label: "Wholesale price" },
    ])
    .returning();
  return {
    ...business,
    retailId: lists[0]!.id,
    resellerId: lists[1]!.id,
    wholesaleId: lists[2]!.id,
  };
}

/** A buyer asks, then the seller's owner gives the record the status wanted. */
async function customer(store: Seller, buyerName: string, status = "approved") {
  const buyer = await createBusiness({ name: buyerName });
  await withUser(buyer.userId, ({ tx }) =>
    tx.execute(
      sql`select app.request_trade_access(${store.slug}, ${buyer.businessId}::uuid, null)`,
    ),
  );
  const [row] = await admin().execute<{ id: string }>(
    sql`select id from trade_access where business_id = ${store.businessId} and buyer_business_id = ${buyer.businessId}`,
  );
  const id = row!.id;
  if (status === "declined") {
    await admin().execute(sql`update trade_access set status = 'declined' where id = ${id}`);
  } else if (status !== "requested") {
    await admin().execute(
      sql`update trade_access set status = 'approved', price_list_id = ${store.resellerId} where id = ${id}`,
    );
    if (status === "revoked") {
      await admin().execute(
        sql`update trade_access set status = 'revoked', price_list_id = null where id = ${id}`,
      );
    }
  }
  return id;
}

async function statusOf(id: string) {
  const [row] = await admin().execute<{ status: string; price_list_id: string | null }>(
    sql`select status, price_list_id from trade_access where id = ${id}`,
  );
  return row;
}

beforeEach(() => {
  session.userId = null;
});

describe("listCustomers", () => {
  it("lists only this business's approved buyers by name, with their list", async () => {
    const s = await seller();
    const other = await seller();
    await customer(s, "Zeta Traders");
    const alpha = await customer(s, "Alpha Traders");
    await customer(s, "Open Request", "requested");
    await customer(s, "Gone Traders", "revoked");
    await customer(other, "Elsewhere");
    const rows = await listCustomers(s.businessId, s.userId, "approved");
    expect(rows.map((row) => row.buyerName)).toEqual(["Alpha Traders", "Zeta Traders"]);
    expect(rows[0]).toMatchObject({
      id: alpha,
      status: "approved",
      priceListId: s.resellerId,
      priceListName: "Reseller",
      buyerType: "wholesaler",
    });
    expect(await countCustomers(s.businessId, s.userId)).toEqual({ approved: 2, ended: 1 });
    expect(await countBuyersByList(s.businessId, s.userId)).toEqual(new Map([[s.resellerId, 2]]));
  });

  it("lists declined and revoked records, latest answer first", async () => {
    const s = await seller();
    const older = await customer(s, "Declined Traders", "declined");
    await customer(s, "Revoked Traders", "revoked");
    await customer(s, "Approved Traders");
    await admin().execute(
      sql`update trade_access set decided_at = now() - interval '2 days' where id = ${older}`,
    );
    const rows = await listCustomers(s.businessId, s.userId, "ended");
    expect(rows.map((row) => [row.buyerName, row.status, row.priceListName])).toEqual([
      ["Revoked Traders", "revoked", null],
      ["Declined Traders", "declined", null],
    ]);
  });

  it("is for owners only", async () => {
    const s = await seller();
    await customer(s, "Buyer");
    const staff = await addMember(s.businessId, "staff");
    await expect(listCustomers(s.businessId, staff, "approved")).rejects.toThrow("Not allowed");
    await expect(countCustomers(s.businessId, staff)).rejects.toThrow("Not allowed");
    await expect(countBuyersByList(s.businessId, staff)).rejects.toThrow("Not allowed");
  });
});

describe("changeCustomerListAction", () => {
  it("moves an approved buyer to another list", async () => {
    const s = await seller();
    const id = await customer(s, "Buyer");
    session.userId = s.userId;
    expect(await changeCustomerListAction(s.slug, id, s.wholesaleId)).toEqual({ ok: true });
    expect(await statusOf(id)).toEqual({ status: "approved", price_list_id: s.wholesaleId });
  });

  it("refuses Retail, another business's list and an invalid id", async () => {
    const s = await seller();
    const other = await seller();
    const id = await customer(s, "Buyer");
    session.userId = s.userId;
    for (const listId of [s.retailId, other.wholesaleId, "not-a-uuid"]) {
      expect(await changeCustomerListAction(s.slug, id, listId)).toEqual({
        ok: false,
        error: "Choose one of your price lists.",
      });
    }
    expect(await statusOf(id)).toEqual({ status: "approved", price_list_id: s.resellerId });
  });

  it("refuses a buyer who is not approved, another business's buyer and staff", async () => {
    const s = await seller();
    const other = await seller();
    const open = await customer(s, "Open", "requested");
    const revoked = await customer(s, "Revoked", "revoked");
    const theirs = await customer(other, "Theirs");
    session.userId = s.userId;
    for (const id of [open, revoked, theirs]) {
      expect(await changeCustomerListAction(s.slug, id, s.wholesaleId)).toEqual({
        ok: false,
        error: "This customer was already revoked or changed.",
      });
    }
    expect(await changeCustomerListAction(other.slug, theirs, other.wholesaleId)).toEqual({
      ok: false,
      error: "This business was not found.",
    });
    expect(await statusOf(theirs)).toEqual({ status: "approved", price_list_id: other.resellerId });
    expect((await statusOf(open))!.status).toBe("requested");

    const mine = await customer(s, "Mine");
    session.userId = await addMember(s.businessId, "staff");
    expect(await changeCustomerListAction(s.slug, mine, s.wholesaleId)).toEqual({
      ok: false,
      error: "Only an owner can change customers.",
    });
    expect(await statusOf(mine)).toEqual({ status: "approved", price_list_id: s.resellerId });
  });
});

describe("revokeCustomerAction", () => {
  it("revokes an approved buyer once", async () => {
    const s = await seller();
    const id = await customer(s, "Buyer");
    session.userId = s.userId;
    expect(await revokeCustomerAction(s.slug, id)).toEqual({ ok: true });
    expect(await statusOf(id)).toEqual({ status: "revoked", price_list_id: null });
    expect(await revokeCustomerAction(s.slug, id)).toMatchObject({ ok: false });
    expect(await countCustomers(s.businessId, s.userId)).toEqual({ approved: 0, ended: 1 });
  });

  it("refuses another business's buyer, staff and signed-out people", async () => {
    const s = await seller();
    const other = await seller();
    const theirs = await customer(other, "Theirs");
    session.userId = s.userId;
    expect(await revokeCustomerAction(s.slug, theirs)).toMatchObject({ ok: false });
    expect(await revokeCustomerAction(other.slug, theirs)).toMatchObject({ ok: false });
    expect((await statusOf(theirs))!.status).toBe("approved");

    const mine = await customer(s, "Mine");
    session.userId = await addMember(s.businessId, "staff");
    expect(await revokeCustomerAction(s.slug, mine)).toEqual({
      ok: false,
      error: "Only an owner can change customers.",
    });
    session.userId = null;
    await expect(revokeCustomerAction(s.slug, mine)).rejects.toThrow("redirect:/sign-in");
    expect((await statusOf(mine))!.status).toBe("approved");
  });
});

describe("trade_access rules in the database", () => {
  it("refuses Retail and reviving a revoked buyer, even for the owner", async () => {
    const s = await seller();
    const approved = await customer(s, "Approved");
    const revoked = await customer(s, "Revoked", "revoked");
    await expect(
      withBusiness(s.businessId, s.userId, ({ tx }) =>
        tx.execute(
          sql`update trade_access set price_list_id = ${s.retailId} where id = ${approved}`,
        ),
      ),
    ).rejects.toThrow();
    await expect(
      withBusiness(s.businessId, s.userId, ({ tx }) =>
        tx.execute(
          sql`update trade_access set status = 'approved', price_list_id = ${s.resellerId} where id = ${revoked}`,
        ),
      ),
    ).rejects.toThrow();
    expect(await statusOf(approved)).toEqual({ status: "approved", price_list_id: s.resellerId });
    expect(await statusOf(revoked)).toEqual({ status: "revoked", price_list_id: null });
  });
});
