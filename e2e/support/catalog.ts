import postgres from "postgres";

/**
 * Adds products straight to the local database, for tests of screens that list
 * them. Uses DATABASE_ADMIN_URL, which playwright.config.ts limits to this computer.
 */
export async function seedProducts(
  slug: string,
  products: { name: string; sku: string; price: number; stock?: number | null; hidden?: boolean }[],
) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to seed products.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [business] = await sql<{ id: string }[]>`select id from businesses where slug = ${slug}`;
    if (!business) throw new Error(`No business ${slug}`);
    for (const [index, product] of products.entries()) {
      const [row] = await sql<{ id: string }[]>`
        insert into products (business_id, name, status, created_at)
        values (${business.id}, ${product.name}, ${product.hidden ? "hidden" : "active"},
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
