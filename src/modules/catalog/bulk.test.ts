import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { bulkProductsAction } from "./actions";
import { applyBulkChange } from "./bulk";
import { parseProductListQuery } from "./rules";
import { categories, products, productVariants } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

beforeEach(() => {
  session.userId = null;
});

type Seller = Awaited<ReturnType<typeof createBusiness>>;

async function seed(seller: Seller) {
  const [category] = await admin()
    .insert(categories)
    .values({ businessId: seller.businessId, name: "Mugs", slug: "mugs" })
    .returning({ id: categories.id });
  const made = await admin()
    .insert(products)
    .values([
      { businessId: seller.businessId, name: "Tee", optionNames: ["Size"] },
      { businessId: seller.businessId, name: "Mug", brand: "Acme" },
      { businessId: seller.businessId, name: "Cap", status: "hidden" },
    ])
    .returning({ id: products.id, name: products.name });
  const id = (name: string) => made.find((row) => row.name === name)!.id;
  await admin()
    .insert(productVariants)
    .values([
      {
        businessId: seller.businessId,
        productId: id("Tee"),
        sku: "TEE-S",
        options: { Size: "S" },
        retailPrice: 100_005,
      },
      {
        businessId: seller.businessId,
        productId: id("Tee"),
        sku: "TEE-M",
        options: { Size: "M" },
        retailPrice: 1,
        position: 1,
      },
      { businessId: seller.businessId, productId: id("Mug"), sku: "MUG", retailPrice: 90_000 },
      { businessId: seller.businessId, productId: id("Cap"), sku: "CAP", retailPrice: 50_000 },
    ]);
  return { tee: id("Tee"), mug: id("Mug"), cap: id("Cap"), category: category!.id };
}

async function prices(businessId: string) {
  const rows = await admin()
    .select({ sku: productVariants.sku, price: productVariants.retailPrice })
    .from(productVariants)
    .where(eq(productVariants.businessId, businessId));
  return Object.fromEntries(rows.map((row) => [row.sku, row.price]));
}

async function product(id: string) {
  const [row] = await admin().select().from(products).where(eq(products.id, id));
  return row;
}

describe("bulk changes", () => {
  it("sets category, status and price on the selected products", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = seller.userId;
    const selection = { kind: "ids", ids: [ids.tee, ids.mug] };
    expect(
      await bulkProductsAction(seller.slug, selection, {
        kind: "category",
        categoryId: ids.category,
      }),
    ).toEqual({ ok: true, products: 2 });
    expect((await product(ids.mug))?.categoryId).toBe(ids.category);
    expect((await product(ids.cap))?.categoryId).toBeNull();

    await bulkProductsAction(seller.slug, selection, { kind: "status", status: "hidden" });
    expect((await product(ids.tee))?.status).toBe("hidden");

    await bulkProductsAction(seller.slug, selection, { kind: "category", categoryId: null });
    expect((await product(ids.mug))?.categoryId).toBeNull();

    expect(
      await bulkProductsAction(seller.slug, selection, { kind: "featured", featured: true }),
    ).toEqual({ ok: true, products: 2 });
    expect((await product(ids.tee))?.featured).toBe(true);
    expect((await product(ids.cap))?.featured).toBe(false);
    await bulkProductsAction(seller.slug, selection, { kind: "featured", featured: false });
    expect((await product(ids.mug))?.featured).toBe(false);

    await bulkProductsAction(seller.slug, selection, { kind: "price", cents: 120_000 });
    expect(await prices(seller.businessId)).toEqual({
      "TEE-S": 120_000,
      "TEE-M": 120_000,
      MUG: 120_000,
      CAP: 50_000,
    });
  });

  it("changes prices by a percentage, rounding half up once per variant", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = seller.userId;
    const selection = { kind: "ids", ids: [ids.tee, ids.mug] };
    await bulkProductsAction(seller.slug, selection, { kind: "percent", percent: 10 });
    // 100,005 x 1.1 = 110,005.5 -> 110,006; 1 x 1.1 = 1.1 -> 1.
    expect(await prices(seller.businessId)).toMatchObject({
      "TEE-S": 110_006,
      "TEE-M": 1,
      MUG: 99_000,
    });
    await bulkProductsAction(seller.slug, selection, { kind: "percent", percent: -99.99 });
    const after = await prices(seller.businessId);
    // A priced variant never becomes free.
    expect(after["TEE-M"]).toBe(1);
    expect(after.MUG).toBe(10);
    expect(Object.values(after).every((price) => price >= 1)).toBe(true);
  });

  it("refuses a raise past the largest price", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    await admin()
      .update(productVariants)
      .set({ retailPrice: 99_000_000_000 })
      .where(eq(productVariants.productId, ids.mug));
    session.userId = seller.userId;
    expect(
      await bulkProductsAction(
        seller.slug,
        { kind: "ids", ids: [ids.mug, ids.tee] },
        { kind: "percent", percent: 5 },
      ),
    ).toEqual({
      ok: false,
      error: "This raise makes a price too large. Use a smaller percentage.",
    });
    expect((await prices(seller.businessId))["TEE-S"]).toBe(100_005);
  });

  it("counts duplicate and uppercase ids once and refuses more than 100", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = seller.userId;
    expect(
      await bulkProductsAction(
        seller.slug,
        { kind: "ids", ids: [ids.cap, ids.cap.toUpperCase()] },
        { kind: "status", status: "active" },
      ),
    ).toEqual({ ok: true, products: 1 });
    const many = Array.from({ length: 101 }, () => ids.cap);
    expect(
      await bulkProductsAction(seller.slug, { kind: "ids", ids: many }, { kind: "delete" }),
    ).toMatchObject({ ok: false });
  });

  it("changes every product matching the filters", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = seller.userId;
    expect(
      await bulkProductsAction(
        seller.slug,
        { kind: "filter", filters: { status: "active" } },
        { kind: "status", status: "hidden" },
      ),
    ).toEqual({ ok: true, products: 2 });
    expect((await product(ids.tee))?.status).toBe("hidden");
    expect(
      await bulkProductsAction(
        seller.slug,
        { kind: "filter", filters: { q: "acme" } },
        { kind: "delete" },
      ),
    ).toEqual({ ok: true, products: 1 });
    expect(await product(ids.mug)).toBeUndefined();
    expect(Object.keys(await prices(seller.businessId)).sort()).toEqual(["CAP", "TEE-M", "TEE-S"]);
  });

  it("refuses more products than the limit", async () => {
    const seller = await createBusiness();
    await seed(seller);
    await expect(
      applyBulkChange(
        seller.businessId,
        seller.userId,
        { kind: "filter", query: parseProductListQuery({}) },
        { kind: "status", status: "hidden" },
        2,
      ),
    ).rejects.toThrow("More than 2 products");
  });

  it("changes more than 1,000 variants by a percentage", async () => {
    const seller = await createBusiness();
    const [big] = await admin()
      .insert(products)
      .values({ businessId: seller.businessId, name: "Bolt", optionNames: ["Size"] })
      .returning({ id: products.id });
    await admin()
      .insert(productVariants)
      .values(
        Array.from({ length: 1_005 }, (_, index) => ({
          businessId: seller.businessId,
          productId: big!.id,
          sku: `BOLT-${index}`,
          options: { Size: String(index) },
          retailPrice: 1_000,
          position: index,
        })),
      );
    session.userId = seller.userId;
    await bulkProductsAction(
      seller.slug,
      { kind: "ids", ids: [big!.id] },
      { kind: "percent", percent: 25 },
    );
    expect(new Set(Object.values(await prices(seller.businessId)))).toEqual(new Set([1_250]));
  });

  it("lets staff make bulk changes", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = await addMember(seller.businessId, "staff");
    expect(
      await bulkProductsAction(seller.slug, { kind: "ids", ids: [ids.cap] }, { kind: "delete" }),
    ).toEqual({ ok: true, products: 1 });
  });

  it("never touches another business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seed(a);
    const theirs = await seed(b);
    session.userId = a.userId;
    const guessed = { kind: "ids", ids: [theirs.tee, theirs.mug, theirs.cap] };
    expect(await bulkProductsAction(a.slug, guessed, { kind: "delete" })).toEqual({
      ok: true,
      products: 0,
    });
    expect(await bulkProductsAction(a.slug, guessed, { kind: "price", cents: 1 })).toEqual({
      ok: true,
      products: 0,
    });
    for (const change of [
      { kind: "percent", percent: 50 },
      { kind: "status", status: "hidden" },
      { kind: "category", categoryId: null },
      { kind: "featured", featured: true },
    ]) {
      expect(await bulkProductsAction(a.slug, guessed, change)).toEqual({ ok: true, products: 0 });
    }
    expect(await prices(b.businessId)).toEqual({
      "TEE-S": 100_005,
      "TEE-M": 1,
      MUG: 90_000,
      CAP: 50_000,
    });
    expect(await product(theirs.mug)).toMatchObject({
      status: "active",
      categoryId: null,
      featured: false,
    });

    // Mixing my ids with theirs changes only mine.
    const [myTee] = await admin()
      .select({ id: products.id })
      .from(products)
      .where(eq(products.businessId, a.businessId))
      .limit(1);
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "ids", ids: [myTee!.id, theirs.cap] },
        { kind: "price", cents: 7 },
      ),
    ).toEqual({ ok: true, products: 1 });
    expect((await prices(b.businessId)).CAP).toBe(50_000);

    // Filtering by their category matches nothing.
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "filter", filters: { category: theirs.category } },
        { kind: "delete" },
      ),
    ).toEqual({ ok: true, products: 0 });

    // Their business id with my user is refused by withBusiness.
    await expect(
      applyBulkChange(
        b.businessId,
        a.userId,
        { kind: "ids", ids: [theirs.cap] },
        { kind: "delete" },
      ),
    ).rejects.toThrow();
    expect(await product(theirs.cap)).toBeDefined();

    // Their category cannot be set on my products.
    const mine = await admin()
      .select({ id: products.id })
      .from(products)
      .where(eq(products.businessId, a.businessId));
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "ids", ids: mine.map((row) => row.id) },
        { kind: "category", categoryId: theirs.category },
      ),
    ).toEqual({ ok: false, error: "This category was not found. Reload the page." });

    // A filter only ever reaches my own products.
    await bulkProductsAction(a.slug, { kind: "filter", filters: {} }, { kind: "delete" });
    expect(Object.keys(await prices(b.businessId))).toHaveLength(4);
    expect(Object.keys(await prices(a.businessId))).toHaveLength(0);

    // B's store address is refused outright.
    expect(await bulkProductsAction(b.slug, guessed, { kind: "delete" })).toEqual({
      ok: false,
      error: "This business was not found. Reload the page.",
    });
  });

  it("refuses odd input and signed-out people", async () => {
    const seller = await createBusiness();
    const ids = await seed(seller);
    session.userId = seller.userId;
    const selection = { kind: "ids", ids: [ids.tee] };
    for (const change of [
      { kind: "percent", percent: 0 },
      { kind: "percent", percent: 1.234 },
      { kind: "percent", percent: -100 },
      { kind: "price", cents: -1 },
      { kind: "price", cents: 1.5 },
      { kind: "status", status: "draft" },
      { kind: "featured", featured: "yes" },
      { kind: "rename" },
    ]) {
      expect(await bulkProductsAction(seller.slug, selection, change)).toMatchObject({ ok: false });
    }
    expect(
      await bulkProductsAction(seller.slug, { kind: "ids", ids: [] }, { kind: "delete" }),
    ).toMatchObject({ ok: false });
    expect(
      await bulkProductsAction(seller.slug, { kind: "ids", ids: ["nope"] }, { kind: "delete" }),
    ).toMatchObject({ ok: false });
    for (const filters of [
      { other: "x" },
      { status: "draft" },
      { stock: "plenty" },
      { category: "mugs" },
      { q: "x".repeat(101) },
    ]) {
      expect(
        await bulkProductsAction(seller.slug, { kind: "filter", filters }, { kind: "delete" }),
      ).toMatchObject({ ok: false });
    }
    expect(Object.keys(await prices(seller.businessId))).toHaveLength(4);
    session.userId = null;
    await expect(bulkProductsAction(seller.slug, selection, { kind: "delete" })).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});
