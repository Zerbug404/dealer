import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { deleteProductAction, saveProductAction } from "./actions";
import { getProductForEdit } from "./products";
import { categories, products, productVariants } from "./schema";
import { productInput } from "./validation";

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

const simple = (overrides: Record<string, unknown> = {}) => ({
  name: "USB-C cable",
  description: "",
  categoryId: null,
  brand: "Anker",
  tag: "",
  unit: "piece",
  packSize: 1,
  minOrderQty: 1,
  status: "active",
  optionNames: [],
  variants: [
    {
      sku: "CAB-1",
      barcode: "",
      options: {},
      retailPrice: 119_000,
      stockQty: 10,
      lowStockLevel: 2,
    },
  ],
  ...overrides,
});

const withSizes = (skus = ["TS-S", "TS-M"]) =>
  simple({
    name: "T-shirt",
    optionNames: ["Size"],
    variants: skus.map((sku, index) => ({
      sku,
      barcode: "",
      options: { Size: ["S", "M", "L"][index] },
      retailPrice: 150_000,
      stockQty: null,
      lowStockLevel: null,
    })),
  });

async function seller(role: "owner" | "staff" = "owner") {
  const business = await createBusiness({ name: "Seller" });
  if (role === "staff") {
    const staff = await addMember(business.businessId, "staff");
    return { ...business, userId: staff };
  }
  return business;
}

describe("productInput", () => {
  it("accepts a simple product and trims text", () => {
    const parsed = productInput.parse(simple({ name: "  Cable  " }));
    expect(parsed.name).toBe("Cable");
  });

  it("explains missing and invalid fields", () => {
    const result = productInput.safeParse(
      simple({
        name: " ",
        packSize: 0,
        variants: [
          {
            sku: " ",
            barcode: "",
            options: {},
            retailPrice: -1,
            stockQty: 1.5,
            lowStockLevel: null,
          },
        ],
      }),
    );
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((issue) => issue.path.join("."));
    expect(paths).toEqual(
      expect.arrayContaining([
        "name",
        "packSize",
        "variants.0.sku",
        "variants.0.retailPrice",
        "variants.0.stockQty",
      ]),
    );
  });

  it("needs an option for more than one variant", () => {
    const result = productInput.safeParse(
      simple({ variants: [...simple().variants, { ...simple().variants[0], sku: "CAB-2" }] }),
    );
    expect(result.error?.issues[0]?.path).toEqual(["variants"]);
  });

  it("needs every option value, unique combinations and unique SKUs", () => {
    const product = withSizes(["TS-S", "ts-s"]);
    product.variants[1]!.options = { Size: "s" };
    const messages = productInput.safeParse(product).error!.issues.map((issue) => issue.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "Another variant has the same options.",
        "Another variant has this SKU.",
      ]),
    );
    const missing = withSizes();
    missing.variants[0]!.options = {};
    expect(productInput.safeParse(missing).error!.issues[0]?.path).toEqual([
      "variants",
      0,
      "options",
      "Size",
    ]);
  });

  it("handles option names that look like object properties", () => {
    for (const option of ["constructor", "toString", "__proto__"]) {
      const product = simple({ optionNames: [option] });
      expect(() => productInput.safeParse(product)).not.toThrow();
      expect(productInput.safeParse(product).success).toBe(false);
      const filled = simple({
        optionNames: [option],
        variants: [{ ...simple().variants[0], options: Object.fromEntries([[option, "A"]]) }],
      });
      expect(() => productInput.safeParse(filled)).not.toThrow();
      if (option !== "__proto__") expect(productInput.safeParse(filled).success).toBe(true);
    }
  });

  it("refuses the same variant twice", () => {
    const id = "6f9619ff-8b86-4011-b42d-00c04fc964ff";
    const product = withSizes();
    product.variants = product.variants.map((variant) => ({ ...variant, id }));
    const result = productInput.safeParse(product);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain("variants.1.id");
  });

  it("refuses duplicate option names and options that are not declared", () => {
    expect(productInput.safeParse(simple({ optionNames: ["Size", "size"] })).success).toBe(false);
    const extra = simple();
    extra.variants[0]!.options = { Colour: "Red" } as never;
    expect(productInput.safeParse(extra).success).toBe(false);
  });
});

describe("saveProductAction", () => {
  it("marks a product as featured and leaves the flag alone when it is not sent", async () => {
    const business = await seller("staff");
    session.userId = business.userId;
    const created = (await saveProductAction(business.slug, null, simple({ featured: true }))) as {
      id: string;
    };
    const read = () => getProductForEdit(business.businessId, business.userId, created.id);
    expect((await read())?.featured).toBe(true);
    const product = (await read())!;
    await saveProductAction(
      business.slug,
      created.id,
      { ...simple({ name: "Renamed" }), variants: product.variants },
      product.version,
    );
    expect(await read()).toMatchObject({ name: "Renamed", featured: true });
    await saveProductAction(
      business.slug,
      created.id,
      { ...simple({ featured: false }), variants: product.variants },
      (await read())!.version,
    );
    expect((await read())?.featured).toBe(false);
  });

  it("creates a product with its variants, for owners and staff", async () => {
    for (const role of ["owner", "staff"] as const) {
      const business = await seller(role);
      session.userId = business.userId;
      const result = await saveProductAction(business.slug, null, withSizes());
      expect(result).toMatchObject({ ok: true });
      const product = await getProductForEdit(
        business.businessId,
        business.userId,
        (result as { id: string }).id,
      );
      expect(product).toMatchObject({ name: "T-shirt", optionNames: ["Size"] });
      expect(product!.variants.map((variant) => [variant.sku, variant.options])).toEqual([
        ["TS-S", { Size: "S" }],
        ["TS-M", { Size: "M" }],
      ]);
    }
  });

  it("edits fields, keeps, adds and removes variants, and lets two variants swap SKUs", async () => {
    const business = await seller();
    session.userId = business.userId;
    const { id } = (await saveProductAction(
      business.slug,
      null,
      withSizes(["TS-S", "TS-M", "TS-L"]),
    )) as {
      id: string;
    };
    const before = (await getProductForEdit(business.businessId, business.userId, id))!;
    const [small, medium] = before.variants;
    const result = await saveProductAction(
      business.slug,
      id,
      {
        ...withSizes(),
        name: "Classic T-shirt",
        variants: [
          { ...small, sku: "TS-M", retailPrice: 160_000 },
          { ...medium, sku: "TS-S" },
          {
            sku: "TS-XL",
            barcode: "",
            options: { Size: "XL" },
            retailPrice: 170_000,
            stockQty: 4,
            lowStockLevel: null,
          },
        ],
      },
      before.version,
    );
    expect(result).toEqual({ ok: true, id });
    const after = (await getProductForEdit(business.businessId, business.userId, id))!;
    expect(after.name).toBe("Classic T-shirt");
    expect(after.variants.map((variant) => [variant.id, variant.sku, variant.retailPrice])).toEqual(
      [
        [small!.id, "TS-M", 160_000],
        [medium!.id, "TS-S", 150_000],
        [expect.any(String), "TS-XL", 170_000],
      ],
    );
  });

  it("refuses a SKU that another product already uses, ignoring case", async () => {
    const business = await seller();
    session.userId = business.userId;
    await saveProductAction(business.slug, null, simple());
    const result = await saveProductAction(
      business.slug,
      null,
      simple({ name: "Other", variants: [{ ...simple().variants[0], sku: "cab-1" }] }),
    );
    expect(result).toEqual({
      ok: false,
      error: "Another product already uses this SKU.",
      fieldErrors: { "variants.0.sku": "Another product already uses this SKU." },
    });
  });

  it("returns field errors for invalid input", async () => {
    const business = await seller();
    session.userId = business.userId;
    const result = await saveProductAction(business.slug, null, simple({ name: "" }));
    expect(result).toMatchObject({ ok: false, fieldErrors: { name: "Enter a product name." } });
  });

  it("never touches another business's product, category or variants", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = b.userId;
    const { id: bProduct } = (await saveProductAction(b.slug, null, simple())) as { id: string };
    const [bVariant] = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, bProduct));
    const [bCategory] = await admin()
      .insert(categories)
      .values({ businessId: b.businessId, name: "B", slug: "b" })
      .returning();

    session.userId = a.userId;
    // Editing B's product through A's workspace.
    expect(await saveProductAction(a.slug, bProduct, simple({ name: "Taken" }))).toMatchObject({
      ok: false,
    });
    // A's product claiming B's variant id or category.
    const { id: aProduct } = (await saveProductAction(
      a.slug,
      null,
      simple({ variants: [{ ...simple().variants[0], sku: "A-1" }] }),
    )) as { id: string };
    expect(
      await saveProductAction(
        a.slug,
        aProduct,
        simple({ variants: [{ ...simple().variants[0], id: bVariant!.id, sku: "A-1" }] }),
        (await getProductForEdit(a.businessId, a.userId, aProduct))!.version,
      ),
    ).toEqual({ ok: false, error: "This product was not found. Reload the page." });
    const aVariants = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, aProduct));
    expect(aVariants.map((variant) => variant.sku)).toEqual(["A-1"]);
    expect(
      await saveProductAction(
        a.slug,
        null,
        simple({ categoryId: bCategory!.id, variants: [{ ...simple().variants[0], sku: "A-2" }] }),
      ),
    ).toMatchObject({ ok: false, fieldErrors: { categoryId: "Choose another category." } });
    // A's workspace slug used by B's user.
    session.userId = b.userId;
    expect(
      await saveProductAction(
        a.slug,
        null,
        simple({ variants: [{ ...simple().variants[0], sku: "B-9" }] }),
      ),
    ).toEqual({
      ok: false,
      error: "This product was not found. Reload the page.",
    });

    const [still] = await admin().select().from(products).where(eq(products.id, bProduct));
    expect(still!.name).toBe("USB-C cable");
    const [variant] = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, bVariant!.id));
    expect(variant!.productId).toBe(bProduct);
  });

  it("cannot move a variant from another product of the same business", async () => {
    const business = await seller();
    session.userId = business.userId;
    const { id: first } = (await saveProductAction(business.slug, null, simple())) as {
      id: string;
    };
    const { id: second } = (await saveProductAction(
      business.slug,
      null,
      simple({ name: "Second", variants: [{ ...simple().variants[0], sku: "SEC-1" }] }),
    )) as { id: string };
    const [firstVariant] = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, first));
    const result = await saveProductAction(
      business.slug,
      second,
      simple({
        name: "Second",
        variants: [{ ...simple().variants[0], id: firstVariant!.id, sku: "SEC-1" }],
      }),
      (await getProductForEdit(business.businessId, business.userId, second))!.version,
    );
    expect(result).toEqual({ ok: false, error: "This product was not found. Reload the page." });
    const [still] = await admin()
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, firstVariant!.id));
    expect(still).toMatchObject({ productId: first, sku: "CAB-1" });
    expect(
      await admin().select().from(productVariants).where(eq(productVariants.productId, second)),
    ).toHaveLength(1);
  });

  it("does not open another business's product for editing", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = b.userId;
    const { id } = (await saveProductAction(b.slug, null, simple())) as { id: string };
    expect(await getProductForEdit(a.businessId, a.userId, id)).toBeNull();
    expect(await getProductForEdit(a.businessId, a.userId, "not-an-id")).toBeNull();
    expect(await getProductForEdit(b.businessId, b.userId, id)).toMatchObject({ id });
  });

  it("sends signed-out people to sign in", async () => {
    const business = await seller();
    await expect(saveProductAction(business.slug, null, simple())).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});

describe("deleteProductAction", () => {
  it("deletes a product with its variants", async () => {
    const business = await seller("staff");
    session.userId = business.userId;
    const { id } = (await saveProductAction(business.slug, null, simple())) as { id: string };
    expect(await deleteProductAction(business.slug, id)).toEqual({ ok: true });
    expect(
      await admin().select().from(productVariants).where(eq(productVariants.productId, id)),
    ).toEqual([]);
    expect(await deleteProductAction(business.slug, id)).toMatchObject({ ok: false });
  });

  it("cannot delete another business's product", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = b.userId;
    const { id } = (await saveProductAction(b.slug, null, simple())) as { id: string };
    session.userId = a.userId;
    expect(await deleteProductAction(a.slug, id)).toMatchObject({ ok: false });
    expect(await deleteProductAction(b.slug, id)).toMatchObject({ ok: false });
    expect(await admin().select().from(products).where(eq(products.id, id))).toHaveLength(1);
  });
});
