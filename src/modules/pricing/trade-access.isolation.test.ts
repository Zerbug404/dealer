import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withUser } from "@/lib/tenancy";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
} from "@/test/tenancy";
import { priceLists, tradeAccess } from "./schema";

// Cross-business tests for trade_access and its functions (docs/rules/tenancy.md,
// rules 6 and 7; docs/specs/M3-pricing.md).

type Business = Awaited<ReturnType<typeof createBusiness>>;

// The columns the app role may read (not requested_by or decided_by).
const readable = {
  id: tradeAccess.id,
  businessId: tradeAccess.businessId,
  buyerBusinessId: tradeAccess.buyerBusinessId,
  priceListId: tradeAccess.priceListId,
  status: tradeAccess.status,
  message: tradeAccess.message,
  decidedAt: tradeAccess.decidedAt,
};

async function seller() {
  const business = await createBusiness({ name: "Seller" });
  const [retail] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true })
    .returning();
  const [reseller] = await admin()
    .insert(priceLists)
    .values({
      businessId: business.businessId,
      name: "Reseller",
      label: "Reseller price",
      showRetailStrike: true,
    })
    .returning();
  return { ...business, retailId: retail!.id, resellerId: reseller!.id };
}

function request(userId: string, slug: string, buyerId: string, message: string | null = null) {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ status: string | null }>(
      sql`select app.request_trade_access(${slug}, ${buyerId}::uuid, ${message}) as status`,
    );
    return row!.status;
  });
}

function mine(userId: string, slug: string, buyerId: string) {
  return withUser(userId, ({ tx }) =>
    tx.execute<{ status: string; list_label: string | null; show_retail_strike: boolean | null }>(
      sql`select * from app.my_trade_access(${slug}, ${buyerId}::uuid)`,
    ),
  );
}

async function recordOf(sellerId: string, buyerId: string) {
  const [row] = await admin()
    .select()
    .from(tradeAccess)
    .where(
      sql`${tradeAccess.businessId} = ${sellerId} and ${tradeAccess.buyerBusinessId} = ${buyerId}`,
    );
  return row;
}

async function decide(owner: Business, id: string, set: Partial<typeof tradeAccess.$inferInsert>) {
  return asMember(owner, ({ tx }) =>
    tx.update(tradeAccess).set(set).where(eq(tradeAccess.id, id)).returning(readable),
  );
}

describe("trade_access requests", () => {
  it("keeps no message made only of spaces, tabs or new lines", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId, " \n\t ");
    expect((await recordOf(s.businessId, buyer.businessId))!.message).toBeNull();
  });

  it("a member of the buyer business sends a request; the record belongs to the seller", async () => {
    const s = await seller();
    const buyer = await createBusiness({ name: "Buyer" });
    expect(await request(buyer.userId, s.slug, buyer.businessId, "  We sell in Kandy ")).toBe(
      "requested",
    );
    const row = await recordOf(s.businessId, buyer.businessId);
    expect(row).toMatchObject({
      status: "requested",
      message: "We sell in Kandy",
      requestedBy: buyer.userId,
      priceListId: null,
      decidedAt: null,
    });
    // Staff of the buyer may ask too; a second request changes nothing.
    const staff = await addMember(buyer.businessId, "staff");
    expect(await request(staff, s.slug, buyer.businessId)).toBe("requested");
    expect((await recordOf(s.businessId, buyer.businessId))!.requestedBy).toBe(buyer.userId);
  });

  it("refuses callers who are not members of the buyer business", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    const stranger = await createUser();
    expect(await request(stranger.id, s.slug, buyer.businessId)).toBeNull();
    // A member of another business guessing the buyer's id.
    const other = await createBusiness();
    expect(await request(other.userId, s.slug, buyer.businessId)).toBeNull();
    expect(await recordOf(s.businessId, buyer.businessId)).toBeUndefined();
  });

  it("refuses requests to your own store, unknown or suspended stores, and from suspended buyers", async () => {
    const s = await seller();
    expect(await request(s.userId, s.slug, s.businessId)).toBeNull();
    const buyer = await createBusiness();
    expect(await request(buyer.userId, "no-such-store", buyer.businessId)).toBeNull();
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${s.businessId}`,
    );
    expect(await request(buyer.userId, s.slug, buyer.businessId)).toBeNull();
    await admin().execute(sql`update businesses set status = 'active' where id = ${s.businessId}`);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${buyer.businessId}`,
    );
    expect(await request(buyer.userId, s.slug, buyer.businessId)).toBeNull();
  });

  it("refuses inside a workspace transaction and messages over 500 characters", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    const status = await asMember(buyer, async ({ tx }) => {
      const [row] = await tx.execute<{ status: string | null }>(
        sql`select app.request_trade_access(${s.slug}, ${buyer.businessId}::uuid, null) as status`,
      );
      return row!.status;
    });
    expect(status).toBeNull();
    await expectDatabaseError(
      request(buyer.userId, s.slug, buyer.businessId, "x".repeat(501)),
      /message too long/,
    );
  });

  it("limits requests to 3 a day per seller and buyer", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    // Each round: request, then the seller declines and the decision is moved back
    // beyond the 7-day wait, so the next request reopens the record.
    for (let round = 0; round < 3; round++) {
      expect(await request(buyer.userId, s.slug, buyer.businessId)).toBe("requested");
      const row = await recordOf(s.businessId, buyer.businessId);
      await decide(s, row!.id, { status: "declined" });
      await admin().execute(
        sql`update trade_access set decided_at = now() - interval '8 days' where id = ${row!.id}`,
      );
    }
    expect(await request(buyer.userId, s.slug, buyer.businessId)).toBe("limited");
    expect((await recordOf(s.businessId, buyer.businessId))!.status).toBe("declined");
  });

  it("limits one person to 10 requests an hour across stores", async () => {
    const buyer = await createBusiness();
    for (let i = 0; i < 10; i++) {
      const s = await seller();
      expect(await request(buyer.userId, s.slug, buyer.businessId)).toBe("requested");
    }
    const last = await seller();
    expect(await request(buyer.userId, last.slug, buyer.businessId)).toBe("limited");
    expect(await recordOf(last.businessId, buyer.businessId)).toBeUndefined();
  });

  it("a declined buyer may ask again only 7 days after the decision", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    await decide(s, row!.id, { status: "declined" });
    expect(await request(buyer.userId, s.slug, buyer.businessId, "Again")).toBe("declined");
    await admin().execute(
      sql`update trade_access set decided_at = now() - interval '8 days' where id = ${row!.id}`,
    );
    expect(await request(buyer.userId, s.slug, buyer.businessId, "Again")).toBe("requested");
    expect(await recordOf(s.businessId, buyer.businessId)).toMatchObject({
      id: row!.id,
      status: "requested",
      message: "Again",
      decidedAt: null,
      decidedBy: null,
    });
  });
});

describe("trade_access for the seller", () => {
  it("owners see only their own business's records", async () => {
    const a = await seller();
    const b = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, a.slug, buyer.businessId);
    await request(buyer.userId, b.slug, buyer.businessId);
    const visible = await asMember(a, ({ tx }) =>
      tx.select({ businessId: tradeAccess.businessId }).from(tradeAccess),
    );
    expect(visible).toEqual([{ businessId: a.businessId }]);
    // The buyer business sees nothing in the table itself.
    const asBuyer = await asMember(buyer, ({ tx }) => tx.select(readable).from(tradeAccess));
    expect(asBuyer).toEqual([]);
    // Nor changes it, nor sees the seller among its own buyers.
    const row = await recordOf(a.businessId, buyer.businessId);
    expect(await decide(buyer, row!.id, { status: "declined" })).toEqual([]);
    expect((await recordOf(a.businessId, buyer.businessId))!.status).toBe("requested");
    const buyersOfBuyer = await asMember(buyer, ({ tx }) =>
      tx.execute(sql`select * from app.trade_buyers()`),
    );
    expect([...buyersOfBuyer]).toEqual([]);
    expect(await asGuest((tx) => tx.select(readable).from(tradeAccess))).toEqual([]);
  });

  it("staff of the seller cannot read or decide", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    const staff = { businessId: s.businessId, userId: await addMember(s.businessId, "staff") };
    expect(await asMember(staff, ({ tx }) => tx.select(readable).from(tradeAccess))).toEqual([]);
    const changed = await decide(staff as Business, row!.id, {
      status: "approved",
      priceListId: s.resellerId,
    });
    expect(changed).toEqual([]);
    expect((await recordOf(s.businessId, buyer.businessId))!.status).toBe("requested");
  });

  it("an owner of another business cannot change the record", async () => {
    const s = await seller();
    const other = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    expect(await decide(other, row!.id, { status: "declined" })).toEqual([]);
    // Nor approve it with their own list on the seller's record, nor read it.
    expect(
      await asMember(other, ({ tx }) =>
        tx.select(readable).from(tradeAccess).where(eq(tradeAccess.id, row!.id)),
      ),
    ).toEqual([]);
  });

  it("approves with the seller's own list, records who and when, then revokes", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    const [approved] = await decide(s, row!.id, { status: "approved", priceListId: s.resellerId });
    expect(approved).toMatchObject({ status: "approved" });
    expect(approved!.decidedAt).toBeInstanceOf(Date);
    expect((await recordOf(s.businessId, buyer.businessId))!.decidedBy).toBe(s.userId);
    // The seller can move an approved buyer to another of their lists.
    const [wholesale] = await admin()
      .insert(priceLists)
      .values({
        businessId: s.businessId,
        name: "Wholesale",
        label: "Wholesale",
        percentOffBp: 2_000,
      })
      .returning();
    const [moved] = await decide(s, row!.id, { priceListId: wholesale!.id });
    expect(moved).toMatchObject({ status: "approved", priceListId: wholesale!.id });
    // Who approved them, and when, stays.
    expect(moved!.decidedAt).toEqual(approved!.decidedAt);
    const [revoked] = await decide(s, row!.id, { status: "revoked", priceListId: null });
    expect(revoked).toMatchObject({ status: "revoked", priceListId: null });
  });

  it("refuses another business's list, Retail, and moves the rules forbid", async () => {
    const s = await seller();
    const other = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    await expectDatabaseError(
      decide(s, row!.id, { status: "approved", priceListId: other.resellerId }),
      /foreign key/,
    );
    await expectDatabaseError(
      decide(s, row!.id, { status: "approved", priceListId: s.retailId }),
      /other than Retail/,
    );
    await expectDatabaseError(decide(s, row!.id, { status: "approved" }), /check constraint/);
    await expectDatabaseError(decide(s, row!.id, { status: "revoked" }), /cannot go from/);
    await decide(s, row!.id, { status: "declined" });
    // Owners never reopen a request themselves.
    await expectDatabaseError(
      decide(s, row!.id, { status: "requested" }),
      /row-level security|cannot go from/,
    );
    // Columns other than the decision are not the seller's to change.
    for (const column of [
      "message",
      "business_id",
      "buyer_business_id",
      "requested_by",
      "requested_at",
      "decided_by",
      "decided_at",
    ]) {
      await expectDatabaseError(
        asMember(s, ({ tx }) =>
          tx.execute(
            sql`update trade_access set ${sql.identifier(column)} = ${sql.identifier(column)} where id = ${row!.id}`,
          ),
        ),
        /permission denied/,
      );
    }
    // Nor read who asked or who decided.
    await expectDatabaseError(
      asMember(s, ({ tx }) => tx.execute(sql`select requested_by from trade_access`)),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(s, ({ tx }) => tx.execute(sql`select decided_by from trade_access`)),
      /permission denied/,
    );
  });

  it("a list used by an approved buyer cannot be deleted", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    await decide(s, row!.id, { status: "approved", priceListId: s.resellerId });
    await expectDatabaseError(
      asMember(s, ({ tx }) => tx.delete(priceLists).where(eq(priceLists.id, s.resellerId))),
      /foreign key/,
    );
  });

  it("trade_buyers returns public fields of this seller's buyers to owners only", async () => {
    const s = await seller();
    const other = await seller();
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const otherBuyer = await createBusiness({ name: "Galle Traders" });
    await request(buyer.userId, s.slug, buyer.businessId);
    await request(otherBuyer.userId, other.slug, otherBuyer.businessId);
    const rows = await asMember(s, ({ tx }) => tx.execute(sql`select * from app.trade_buyers()`));
    expect([...rows]).toEqual([
      {
        id: buyer.businessId,
        name: "Kandy Traders",
        business_type: "wholesaler",
        city: "",
        whatsapp: "",
      },
    ]);
    const staff = { businessId: s.businessId, userId: await addMember(s.businessId, "staff") };
    const asStaff = await asMember(staff, ({ tx }) =>
      tx.execute(sql`select * from app.trade_buyers()`),
    );
    expect([...asStaff]).toEqual([]);
    expect([...(await asGuest((tx) => tx.execute(sql`select * from app.trade_buyers()`)))]).toEqual(
      [],
    );
  });
});

describe("my_trade_access", () => {
  it("shows the buyer their own status, and the label only while approved", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toEqual([]);
    await request(buyer.userId, s.slug, buyer.businessId);
    expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toMatchObject([
      { status: "requested", list_label: null, show_retail_strike: null },
    ]);
    const row = await recordOf(s.businessId, buyer.businessId);
    await decide(s, row!.id, { status: "approved", priceListId: s.resellerId });
    expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toMatchObject([
      { status: "approved", list_label: "Reseller price", show_retail_strike: true },
    ]);
    await decide(s, row!.id, { status: "revoked", priceListId: null });
    expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toMatchObject([
      { status: "revoked", list_label: null },
    ]);
  });

  it("shows nothing to people outside the buyer business or at another store", async () => {
    const s = await seller();
    const other = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    await decide(s, row!.id, { status: "approved", priceListId: s.resellerId });
    const stranger = await createBusiness();
    expect([...(await mine(stranger.userId, s.slug, buyer.businessId))]).toEqual([]);
    expect([...(await mine(s.userId, s.slug, buyer.businessId))]).toEqual([]);
    expect([...(await mine(buyer.userId, other.slug, buyer.businessId))]).toEqual([]);
    const guest = await asGuest((tx) =>
      tx.execute(sql`select * from app.my_trade_access(${s.slug}, ${buyer.businessId}::uuid)`),
    );
    expect([...guest]).toEqual([]);
  });

  it("shows nothing inside a workspace transaction or once either business is suspended", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await request(buyer.userId, s.slug, buyer.businessId);
    const row = await recordOf(s.businessId, buyer.businessId);
    await decide(s, row!.id, { status: "approved", priceListId: s.resellerId });
    const inWorkspace = await asMember(buyer, ({ tx }) =>
      tx.execute(sql`select * from app.my_trade_access(${s.slug}, ${buyer.businessId}::uuid)`),
    );
    expect([...inWorkspace]).toEqual([]);
    for (const id of [buyer.businessId, s.businessId]) {
      await admin().execute(sql`update businesses set status = 'suspended' where id = ${id}`);
      expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toEqual([]);
      await admin().execute(sql`update businesses set status = 'active' where id = ${id}`);
    }
    expect([...(await mine(buyer.userId, s.slug, buyer.businessId))]).toHaveLength(1);
  });

  it("the app role cannot call the helper or write the table directly", async () => {
    const s = await seller();
    const buyer = await createBusiness();
    await expectDatabaseError(
      asMember(buyer, ({ tx }) =>
        tx.execute(sql`select app.is_member_of(${buyer.businessId}::uuid)`),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(s, ({ tx }) =>
        tx
          .insert(tradeAccess)
          .values({ businessId: s.businessId, buyerBusinessId: buyer.businessId }),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(s, ({ tx }) => tx.delete(tradeAccess)),
      /permission denied/,
    );
  });
});
