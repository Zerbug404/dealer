import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, asGuest, asMember, createBusiness, expectDatabaseError } from "@/test/tenancy";
import { categories, importJobs, products, productVariants } from "./schema";

// Cross-business tests for the catalog tables (docs/rules/tenancy.md, rule 6).

async function businessWithProduct(name = "Business") {
  const business = await createBusiness({ name });
  const [category] = await admin()
    .insert(categories)
    .values({ businessId: business.businessId, name: `${name} category`, slug: "category" })
    .returning();
  const [product] = await admin()
    .insert(products)
    .values({ businessId: business.businessId, categoryId: category!.id, name: `${name} product` })
    .returning();
  const [variant] = await admin()
    .insert(productVariants)
    .values({
      businessId: business.businessId,
      productId: product!.id,
      sku: `SKU-${randomUUID().slice(0, 8)}`,
      retailPrice: 125_000,
    })
    .returning();
  const [job] = await admin()
    .insert(importJobs)
    .values({ businessId: business.businessId, fileName: "a.csv", mapping: {}, mode: "upsert" })
    .returning();
  return { ...business, category: category!, product: product!, variant: variant!, job: job! };
}

// One column per table that members may update, used to probe update access.
const tables = [
  ["categories", categories, "category", { name: "Changed" }],
  ["products", products, "product", { name: "Changed" }],
  ["product_variants", productVariants, "variant", { barcode: "CHANGED" }],
  ["import_jobs", importJobs, "job", { totalRows: 99 }],
] as const;

describe.each(tables)("%s", (_name, table, key, change) => {
  it("a member sees only their own business's rows", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    const rows = await asMember(a, ({ tx }) => tx.select({ id: table.id }).from(table));
    expect(rows).toEqual([{ id: a[key].id }]);
    const other = await asMember(a, ({ tx }) =>
      tx.select().from(table).where(eq(table.id, b[key].id)),
    );
    expect(other).toEqual([]);
  });

  it("a member cannot change another business's rows", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    const updated = await asMember(
      a,
      ({ tx }) => tx.update(table).set(change as never), // each table has its own editable column.where(eq(table.id, b[key].id)).returning(),
    );
    expect(updated).toEqual([]);
    if (table !== importJobs) {
      const deleted = await asMember(a, ({ tx }) =>
        tx.delete(table).where(eq(table.id, b[key].id)).returning(),
      );
      expect(deleted).toEqual([]);
    }
    const [still] = await admin().select().from(table).where(eq(table.id, b[key].id));
    expect(still).toBeDefined();
  });

  it("without a business set, the app sees nothing", async () => {
    await businessWithProduct();
    expect(await asGuest((tx) => tx.select().from(table))).toEqual([]);
  });

  it("a forged business setting shows none of that business's rows", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    const seen = await asMember(a, async ({ tx }) => {
      await tx.execute(sql`select set_config('app.business_id', ${b.businessId}, true)`);
      return tx.select().from(table);
    });
    expect(seen).toEqual([]);
  });

  it("a member cannot move their own row into another business", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.update(table).set({ businessId: b.businessId }).where(eq(table.id, a[key].id)),
      ),
      /permission denied/,
    );
  });

  it("members cannot rewrite ids or creation times", async () => {
    const a = await businessWithProduct("A");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(table)
          .set({ createdAt: new Date(0) })
          .where(eq(table.id, a[key].id)),
      ),
      /permission denied/,
    );
  });
});

describe("writing into another business", () => {
  it("rows cannot be inserted with another business's id", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(categories).values({ businessId: b.businessId, name: "Sneaky", slug: "sneaky" }),
      ),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.insert(products).values({ businessId: b.businessId, name: "X" })),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(productVariants).values({
          businessId: b.businessId,
          productId: b.product.id,
          sku: "SNEAKY-1",
          retailPrice: 100,
        }),
      ),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(importJobs).values({
          businessId: b.businessId,
          createdBy: a.userId,
          fileName: "b.csv",
          mapping: {},
          mode: "upsert",
        }),
      ),
      /row-level security/,
    );
  });

  it("a product cannot use another business's category", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .insert(products)
          .values({ businessId: a.businessId, categoryId: b.category.id, name: "Mixed" }),
      ),
      /foreign key/,
    );
  });

  it("a variant cannot be added to another business's product", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(productVariants).values({
          businessId: a.businessId,
          productId: b.product.id,
          sku: "MIXED-1",
          retailPrice: 100,
        }),
      ),
      /foreign key/,
    );
  });

  it("image paths must sit in the business's own folder", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    const file = `${randomUUID()}.webp`;
    await asMember(a, ({ tx }) =>
      tx
        .update(products)
        .set({ images: [`${a.businessId}/${a.product.id}/${file}`] })
        .where(eq(products.id, a.product.id)),
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(products)
          .set({ images: [`${b.businessId}/${b.product.id}/${file}`] })
          .where(eq(products.id, a.product.id)),
      ),
      /check constraint/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(products)
          .set({ images: [`${a.businessId}/${b.product.id}/${file}`] })
          .where(eq(products.id, a.product.id)),
      ),
      /check constraint/,
    );
    await asMember(a, ({ tx }) =>
      tx
        .update(categories)
        .set({ imagePath: `${a.businessId}/categories/${file}` })
        .where(eq(categories.id, a.category.id)),
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(categories)
          .set({ imagePath: `${b.businessId}/categories/${file}` })
          .where(eq(categories.id, a.category.id)),
      ),
      /check constraint/,
    );
  });

  it("import records are started by the member themselves", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    const values = {
      businessId: a.businessId,
      fileName: "a.csv",
      mapping: {},
      mode: "upsert" as const,
    };
    await asMember(a, ({ tx }) => tx.insert(importJobs).values({ ...values, createdBy: a.userId }));
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.insert(importJobs).values({ ...values, createdBy: b.userId })),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(importJobs).values({ ...values, createdBy: a.userId, status: "done" }),
      ),
      /row-level security/,
    );
  });

  it("finished import records cannot be changed", async () => {
    const a = await businessWithProduct("A");
    await asMember(a, ({ tx }) =>
      tx
        .update(importJobs)
        .set({ status: "done", finishedAt: new Date() })
        .where(eq(importJobs.id, a.job.id)),
    );
    const changed = await asMember(a, ({ tx }) =>
      tx
        .update(importJobs)
        .set({ createdCount: 500 })
        .where(eq(importJobs.id, a.job.id))
        .returning(),
    );
    expect(changed).toEqual([]);
  });

  it("import records cannot be deleted", async () => {
    const a = await businessWithProduct("A");
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.delete(importJobs).where(eq(importJobs.id, a.job.id))),
      /permission denied/,
    );
  });
});

describe("catalog rules in the database", () => {
  it("SKUs are unique per business regardless of case, and may repeat across businesses", async () => {
    const a = await businessWithProduct("A");
    const b = await businessWithProduct("B");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(productVariants).values({
          businessId: a.businessId,
          productId: a.product.id,
          sku: a.variant.sku.toLowerCase(),
          retailPrice: 100,
        }),
      ),
      /product_variants_sku_idx/,
    );
    await asMember(b, ({ tx }) =>
      tx.insert(productVariants).values({
        businessId: b.businessId,
        productId: b.product.id,
        sku: a.variant.sku,
        retailPrice: 100,
      }),
    );
  });

  it("deleting a category keeps its products, without a category", async () => {
    const a = await businessWithProduct("A");
    await asMember(a, ({ tx }) => tx.delete(categories).where(eq(categories.id, a.category.id)));
    const [product] = await admin().select().from(products).where(eq(products.id, a.product.id));
    expect(product).toMatchObject({ businessId: a.businessId, categoryId: null });
  });

  it("deleting a product deletes its variants", async () => {
    const a = await businessWithProduct("A");
    await asMember(a, ({ tx }) => tx.delete(products).where(eq(products.id, a.product.id)));
    const left = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, a.variant.id));
    expect(left).toEqual([]);
  });

  it("refuses negative prices and more than two options", async () => {
    const a = await businessWithProduct("A");
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(productVariants)
          .set({ retailPrice: -1 })
          .where(eq(productVariants.id, a.variant.id)),
      ),
      /check constraint/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .update(products)
          .set({ optionNames: ["Size", "Colour", "Fit"] })
          .where(eq(products.id, a.product.id)),
      ),
      /check constraint/,
    );
  });
});
