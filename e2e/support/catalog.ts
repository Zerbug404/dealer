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
