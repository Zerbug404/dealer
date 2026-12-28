// Test support: orders written straight into the database (as the owner role), so bill
// tests do not depend on the storefront checkout. Test code only.
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { admin, type createBusiness } from "@/test/tenancy";

export type Business = Awaited<ReturnType<typeof createBusiness>>;

/** An order of 2 lamps (Rs 1,000) and 12 bulbs (Rs 3.33), confirmed unless said otherwise. */
export async function order(
  business: Business,
  {
    status = "confirmed",
    deliveryFee = 0,
    discount = 0,
    units = [null, null],
  }: {
    status?: string;
    deliveryFee?: number;
    discount?: number;
    /** What the lamps and the bulbs were counted in; null as on orders from before 0031. */
    units?: [string | null, string | null];
  } = {},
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
          variant_label, sku, unit_price, quantity, line_total, position, unit)
        values (${business.businessId}, ${id}, 'Lamp', 'Size L', 'LMP-1', 100000, 2, 200000, 1, ${units[0]}),
          (${business.businessId}, ${id}, 'Bulb', '', 'BLB-1', 333, 12, 3996, 2, ${units[1]})`);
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
