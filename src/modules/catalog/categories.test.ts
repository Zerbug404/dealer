import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { listCategories } from "./categories";
import {
  createCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
  renameCategoryAction,
} from "./category-actions";
import { categories, products } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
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

function act(business: Seller) {
  session.userId = business.userId;
}

async function names(business: Seller) {
  return (await listCategories(business.businessId, business.userId)).map((row) => row.name);
}

async function addProduct(businessId: string, categoryId: string | null, name = "Cable") {
  const [row] = await admin()
    .insert(products)
    .values({ businessId, categoryId, name })
    .returning({ id: products.id });
  return row!.id;
}

describe("category actions", () => {
  it("adds categories in order with product counts, for owners and staff", async () => {
    const seller = await createBusiness({ name: "Seller" });
    act(seller);
    expect(await createCategoryAction(seller.slug, "  Phone   cases ")).toEqual({ ok: true });

    const staffId = await addMember(seller.businessId, "staff");
    session.userId = staffId;
    expect(await createCategoryAction(seller.slug, "Cables")).toEqual({ ok: true });

    const rows = await listCategories(seller.businessId, seller.userId);
    expect(rows.map((row) => row.name)).toEqual(["Phone cases", "Cables"]);
    await addProduct(seller.businessId, rows[1]!.id);
    await addProduct(seller.businessId, rows[1]!.id, "Charger");
    await addProduct(seller.businessId, null, "Loose");
    const counted = await listCategories(seller.businessId, seller.userId);
    expect(counted.map((row) => row.productCount)).toEqual([0, 2]);

    const [stored] = await admin()
      .select({ slug: categories.slug })
      .from(categories)
      .where(eq(categories.id, rows[0]!.id));
    expect(stored?.slug).toBe("phone-cases");
  });

  it("lets staff rename, move and delete", async () => {
    const seller = await createBusiness();
    act(seller);
    await createCategoryAction(seller.slug, "Cables");
    await createCategoryAction(seller.slug, "Cases");
    const [cables, cases] = await listCategories(seller.businessId, seller.userId);
    session.userId = await addMember(seller.businessId, "staff");
    expect(await renameCategoryAction(seller.slug, cables!.id, "USB cables")).toEqual({ ok: true });
    expect(await moveCategoryAction(seller.slug, cases!.id, "up")).toEqual({ ok: true });
    expect(await deleteCategoryAction(seller.slug, cables!.id)).toEqual({ ok: true });
    expect(await names(seller)).toEqual(["Cases"]);
  });

  it("refuses empty, long, control-character and duplicate names", async () => {
    const seller = await createBusiness();
    act(seller);
    expect(await createCategoryAction(seller.slug, "Ca\u0000bles")).toMatchObject({ ok: false });
    expect(await createCategoryAction(seller.slug, "   ")).toEqual({
      ok: false,
      error: "Enter a name.",
    });
    expect(await createCategoryAction(seller.slug, "x".repeat(81))).toMatchObject({ ok: false });
    expect(await createCategoryAction(seller.slug, "Cables")).toEqual({ ok: true });
    expect(await createCategoryAction(seller.slug, "CABLES")).toEqual({
      ok: false,
      error: "A category with this name already exists.",
    });
  });

  it("gives names that share a slug different slugs", async () => {
    const seller = await createBusiness();
    act(seller);
    await createCategoryAction(seller.slug, "Bags & cases");
    await createCategoryAction(seller.slug, "Bags cases");
    const slugs = await admin()
      .select({ slug: categories.slug })
      .from(categories)
      .where(eq(categories.businessId, seller.businessId));
    expect(slugs.map((row) => row.slug).sort()).toEqual(["bags-cases", "bags-cases-2"]);
  });

  it("renames, keeping the name unique", async () => {
    const seller = await createBusiness();
    act(seller);
    await createCategoryAction(seller.slug, "Cables");
    await createCategoryAction(seller.slug, "Chargers");
    const [cables] = await listCategories(seller.businessId, seller.userId);
    expect(await renameCategoryAction(seller.slug, cables!.id, "chargers")).toMatchObject({
      ok: false,
      error: "A category with this name already exists.",
    });
    expect(await renameCategoryAction(seller.slug, cables!.id, "USB cables")).toEqual({ ok: true });
    expect(await renameCategoryAction(seller.slug, cables!.id, "usb CABLES")).toEqual({ ok: true });
    expect(await names(seller)).toEqual(["usb CABLES", "Chargers"]);
  });

  it("moves categories up and down and ignores moves past the ends", async () => {
    const seller = await createBusiness();
    act(seller);
    for (const name of ["A", "B", "C"]) await createCategoryAction(seller.slug, name);
    const [a, , c] = await listCategories(seller.businessId, seller.userId);
    expect(await moveCategoryAction(seller.slug, c!.id, "up")).toEqual({ ok: true });
    expect(await names(seller)).toEqual(["A", "C", "B"]);
    expect(await moveCategoryAction(seller.slug, a!.id, "up")).toEqual({ ok: true });
    expect(await moveCategoryAction(seller.slug, a!.id, "down")).toEqual({ ok: true });
    expect(await names(seller)).toEqual(["C", "A", "B"]);
    expect(await moveCategoryAction(seller.slug, a!.id, "sideways")).toMatchObject({ ok: false });
  });

  it("deletes a category and keeps its products without a category", async () => {
    const seller = await createBusiness();
    act(seller);
    await createCategoryAction(seller.slug, "Cables");
    const [cables] = await listCategories(seller.businessId, seller.userId);
    const productId = await addProduct(seller.businessId, cables!.id);
    expect(await deleteCategoryAction(seller.slug, cables!.id)).toEqual({ ok: true });
    expect(await names(seller)).toEqual([]);
    const [product] = await admin()
      .select({ categoryId: products.categoryId })
      .from(products)
      .where(eq(products.id, productId));
    expect(product).toEqual({ categoryId: null });
  });

  it("sends signed-out people to sign in", async () => {
    await expect(createCategoryAction("anything", "Cables")).rejects.toThrow("redirect:/sign-in");
  });
});

describe("category isolation", () => {
  async function twoSellers() {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    act(b);
    await createCategoryAction(b.slug, "B secret");
    await createCategoryAction(b.slug, "B second");
    const bRows = await listCategories(b.businessId, b.userId);
    await addProduct(b.businessId, bRows[0]!.id);
    act(a);
    await createCategoryAction(a.slug, "A only");
    return { a, b, bRows };
  }

  async function bState(b: Seller) {
    return admin()
      .select({ id: categories.id, name: categories.name, position: categories.position })
      .from(categories)
      .where(eq(categories.businessId, b.businessId))
      .orderBy(categories.position);
  }

  it("lists only the member's own categories and counts", async () => {
    const { a } = await twoSellers();
    const rows = await listCategories(a.businessId, a.userId);
    expect(rows).toEqual([{ id: expect.any(String), name: "A only", productCount: 0 }]);
  });

  it("cannot rename, move or delete another business's category by id", async () => {
    const { a, b, bRows } = await twoSellers();
    const before = await bState(b);
    const target = bRows[1]!.id;
    const notFound = { ok: false, error: "This category was not found. Reload the page." };
    expect(await renameCategoryAction(a.slug, target, "Stolen")).toEqual(notFound);
    expect(await moveCategoryAction(a.slug, target, "up")).toEqual(notFound);
    expect(await deleteCategoryAction(a.slug, target)).toEqual(notFound);
    expect(await bState(b)).toEqual(before);
    expect(await names(a)).toEqual(["A only"]);
  });

  it("cannot act on another business through its store address", async () => {
    const { a, b, bRows } = await twoSellers();
    act(a);
    const before = await bState(b);
    const notFound = { ok: false, error: "This category was not found. Reload the page." };
    expect(await createCategoryAction(b.slug, "Planted")).toEqual(notFound);
    expect(await renameCategoryAction(b.slug, bRows[0]!.id, "Stolen")).toEqual(notFound);
    expect(await moveCategoryAction(b.slug, bRows[1]!.id, "up")).toEqual(notFound);
    expect(await deleteCategoryAction(b.slug, bRows[0]!.id)).toEqual(notFound);
    expect(await bState(b)).toEqual(before);
  });

  it("refuses every action for a suspended business", async () => {
    const seller = await createBusiness();
    act(seller);
    await createCategoryAction(seller.slug, "Cables");
    await createCategoryAction(seller.slug, "Cases");
    const rows = await listCategories(seller.businessId, seller.userId);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${seller.businessId}`,
    );
    const before = await bState(seller);
    const notFound = { ok: false, error: "This category was not found. Reload the page." };
    expect(await createCategoryAction(seller.slug, "New")).toEqual(notFound);
    expect(await renameCategoryAction(seller.slug, rows[0]!.id, "Renamed")).toEqual(notFound);
    expect(await moveCategoryAction(seller.slug, rows[1]!.id, "up")).toEqual(notFound);
    expect(await deleteCategoryAction(seller.slug, rows[0]!.id)).toEqual(notFound);
    expect(await bState(seller)).toEqual(before);
  });

  it("allows the same name and slug in two businesses", async () => {
    const { a, b } = await twoSellers();
    act(a);
    expect(await createCategoryAction(a.slug, "B secret")).toEqual({ ok: true });
    const [{ count }] = (await admin().execute<{ count: number }>(
      sql`select count(*)::int as count from categories where slug = 'b-secret' and business_id in (${a.businessId}, ${b.businessId})`,
    )) as unknown as [{ count: number }];
    expect(count).toBe(2);
  });

  it("does not count another business's products in a category count", async () => {
    const { a, b } = await twoSellers();
    const [aCategory] = await listCategories(a.businessId, a.userId);
    // A product of B cannot point at A's category: the foreign key includes business_id.
    await expect(addProduct(b.businessId, aCategory!.id)).rejects.toThrow();
    expect((await listCategories(a.businessId, a.userId))[0]!.productCount).toBe(0);
  });
});
