import { sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { order, type Business } from "@/test/orders";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { exportCustomersAction } from "./customer-export-actions";
import { countOrderCustomers, figuresByBuyer, listOrderCustomers } from "./order-customers";

// Guests and the customers export (docs/specs/M6-launch.md, ticket 7): owners only, and
// only their own business's customers.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));

let a: Business;
let b: Business;

beforeEach(async () => {
  a = await createBusiness({ name: "A" });
  b = await createBusiness({ name: "B" });
  session.userId = a.userId;
});

/** An approved trade buyer of `seller` named `name`. */
async function approvedBuyer(seller: Business, name: string) {
  const buyer = await createBusiness({ name });
  await admin().execute(sql`insert into price_lists (business_id, name, label)
    values (${seller.businessId}, ${`List for ${name}`}, 'Reseller')`);
  await admin().execute(sql`insert into trade_access
      (business_id, buyer_business_id, status, price_list_id, decided_at)
    select ${seller.businessId}, ${buyer.businessId}, 'approved', id, now() from price_lists
    where business_id = ${seller.businessId} and name = ${`List for ${name}`}`);
  return buyer;
}

it("counts one guest per number, under the details of the newest order", async () => {
  const first = await order(a);
  await admin().execute(sql`update orders set submitted_at = now() - interval '3 days',
    customer_name = 'Old name' where id = ${first.id}`);
  await order(a);
  const other = await order(a);
  await admin().execute(sql`update orders set customer_phone = '94770000001',
    submitted_at = now() - interval '1 day' where id = ${other.id}`);
  await order(b);
  const guests = await listOrderCustomers(a.businessId, a.userId, { guestsOnly: true, limit: 10 });
  expect(guests.map((guest) => [guest.name, guest.phone, guest.orders])).toEqual([
    ["Nimal Perera", "94771234567", 2],
    ["Nimal Perera", "94770000001", 1],
  ]);
  expect(guests[0]).toMatchObject({ shopName: "Nimal Stores", address: "12 Main Street, Kandy" });
  expect(await countOrderCustomers(a.businessId, a.userId)).toEqual({ guests: 2, any: true });
});

it("finds one guest by number, with only this business's guest orders and open ones", async () => {
  for (const status of ["pending", "confirmed", "completed", "declined"] as const) {
    const { id } = await order(a, { status: status === "completed" ? "confirmed" : "pending" });
    if (status === "pending") continue;
    await admin().execute(sql`update orders set status = ${status},
      decline_reason = ${status === "declined" ? "Out of stock" : null} where id = ${id}`);
  }
  const other = await order(a);
  await admin().execute(
    sql`update orders set customer_phone = '94770000001' where id = ${other.id}`,
  );
  const business = await order(a);
  await admin().execute(sql`update orders set source = 'business',
    buyer_business_id = ${b.businessId} where id = ${business.id}`);
  await order(b);
  const found = await listOrderCustomers(a.businessId, a.userId, {
    guestsOnly: true,
    phone: "94771234567",
    limit: 1,
  });
  expect(found).toMatchObject([
    { phone: "94771234567", orders: 4, openOrders: 2, confirmedTotal: 407_992 },
  ]);
});

it("adds up what each buying business ordered here, and nowhere else", async () => {
  const buyer = await approvedBuyer(a, "Kandy Traders");
  const quiet = await approvedBuyer(a, "Galle Hardware");
  const from = async (seller: Business, buyerId: string, status: string, daysAgo: number) => {
    const { id } = await order(seller, { status });
    await admin().execute(sql`update orders set source = 'business',
      buyer_business_id = ${buyerId},
      submitted_at = '2026-12-20T00:00:00Z'::timestamptz - make_interval(days => ${daysAgo})
      where id = ${id}`);
  };
  await from(a, buyer.businessId, "confirmed", 5);
  await from(a, buyer.businessId, "completed", 4);
  await from(a, buyer.businessId, "cancelled", 3);
  await from(a, buyer.businessId, "pending", 2);
  // The same buyer orders more, and later, from another store; a guest orders here.
  await from(b, buyer.businessId, "confirmed", 0);
  await order(a);
  const ids = [buyer.businessId, quiet.businessId, a.businessId];
  expect([...(await figuresByBuyer(a.businessId, a.userId, ids))]).toEqual([
    [
      buyer.businessId,
      { orders: 4, confirmedTotal: 407_992, lastOrderAt: new Date("2026-12-18T00:00:00Z") },
    ],
  ]);
  expect((await figuresByBuyer(b.businessId, b.userId, ids)).get(buyer.businessId)).toMatchObject({
    orders: 1,
    confirmedTotal: 203_996,
  });
  expect(await figuresByBuyer(a.businessId, a.userId, [])).toEqual(new Map());
});

it("exports guests, buying businesses and trade buyers who have not ordered", async () => {
  await order(a);
  const buyer = await approvedBuyer(a, "Kandy Traders");
  await approvedBuyer(a, "Galle Hardware");
  const placed = await order(a);
  await admin().execute(sql`update orders set source = 'business',
    buyer_business_id = ${buyer.businessId}, customer_name = 'Ruwan', shop_name = null,
    submitted_at = now() - interval '1 day' where id = ${placed.id}`);
  await order(b);
  await approvedBuyer(b, "Elsewhere");
  const result = await exportCustomersAction(a.slug);
  if (!result.ok) throw new Error(result.error);
  expect(result.rows.map((row) => row.slice(0, 7))).toEqual([
    ["Nimal Perera", "Nimal Stores", "Guest", "94771234567", "12 Main Street, Kandy", "", "1"],
    [
      "Ruwan",
      "Kandy Traders",
      "Business",
      "94771234567",
      "12 Main Street, Kandy",
      "List for Kandy Traders",
      "1",
    ],
    ["Galle Hardware", "Galle Hardware", "Business", "", "", "List for Galle Hardware", "0"],
  ]);
  expect(result.rows.every((row) => row.length === result.headers.length)).toBe(true);
});

it("refuses staff, other businesses and signed-out people", async () => {
  await order(a);
  const staff = await addMember(a.businessId, "staff");
  await expect(countOrderCustomers(a.businessId, staff)).rejects.toThrow(ForbiddenError);
  await expect(listOrderCustomers(a.businessId, staff, { limit: 5 })).rejects.toThrow(
    ForbiddenError,
  );
  await expect(listOrderCustomers(a.businessId, b.userId, { limit: 5 })).rejects.toThrow(
    NotFoundError,
  );
  await expect(figuresByBuyer(a.businessId, staff, [b.businessId])).rejects.toThrow(ForbiddenError);
  await expect(figuresByBuyer(a.businessId, b.userId, [b.businessId])).rejects.toThrow(
    NotFoundError,
  );
  session.userId = staff;
  expect(await exportCustomersAction(a.slug)).toEqual({
    ok: false,
    error: "Only an owner can export customers.",
  });
  session.userId = b.userId;
  expect(await exportCustomersAction(a.slug)).toMatchObject({ ok: false });
  session.userId = null;
  await expect(exportCustomersAction(a.slug)).rejects.toThrow("signed out");
});
