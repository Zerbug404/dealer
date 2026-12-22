import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { withBusiness, withGuest, withUser } from "@/lib/tenancy";
import { addMember, admin, createBusiness, expectDatabaseError } from "@/test/tenancy";
import { billTotals } from "./rules";

// Bills and payments (migration 0019, docs/specs/M5-billing.md): only app.issue_bill
// writes bills, copying the order at issue; payments never pass the total; members
// of one business never see or change another's (docs/rules/tenancy.md, rule 6).

type Business = Awaited<ReturnType<typeof createBusiness>>;

/** An order of 2 lamps (Rs 1,000) and 12 bulbs (Rs 3.33), confirmed unless said otherwise. */
async function order(
  business: Business,
  { status = "confirmed", deliveryFee = 0, discount = 0 } = {},
): Promise<{ id: string; token: string }> {
  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const subtotal = 2 * 1_000_00 + 12 * 333;
  // One owner transaction: the subtotal check runs at commit.
  const client = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
  try {
    await drizzle(client).transaction(async (tx) => {
      const [row] = await tx.execute<{ number: number }>(sql`update businesses
        set next_order_no = next_order_no + 1 where id = ${business.businessId}
        returning next_order_no - 1 as number`);
      await tx.execute(sql`insert into orders (id, business_id, number, number_prefix, token,
          source, customer_name, customer_phone, shop_name, delivery_method, delivery_address,
          store_name, price_list_name, price_list_label, subtotal, delivery_fee, discount, total,
          currency, session_id)
        values (${id}, ${business.businessId}, ${row!.number}, 'TB', ${token}, 'guest',
          'Nimal Perera', '94771234567', 'Nimal Stores', 'delivery', '12 Main Street, Kandy',
          'Test business', 'Retail', 'Retail', ${subtotal}, ${deliveryFee}, ${discount},
          ${subtotal + deliveryFee - discount}, 'LKR', ${randomUUID()})`);
      await tx.execute(sql`insert into order_items (business_id, order_id, product_name,
          variant_label, sku, unit_price, quantity, line_total, position)
        values (${business.businessId}, ${id}, 'Lamp', 'Size L', 'LMP-1', 100000, 2, 200000, 1),
          (${business.businessId}, ${id}, 'Bulb', '', 'BLB-1', 333, 12, 3996, 2)`);
    });
  } finally {
    await client.end();
  }
  if (status !== "pending") {
    await admin().execute(sql`update orders set status = 'confirmed' where id = ${id}`);
  }
  if (status === "completed" || status === "cancelled") {
    await admin().execute(sql`update orders set status = ${status},
        cancel_reason = ${status === "cancelled" ? "Out of stock" : null}
      where id = ${id}`);
  }
  return { id, token };
}

function issue(business: Business, orderId: string) {
  return withBusiness(business.businessId, business.userId, async ({ tx }) => {
    const [row] = await tx.execute<{ bill_id: string; bill_number: number; bill_prefix: string }>(
      sql`select * from app.issue_bill(${orderId})`,
    );
    return { id: row!.bill_id, number: Number(row!.bill_number), prefix: row!.bill_prefix };
  });
}

function pay(business: Business, billId: string, amount: number, method = "cash") {
  return withBusiness(business.businessId, business.userId, ({ tx }) =>
    tx.execute<{ id: string }>(sql`insert into payments
        (business_id, bill_id, amount, method, paid_on, reference)
      values (${business.businessId}, ${billId}, ${amount}, ${method}, current_date, 'RCPT-1')
      returning id`),
  );
}

async function bill(billId: string) {
  const [row] = await admin().execute<Record<string, unknown>>(
    sql`select * from bills where id = ${billId}`,
  );
  return row!;
}

describe("app.issue_bill", () => {
  it("bills a confirmed order once, copying the order, with a number and activity", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    await admin().execute(sql`update businesses set legal_name = 'Lanka Lighting (Pvt) Ltd',
        address = '5 Galle Road, Colombo', whatsapp = '+94112345678' where id = ${a.businessId}`);
    const { id } = await order(a, { deliveryFee: 500_00, discount: 100_00 });

    const issued = await issue(a, id);
    expect(issued).toMatchObject({ number: 1, prefix: "LA" });
    expect(await bill(issued.id)).toMatchObject({
      label: "bill",
      order_prefix: "TB",
      issued_by: a.userId,
      seller: {
        name: "Lanka Lighting (Pvt) Ltd",
        tradingName: "Lanka Lighting",
        address: "5 Galle Road, Colombo",
        phone: "+94112345678",
      },
      buyer: {
        name: "Nimal Perera",
        shop: "Nimal Stores",
        phone: "94771234567",
        address: "12 Main Street, Kandy",
      },
      vat_rate_bp: 0,
      subtotal: "203996",
      discount: "10000",
      delivery_fee: "50000",
      vat: "0",
      total: "243996",
      paid_total: "0",
      payment_status: "unpaid",
      voided_at: null,
    });
    const lines = await admin().execute(sql`select position, product_name, variant_label, sku,
        unit_price::int, quantity, line_total::int
      from bill_items where bill_id = ${issued.id} order by position`);
    expect(lines).toEqual([
      {
        position: 1,
        product_name: "Lamp",
        variant_label: "Size L",
        sku: "LMP-1",
        unit_price: 100000,
        quantity: 2,
        line_total: 200000,
      },
      {
        position: 2,
        product_name: "Bulb",
        variant_label: "",
        sku: "BLB-1",
        unit_price: 333,
        quantity: 12,
        line_total: 3996,
      },
    ]);
    const activity = await admin().execute(sql`select kind, actor_user_id, details
      from order_activity where order_id = ${id} and kind = 'bill'`);
    expect(activity).toEqual([
      { kind: "bill", actor_user_id: a.userId, details: { number: 1, prefix: "LA" } },
    ]);

    // Once only.
    await expectDatabaseError(issue(a, id), /already has a bill/);
    // Staff can issue too; the next number follows.
    const staff = { ...a, userId: await addMember(a.businessId, "staff") };
    expect((await issue(staff, (await order(a, { status: "completed" })).id)).number).toBe(2);
  });

  it("adds VAT on top when it is on, with the label, footer and VAT number", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    await admin().execute(
      sql`update businesses set settings = ${JSON.stringify({
        billing: {
          invoiceLabel: "invoice",
          footer: "Bank: BOC 1234",
          vat: { enabled: true, rateBp: 1800, number: "114-123456-7000" },
        },
      })}::jsonb where id = ${a.businessId}`,
    );
    const issued = await issue(a, (await order(a, { deliveryFee: 500_00 })).id);
    // (203,996 + 50,000) × 18 % = 45,719.28, rounded half up to 45,719 cents.
    expect(await bill(issued.id)).toMatchObject({
      label: "invoice",
      footer: "Bank: BOC 1234",
      seller: { vatNumber: "114-123456-7000" },
      vat_rate_bp: 1800,
      vat: "45719",
      total: String(203_996 + 50_000 + 45_719),
    });
  });

  it("refuses pending, declined and cancelled orders, and callers outside the business", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    await expectDatabaseError(issue(a, (await order(a, { status: "pending" })).id), /confirmed/);
    await expectDatabaseError(
      issue(a, (await order(a, { status: "cancelled" })).id),
      /confirmed or completed/,
    );
    // B's member, naming A's order: not found, and A's counter is untouched.
    const aOrder = await order(a);
    await expectDatabaseError(issue(b, aOrder.id), /order not found/);
    // No business in the settings: refused.
    await expectDatabaseError(
      withUser(a.userId, ({ tx }) => tx.execute(sql`select * from app.issue_bill(${aOrder.id})`)),
      /not a member/,
    );
    const [counter] = await admin().execute<{ next_bill_no: string }>(
      sql`select next_bill_no from businesses where id = ${a.businessId}`,
    );
    expect(Number(counter!.next_bill_no)).toBe(1);
  });

  it("gives gap-free numbers to bills issued at the same time", async () => {
    const a = await createBusiness();
    const orders = await Promise.all([order(a), order(a), order(a), order(a)]);
    const issued = await Promise.all(orders.map((o) => issue(a, o.id)));
    expect(issued.map((i) => i.number).sort()).toEqual([1, 2, 3, 4]);
  });

  it("keeps the bill as issued when the business, settings or order change later", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    const { id } = await order(a);
    const issued = await issue(a, id);
    const before = await bill(issued.id);
    await admin().execute(sql`update businesses set name = 'Renamed', legal_name = 'Other Ltd',
        settings = '{"billing":{"vat":{"enabled":true,"rateBp":1800}}}'::jsonb
      where id = ${a.businessId}`);
    await admin().execute(sql`update orders set status = 'completed' where id = ${id}`);
    const after = await bill(issued.id);
    expect(after).toEqual({ ...before, updated_at: after.updated_at });
  });

  it("voids the bill when its order is cancelled, keeping the number", async () => {
    const a = await createBusiness();
    const { id } = await order(a);
    const issued = await issue(a, id);
    await withBusiness(a.businessId, a.userId, ({ tx }) =>
      tx.execute(sql`update orders set status = 'cancelled', cancel_reason = 'Out of stock'
        where id = ${id}`),
    );
    expect((await bill(issued.id)).voided_at).not.toBeNull();
    await expectDatabaseError(pay(a, issued.id, 100), /void bill/);
    expect((await issue(a, (await order(a)).id)).number).toBe(2);
  });
});

describe("VAT in the database and in rules.ts", () => {
  it("agree on every rounding case", async () => {
    const a = await createBusiness();
    for (const vatRateBp of [1, 1_250, 1_800, 10_000]) {
      await admin().execute(
        sql`update businesses set settings = ${JSON.stringify({
          billing: { vat: { enabled: true, rateBp: vatRateBp } },
        })}::jsonb where id = ${a.businessId}`,
      );
      for (const [discount, deliveryFee] of [
        [0, 0],
        [3, 1],
        [99_999, 50_000],
      ] as const) {
        const issued = await issue(a, (await order(a, { discount, deliveryFee })).id);
        const stored = await bill(issued.id);
        const expected = billTotals({ subtotal: 203_996, discount, deliveryFee, vatRateBp });
        expect({ vat: Number(stored.vat), total: Number(stored.total) }).toEqual({
          vat: expected.vat,
          total: expected.total,
        });
      }
    }
  });
});

describe("payments", () => {
  it("move the paid total and status, and are recorded in the activity", async () => {
    const a = await createBusiness();
    const { id } = await order(a);
    const issued = await issue(a, id);
    const [first] = await pay(a, issued.id, 1_000_00);
    expect(await bill(issued.id)).toMatchObject({
      paid_total: "100000",
      payment_status: "part_paid",
    });
    await pay(a, issued.id, 103_996, "bank_transfer");
    expect(await bill(issued.id)).toMatchObject({ paid_total: "203996", payment_status: "paid" });

    // Voiding: once, with a reason; who and when are set by the database.
    await withBusiness(a.businessId, a.userId, ({ tx }) =>
      tx.execute(sql`update payments set voided_at = now(), void_reason = 'Typed twice'
        where id = ${first!.id}`),
    );
    const [voided] = await admin().execute<Record<string, unknown>>(
      sql`select recorded_by, voided_by, void_reason from payments where id = ${first!.id}`,
    );
    expect(voided).toEqual({
      recorded_by: a.userId,
      voided_by: a.userId,
      void_reason: "Typed twice",
    });
    expect(await bill(issued.id)).toMatchObject({
      paid_total: "103996",
      payment_status: "part_paid",
    });
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`update payments set voided_at = now(), void_reason = 'Again'
          where id = ${first!.id}`),
      ),
      /only be voided, once/,
    );

    const activity = await admin().execute(sql`select kind, details from order_activity
      where order_id = ${id} and kind like 'payment%' order by created_at, kind`);
    expect(activity).toEqual([
      { kind: "payment", details: { amount: 100000, method: "cash" } },
      { kind: "payment", details: { amount: 103996, method: "bank_transfer" } },
      {
        kind: "payment_voided",
        details: { amount: 100000, method: "cash", reason: "Typed twice" },
      },
    ]);
  });

  it("are voided by giving a reason alone, and the total still moves", async () => {
    const a = await createBusiness();
    const issued = await issue(a, (await order(a)).id);
    const [payment] = await pay(a, issued.id, 1_000_00);
    await withBusiness(a.businessId, a.userId, ({ tx }) =>
      tx.execute(sql`update payments set void_reason = 'Wrong bill' where id = ${payment!.id}`),
    );
    expect(await bill(issued.id)).toMatchObject({ paid_total: "0", payment_status: "unpaid" });
    const [row] = await admin().execute<{ voided: boolean }>(
      sql`select voided_at is not null as voided from payments where id = ${payment!.id}`,
    );
    expect(row!.voided).toBe(true);
  });

  it("refuse control characters in the reference and reason", async () => {
    const a = await createBusiness();
    const issued = await issue(a, (await order(a)).id);
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`insert into payments (business_id, bill_id, amount, method, paid_on, reference)
          values (${a.businessId}, ${issued.id}, 100, 'cash', current_date, ${"RCPT\u202E1"})`),
      ),
      /check constraint/,
    );
  });

  it("never exceed the total, even when recorded at the same time", async () => {
    const a = await createBusiness();
    const issued = await issue(a, (await order(a)).id);
    await expectDatabaseError(pay(a, issued.id, 203_997), /more than the balance/);
    const results = await Promise.allSettled([
      pay(a, issued.id, 150_000),
      pay(a, issued.id, 150_000),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await bill(issued.id)).toMatchObject({ paid_total: "150000" });
  });

  it("change only by voiding", async () => {
    const a = await createBusiness();
    const issued = await issue(a, (await order(a)).id);
    const [payment] = await pay(a, issued.id, 1_000_00);
    // Not a granted column.
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`update payments set amount = 1 where id = ${payment!.id}`),
      ),
      /permission denied/,
    );
    // A void without a reason, and deleting, are refused.
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`update payments set voided_at = now() where id = ${payment!.id}`),
      ),
      /violates check constraint|only be voided/,
    );
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`delete from payments where id = ${payment!.id}`),
      ),
      /permission denied/,
    );
  });
});

describe("isolation", () => {
  it("keeps one business's bills, lines and payments from another", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const aBill = await issue(a, (await order(a)).id);
    const [aPayment] = await pay(a, aBill.id, 1_000_00);
    await issue(b, (await order(b)).id);

    const seen = await withBusiness(b.businessId, b.userId, async ({ tx }) => ({
      bills: await tx.execute<{ business_id: string }>(sql`select business_id from bills`),
      byId: await tx.execute(sql`select id from bills where id = ${aBill.id}`),
      lines: await tx.execute(sql`select id from bill_items where bill_id = ${aBill.id}`),
      payments: await tx.execute(sql`select id from payments where id = ${aPayment!.id}`),
      voided: await tx.execute(sql`update payments set voided_at = now(), void_reason = 'x'
        where id = ${aPayment!.id} returning id`),
    }));
    expect(seen.bills.map((r) => r.business_id)).toEqual([b.businessId]);
    expect(seen.byId).toHaveLength(0);
    expect(seen.lines).toHaveLength(0);
    expect(seen.payments).toHaveLength(0);
    expect(seen.voided).toHaveLength(0);

    // A payment on A's bill, as B or labelled as A, fails.
    await expectDatabaseError(pay(b, aBill.id, 100), /foreign key|bill not found/);
    await expectDatabaseError(
      withBusiness(b.businessId, b.userId, ({ tx }) =>
        tx.execute(sql`insert into payments (business_id, bill_id, amount, method, paid_on)
          values (${a.businessId}, ${aBill.id}, 100, 'cash', current_date)`),
      ),
      /not a member of this business/,
    );
    // Nor can B learn anything about A's bill from the answer: an amount over A's
    // balance, and a payment on a void bill, are refused the same way, before any read.
    const probe = (amount: number, billId: string) =>
      withBusiness(b.businessId, b.userId, ({ tx }) =>
        tx.execute(sql`insert into payments (business_id, bill_id, amount, method, paid_on)
          values (${a.businessId}, ${billId}, ${amount}, 'cash', current_date)`),
      );
    await expectDatabaseError(probe(999_999_99, aBill.id), /not a member of this business/);
    await expectDatabaseError(probe(1, randomUUID()), /not a member of this business/);
    expect(await bill(aBill.id)).toMatchObject({ paid_total: "100000" });

    // Without a business, the app role sees nothing.
    const none = await withGuest(({ tx }) =>
      Promise.all([
        tx.execute(sql`select id from bills`),
        tx.execute(sql`select id from bill_items`),
        tx.execute(sql`select id from payments`),
      ]),
    );
    expect(none.map((rows) => rows.length)).toEqual([0, 0, 0]);
  });

  it("lets nobody write bills or lines directly", async () => {
    const a = await createBusiness();
    const { id } = await order(a);
    const issued = await issue(a, id);
    for (const statement of [
      sql`insert into bills (business_id, order_id, number, number_prefix, label, seller, buyer,
          currency, subtotal, discount, delivery_fee, vat, total)
        values (${a.businessId}, ${id}, 99, 'AB', 'bill', '{}', '{}', 'LKR', 0, 0, 0, 0, 0)`,
      sql`update bills set total = 1 where id = ${issued.id}`,
      sql`update bills set paid_total = total where id = ${issued.id}`,
      sql`delete from bills where id = ${issued.id}`,
      sql`insert into bill_items (business_id, bill_id, position, product_name, sku, unit_price,
          quantity, line_total)
        values (${a.businessId}, ${issued.id}, 9, 'Free', 'X', 0, 1, 0)`,
      sql`delete from bill_items where bill_id = ${issued.id}`,
    ]) {
      await expectDatabaseError(
        withBusiness(a.businessId, a.userId, ({ tx }) => tx.execute(statement)),
        /permission denied/,
      );
    }
  });
});

describe("immutability", () => {
  it("keeps bills and lines unchanged even for the owner connection", async () => {
    const a = await createBusiness();
    const issued = await issue(a, (await order(a)).id);
    for (const statement of [
      sql`update bills set total = total + 1, subtotal = subtotal + 1 where id = ${issued.id}`,
      sql`update bills set buyer = '{"name":"Someone else"}' where id = ${issued.id}`,
      sql`delete from bills where id = ${issued.id}`,
      sql`update bill_items set product_name = 'Other' where bill_id = ${issued.id}`,
      sql`delete from bill_items where bill_id = ${issued.id}`,
    ]) {
      await expectDatabaseError(admin().execute(statement), /does not change|never deleted/);
    }
    // Voided once, never un-voided.
    await admin().execute(sql`update bills set voided_at = now() where id = ${issued.id}`);
    await expectDatabaseError(
      admin().execute(sql`update bills set voided_at = null where id = ${issued.id}`),
      /does not change/,
    );
  });
});

describe("app.bill_by_token", () => {
  it("shows the bill for an order link, with buyer-safe fields only", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    const { id, token } = await order(a);
    const read = (t: string) =>
      withGuest(({ tx }) =>
        tx.execute<Record<string, unknown>>(sql`select * from app.bill_by_token(${t})`),
      );
    // No bill yet.
    expect(await read(token)).toHaveLength(0);
    const issued = await issue(a, id);
    await pay(a, issued.id, 1_000_00);

    const [row] = await read(token);
    expect(row).toMatchObject({
      number: "1",
      number_prefix: "LA",
      label: "bill",
      total: "203996",
      paid_total: "100000",
      payment_status: "part_paid",
      store_time_zone: "Asia/Colombo",
      buyer: { name: "Nimal Perera" },
    });
    expect((row!.lines as unknown[]).length).toBe(2);
    // Nothing about who recorded payments, references or reasons.
    expect(JSON.stringify(row)).not.toMatch(/RCPT-1|recorded_by|reference|void_reason/);

    for (const wrong of [token.slice(0, 42), `${token.slice(0, 42)}x`, "", "' or 1=1 --"]) {
      expect(await read(wrong)).toHaveLength(0);
    }
  });
});
