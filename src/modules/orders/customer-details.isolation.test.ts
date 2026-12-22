import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withBusiness } from "@/lib/tenancy";
import { issueBill } from "@/modules/billing/bills";
import { order, type Business } from "@/test/orders";
import { addMember, admin, asGuest, createBusiness, expectDatabaseError } from "@/test/tenancy";
import { deleteCustomerDetailsAction } from "./customer-actions";
import { recordOrderShared } from "./order-detail";

// Deleting a guest's details (migration 0022, docs/specs/M6-launch.md): only the owner,
// only their own business, and no number, line or total ever changes.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

// The phone number and name src/test/orders.ts gives every order.
const phone = "94771234567";
const personal = /Nimal|94771234567|Main Street/;

let a: Business;
let b: Business;

beforeEach(async () => {
  a = await createBusiness({ name: "A" });
  b = await createBusiness({ name: "B" });
  session.userId = a.userId;
});

/** Everything the business's orders, bills and activity say, as one text per table. */
async function records(business: Business) {
  const read = async (table: string) =>
    JSON.stringify(
      await admin().execute(
        sql`select to_jsonb(t) - 'updated_at' as row from ${sql.identifier(table)} t
          where business_id = ${business.businessId} order by id`,
      ),
    );
  return {
    orders: await read("orders"),
    items: await read("order_items"),
    bills: await read("bills"),
    billItems: await read("bill_items"),
    activity: await read("order_activity"),
  };
}

async function amounts(business: Business) {
  return {
    orders: [
      ...(await admin().execute(sql`select id, number, number_prefix, token, status, subtotal,
          delivery_fee, discount, total, submitted_at, confirmed_at from orders
        where business_id = ${business.businessId} order by id`)),
    ],
    bills: [
      ...(await admin().execute(sql`select id, number, seller, footer, subtotal, vat, total,
          paid_total, payment_status, issued_at from bills
        where business_id = ${business.businessId} order by id`)),
    ],
  };
}

describe("deleting a guest's details", () => {
  it("removes them from every order and bill, and leaves every number, line and total", async () => {
    const billed = await order(a, { deliveryFee: 45_000, discount: 10_000 });
    await order(a, { status: "pending" });
    await issueBill(a.businessId, a.userId, billed.id);
    await admin().execute(
      sql`update orders set note = 'Call Nimal' where business_id = ${a.businessId}`,
    );
    await order(b);
    const before = await records(a);
    const money = await amounts(a);
    const other = await records(b);
    expect(before.orders).toMatch(personal);
    expect(before.bills).toMatch(personal);

    expect(await deleteCustomerDetailsAction(a.slug, phone, 2)).toEqual({ ok: true });

    const after = await records(a);
    for (const text of Object.values(after)) expect(text).not.toMatch(personal);
    expect(after.items).toBe(before.items);
    expect(after.billItems).toBe(before.billItems);
    expect(await amounts(a)).toEqual(money);
    const activity = await admin().execute(sql`select actor_user_id from order_activity
      where business_id = ${a.businessId} and kind = 'customer_deleted'`);
    expect(activity.map((row) => row.actor_user_id)).toEqual([a.userId, a.userId]);
    // B has a customer with the same number.
    expect(await records(b)).toEqual(other);
    // A second time there is nothing left to delete.
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toMatchObject({ ok: false });
  });

  it("changes nothing when the guest has ordered again since the owner looked", async () => {
    const billed = await order(a);
    await issueBill(a.businessId, a.userId, billed.id);
    await order(a, { status: "pending" });
    const before = await records(a);
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toEqual({
      ok: false,
      error: expect.stringContaining("have changed"),
    });
    for (const shown of [0, 1.5, "2", undefined]) {
      expect(await deleteCustomerDetailsAction(a.slug, phone, shown)).toMatchObject({ ok: false });
    }
    expect(await records(a)).toEqual(before);
    expect(await deleteCustomerDetailsAction(a.slug, phone, 2)).toEqual({ ok: true });
  });

  it("unlinks a guest who was signed in when they ordered", async () => {
    const { id } = await order(a);
    await admin().execute(sql`update orders set buyer_user_id = ${b.userId} where id = ${id}`);
    await admin()
      .execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
      values (${a.businessId}, ${id}, ${b.userId}, 'created')`);
    await deleteCustomerDetailsAction(a.slug, phone, 1);
    for (const text of Object.values(await records(a))) expect(text).not.toContain(b.userId);
  });

  it("leaves orders placed for a buying business", async () => {
    const buyer = await createBusiness({ name: "Buyer" });
    const { id } = await order(a);
    await admin().execute(sql`update orders set source = 'business',
      buyer_business_id = ${buyer.businessId} where id = ${id}`);
    await issueBill(a.businessId, a.userId, id);
    const before = await records(a);
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toMatchObject({ ok: false });
    expect(await records(a)).toEqual(before);
  });

  it("can still bill a confirmed order afterwards, but not send it on WhatsApp", async () => {
    const { id } = await order(a);
    await deleteCustomerDetailsAction(a.slug, phone, 1);
    await issueBill(a.businessId, a.userId, id);
    expect((await records(a)).bills).toContain("Deleted customer");
    await expect(recordOrderShared(a.businessId, a.userId, id)).rejects.toThrow(/WhatsApp/);
  });

  it("refuses staff, other businesses, guests and a suspended business", async () => {
    await order(a);
    const before = await records(a);
    session.userId = await addMember(a.businessId, "staff");
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toEqual({
      ok: false,
      error: "Only an owner can delete customer details.",
    });
    const staff = session.userId;
    session.userId = b.userId;
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toMatchObject({ ok: false });
    session.userId = null;
    await expect(deleteCustomerDetailsAction(a.slug, phone, 1)).rejects.toThrow("signed out");

    // The database refuses them too, whatever the app does.
    for (const fn of ["delete_guest_order_details", "delete_guest_bill_details"]) {
      const call = sql`select app.${sql.identifier(fn)}(${phone})`;
      await expectDatabaseError(
        withBusiness(a.businessId, staff, ({ tx }) => tx.execute(call)),
        /not an owner/,
      );
      await expectDatabaseError(
        asGuest((tx) => tx.execute(call)),
        /not an owner/,
      );
    }
    await admin().execute(sql`update businesses set status = 'suspended'
      where id = ${a.businessId}`);
    session.userId = a.userId;
    expect(await deleteCustomerDetailsAction(a.slug, phone, 1)).toMatchObject({ ok: false });
    expect(await records(a)).toEqual(before);
  });
});

describe("what the database still refuses", () => {
  it("does not let anyone rewrite a bill's buyer or half-delete an order", async () => {
    const { id } = await order(a);
    await issueBill(a.businessId, a.userId, id);
    await expectDatabaseError(
      admin().execute(
        sql`update bills set buyer = '{"name": "Someone else"}' where order_id = ${id}`,
      ),
      /does not change after issue/,
    );
    await expectDatabaseError(
      admin().execute(sql`update bills set buyer = '{"name": "Deleted customer"}', footer = 'x'
        where order_id = ${id}`),
      /does not change after issue/,
    );
    await expectDatabaseError(
      admin().execute(sql`update orders set customer_phone = '' where id = ${id}`),
      /orders_deleted_customer_check/,
    );
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`update orders set customer_name = 'Someone else' where id = ${id}`),
      ),
      /permission denied/,
    );
  });
});
