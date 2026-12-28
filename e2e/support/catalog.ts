import { randomUUID } from "node:crypto";
import postgres from "postgres";

/**
 * Adds products straight to the local database, for tests of screens that list
 * them. Uses DATABASE_ADMIN_URL, which playwright.config.ts limits to this computer.
 */
export async function seedProducts(
  slug: string,
  products: {
    name: string;
    sku: string;
    price: number;
    stock?: number | null;
    hidden?: boolean;
    unit?: string;
    minOrderQty?: number;
    packSize?: number;
  }[],
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [business] = await sql<{ id: string }[]>`select id from businesses where slug = ${slug}`;
    if (!business) throw new Error(`No business ${slug}`);
    for (const [index, product] of products.entries()) {
      const [row] = await sql<{ id: string }[]>`
        insert into products (business_id, name, status, unit, min_order_qty, pack_size, created_at)
        values (${business.id}, ${product.name}, ${product.hidden ? "hidden" : "active"},
          ${product.unit ?? "piece"}, ${product.minOrderQty ?? 1}, ${product.packSize ?? 1},
          now() - make_interval(secs => ${index}))
        returning id`;
      await sql`
        insert into product_variants (business_id, product_id, sku, retail_price, stock_qty, low_stock_level)
        values (${business.id}, ${row!.id}, ${product.sku}, ${product.price}, ${product.stock ?? null}, 5)`;
    }
  } finally {
    await sql.end();
  }
}

/** Adds one active product with options (for example Size) and one variant per entry. */
export async function seedProductWithOptions(
  slug: string,
  product: {
    name: string;
    optionNames: string[];
    minOrderQty?: number;
    description?: string;
    variants: {
      sku: string;
      price: number;
      options: Record<string, string>;
      stock?: number | null;
    }[];
  },
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [business] = await sql<{ id: string }[]>`select id from businesses where slug = ${slug}`;
    if (!business) throw new Error(`No business ${slug}`);
    const [row] = await sql<{ id: string }[]>`
      insert into products (business_id, name, option_names, min_order_qty, description)
      values (${business.id}, ${product.name}, ${product.optionNames}, ${product.minOrderQty ?? 1},
        ${product.description ?? ""})
      returning id`;
    for (const [position, variant] of product.variants.entries()) {
      await sql`
        insert into product_variants
          (business_id, product_id, sku, retail_price, stock_qty, low_stock_level, options, position)
        values (${business.id}, ${row!.id}, ${variant.sku}, ${variant.price},
          ${variant.stock ?? null}, 5, ${sql.json(variant.options)}, ${position})`;
    }
    return row!.id;
  } finally {
    await sql.end();
  }
}

/**
 * Adds many active products in one statement, spread over a few categories, for the
 * speed and quality checks. Returns the newest product's id.
 */
export async function seedLargeCatalog(slug: string, count: number, categoryCount = 12) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [business] = await sql<{ id: string }[]>`select id from businesses where slug = ${slug}`;
    if (!business) throw new Error(`No business ${slug}`);
    await sql`
      insert into categories (business_id, name, slug)
      select ${business.id}, 'Range ' || g, 'range-' || g from generate_series(1, ${categoryCount}) g`;
    await sql`
      with made as (
        insert into products (business_id, name, brand, category_id, created_at)
        select ${business.id}, 'Sample item ' || g, 'Brand ' || (g % 30),
          (select id from categories c
            where c.business_id = ${business.id} and c.slug = 'range-' || (1 + g % ${categoryCount})),
          now() - make_interval(secs => g)
        from generate_series(1, ${count}) g
        returning id, name)
      insert into product_variants (business_id, product_id, sku, retail_price, stock_qty, low_stock_level)
      select ${business.id}, id, 'SMP-' || substr(md5(name), 1, 12), 100000 + (abs(hashtext(name)) % 900000), 50, 5
      from made`;
    const [newest] = await sql<{ id: string }[]>`
      select id from products where business_id = ${business.id} order by created_at desc limit 1`;
    return newest!.id;
  } finally {
    await sql.end();
  }
}

/** Counts the store's analytics events by kind, for tests of visit counting. */
export async function countStoreEvents(slug: string): Promise<Record<string, number>> {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to read events.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql<{ kind: string; total: number }[]>`
      select e.kind, count(*)::int as total from analytics_events e
      join businesses b on b.id = e.business_id
      where b.slug = ${slug} group by e.kind`;
    return Object.fromEntries(rows.map((row) => [row.kind, row.total]));
  } finally {
    await sql.end();
  }
}

/**
 * Gives a store a Wholesale list (20 % off Retail, Retail crossed out) and a Reseller
 * list with one entered price, and approves the buyer business on the list named.
 */
export async function seedTradeAccess(
  storeSlug: string,
  buyerSlug: string,
  list: "Wholesale" | "Reseller",
  entered: { sku: string; price: number }[] = [],
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed trade access.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [seller] = await sql<
      { id: string }[]
    >`select id from businesses where slug = ${storeSlug}`;
    const [buyer] = await sql<
      { id: string }[]
    >`select id from businesses where slug = ${buyerSlug}`;
    if (!seller || !buyer) throw new Error("No such businesses");
    const [wholesale] = await sql<{ id: string }[]>`
      insert into price_lists (business_id, name, label, percent_off_bp, show_retail_strike)
      values (${seller.id}, 'Wholesale', 'Wholesale price', 2000, true) returning id`;
    const [reseller] = await sql<{ id: string }[]>`
      insert into price_lists (business_id, name, label) values (${seller.id}, 'Reseller', 'Reseller price')
      returning id`;
    for (const price of entered) {
      await sql`insert into prices (business_id, price_list_id, variant_id, price)
        select ${seller.id}, ${reseller!.id}, v.id, ${price.price} from product_variants v
        where v.business_id = ${seller.id} and v.sku = ${price.sku}`;
    }
    await sql`insert into trade_access (business_id, buyer_business_id, status, price_list_id, decided_at)
      values (${seller.id}, ${buyer.id}, 'approved',
        ${list === "Wholesale" ? wholesale!.id : reseller!.id}, now())`;
  } finally {
    await sql.end();
  }
}

/**
 * Adds another business with the same members as an existing one, so one person belongs to
 * several. Its WhatsApp number is its own.
 */
export async function seedAnotherBusiness(
  memberOfSlug: string,
  business: { name: string; slug: string; whatsapp: string },
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed a business.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [made] = await sql<{ id: string }[]>`
      insert into businesses (slug, name, business_type, city, whatsapp)
      values (${business.slug}, ${business.name}, 'retailer', 'Kandy', ${business.whatsapp})
      returning id`;
    await sql`insert into price_lists (business_id, name, label, is_retail)
      values (${made!.id}, 'Retail', 'Retail', true)`;
    const members = await sql`
      insert into memberships (business_id, user_id, role)
      select ${made!.id}, m.user_id, m.role from memberships m
      join businesses b on b.id = m.business_id where b.slug = ${memberOfSlug}
      returning user_id`;
    if (members.length === 0) throw new Error(`No members of ${memberOfSlug}`);
  } finally {
    await sql.end();
  }
}

/** Revokes a buyer's approved trade access, as the seller's Customers page does. */
export async function revokeTradeAccess(storeSlug: string, buyerSlug: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change trade access.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows =
      await sql`update trade_access t set status = 'revoked', price_list_id = null, decided_at = now()
      from businesses s, businesses b
      where t.business_id = s.id and s.slug = ${storeSlug}
        and t.buyer_business_id = b.id and b.slug = ${buyerSlug} and t.status = 'approved'
      returning t.business_id`;
    if (rows.length !== 1) throw new Error("No approved trade access to revoke");
  } finally {
    await sql.end();
  }
}

/** Hides a store's product by name, as the seller would in the product panel. */
export async function hideProduct(slug: string, name: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update products set status = 'hidden'
      where name = ${name} and business_id = (select id from businesses where slug = ${slug})`;
  } finally {
    await sql.end();
  }
}

/** Changes a product's minimum order and pack size, as its seller could. */
export async function setOrderRule(
  slug: string,
  name: string,
  rule: { minOrderQty: number; packSize: number },
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update products set min_order_qty = ${rule.minOrderQty}, pack_size = ${rule.packSize}
      where name = ${name} and business_id = (select id from businesses where slug = ${slug})`;
  } finally {
    await sql.end();
  }
}

/** Changes what a product is sold by, as its seller would while a buyer checks out. */
export async function setUnit(slug: string, name: string, unit: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update products set unit = ${unit}
      where name = ${name} and business_id = (select id from businesses where slug = ${slug})`;
  } finally {
    await sql.end();
  }
}

/** The store's saved orders, newest last, for checking that checkout saved one. */
export async function storeOrders(slug: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to read orders.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await sql<{ number: number; customer_name: string; total: number; status: string }[]>`
      select o.number::int, o.customer_name, o.total::int, o.status from orders o
      join businesses b on b.id = o.business_id
      where b.slug = ${slug} order by o.number`;
  } finally {
    await sql.end();
  }
}

/** How each of the store's orders was priced, oldest first. */
export async function storeOrderPricing(slug: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to read orders.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await sql<
      { customer_name: string; price_list_name: string; trade: boolean; total: number }[]
    >`
      select o.customer_name, o.price_list_name, o.trade, o.total::int from orders o
      join businesses b on b.id = o.business_id
      where b.slug = ${slug} order by o.number`;
  } finally {
    await sql.end();
  }
}

/** Suspends or restores a business, as a platform admin will. */
export async function setBusinessStatus(slug: string, status: "active" | "suspended") {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change a business.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update businesses set status = ${status} where slug = ${slug}`;
  } finally {
    await sql.end();
  }
}

/** Opens a new store, as a platform admin will, and invites its owner to set up another. */
export async function openStore(slug: string, state: "open" | "closed" = "open") {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to open a store.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql`update businesses set store_state = ${state} where slug = ${slug}
      returning id`;
    if (rows.length !== 1) throw new Error(`No business ${slug}`);
    await sql`insert into seller_invitations (email, invited_by)
      select u.email, u.id from memberships m join users u on u.id = m.user_id
      where m.business_id = ${rows[0]!.id} and m.role = 'owner'
      on conflict do nothing`;
  } finally {
    await sql.end();
  }
}

/** Gives a test user the Google identity a real person has, once, and invites it to sell. */
export async function inviteSeller(user: { id: string; email: string }) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to invite a seller.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`insert into auth.identities
        (provider_id, user_id, identity_data, provider, created_at, updated_at)
      values (${user.id}, ${user.id},
        ${sql.json({ sub: user.id, email: user.email, email_verified: true })}, 'google', now(), now())
      on conflict do nothing`;
    await sql`insert into seller_invitations (email, invited_by) values (${user.email}, ${user.id})`;
  } finally {
    await sql.end();
  }
}

/** Takes back the invitation `createUser` gave, for tests that invite on the page. */
export async function withdrawInvitations(email: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to withdraw an invitation.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update seller_invitations set withdrawn_at = now(), withdrawn_by = invited_by
      where email = ${email} and used_at is null`;
  } finally {
    await sql.end();
  }
}

/** Makes a user a platform admin, as DEALER does by hand (decision 0013). */
export async function addPlatformAdmin(userId: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to add a platform admin.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`insert into platform_admins (user_id, level) values (${userId}, 'super')`;
  } finally {
    await sql.end();
  }
}

/** Approves the one authenticator the admin has set up, as the founder's steps in 0014 do. */
export async function approveAuthenticator(userId: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to approve an authenticator.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update platform_admins set authenticator_id =
      (select id from auth.mfa_factors where user_id = ${userId} and status = 'verified')
      where user_id = ${userId}`;
  } finally {
    await sql.end();
  }
}

/** Changes an admin's level by hand. */
export async function setAdminLevel(userId: string, level: "super" | "restricted") {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change an admin.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`update platform_admins set level = ${level} where user_id = ${userId}`;
  } finally {
    await sql.end();
  }
}

/** Saves one guest order at the store through checkout's own function; returns its link token. */
export async function seedGuestOrder(slug: string, product: string): Promise<string> {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to add an order.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [variant] = await sql<{ id: string; price: string }[]>`
      select v.id, v.retail_price::text as price from product_variants v
      join products p on p.id = v.product_id join businesses b on b.id = p.business_id
      where b.slug = ${slug} and p.name = ${product}`;
    const lines = [{ variantId: variant!.id, quantity: 1 }];
    const details = { name: "Nimal Perera", phone: "94778889990", method: "pickup" };
    const [order] = await sql<{ outcome: string; order_token: string }[]>`
      select outcome, order_token from app.submit_order(${slug}, null, ${randomUUID()},
        ${sql.json(lines)}, ${sql.json(details)}, ${variant!.price}::bigint)`;
    if (order?.outcome !== "created") throw new Error(`Order not saved: ${order?.outcome}`);
    return order.order_token;
  } finally {
    await sql.end();
  }
}

/** Gives a product a first photo by its storage path, without a file behind it. */
export async function seedProductPhoto(slug: string, name: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql`update products
      set images = array[business_id || '/' || id || '/' || gen_random_uuid() || '.webp']
      where name = ${name} and business_id = (select id from businesses where slug = ${slug})
      returning id`;
    if (rows.length !== 1) throw new Error(`No product ${name}`);
  } finally {
    await sql.end();
  }
}

/** Adds a user to a business as staff. */
export async function addStaff(slug: string, userId: string) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to add staff.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`insert into memberships (business_id, user_id, role)
      select id, ${userId}, 'staff' from businesses where slug = ${slug}`;
  } finally {
    await sql.end();
  }
}

/** Turns a seeded guest order into one a buying business placed, confirmed or still pending. */
export async function giveOrderToBuyer(
  token: string,
  buyerSlug: string,
  status: "pending" | "confirmed",
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to change an order.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql`update orders set source = 'business', status = ${status},
      buyer_business_id = (select id from businesses where slug = ${buyerSlug})
      where token = ${token} returning id`;
    if (rows.length !== 1) throw new Error("No such order");
  } finally {
    await sql.end();
  }
}
