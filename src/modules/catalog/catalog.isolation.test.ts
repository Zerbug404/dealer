import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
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

const tables = [
  ["categories", categories, "category"],
  ["products", products, "product"],
  ["product_variants", productVariants, "variant"],
  ["import_jobs", importJobs, "job"],
] as const;

describe.each(tables)("%s", (_name, table, key) => {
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
    const updated = await asMember(a, ({ tx }) =>
      tx.update(table).set({ updatedAt: new Date() }).where(eq(table.id, b[key].id)).returning(),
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
