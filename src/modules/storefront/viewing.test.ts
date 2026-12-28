import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { products, productVariants } from "@/modules/catalog/schema";
import { addMember, admin, createBusiness, createUser, makeAdmin } from "@/test/tenancy";
import { loadStoreCart } from "./cart";
import { loadStore, loadStoreHome, loadStoreProduct, loadStoreProducts } from "./queries";
import { parseStoreProductQuery } from "./rules";

// Who sees the pages of a store that is not open (decision 0032).

const session = vi.hoisted(() => ({
  current: null as { id: string; sessionId: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({
  getAdminSession: async () => session.current && { email: "", ...session.current },
  getCurrentUser: async () => session.current && { id: session.current.id, email: "" },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const signedIn = (id: string) => ({ id, sessionId: randomUUID(), twoStep: false });

async function seen(slug: string, productId: string, variantId: string) {
  const [store, home, list, product, cart] = await Promise.all([
    loadStore(slug),
    loadStoreHome(slug, ["new_arrivals"]),
    loadStoreProducts(slug, parseStoreProductQuery({})),
    loadStoreProduct(slug, productId),
    loadStoreCart(slug, [{ variantId, quantity: 1 }]),
  ]);
  return {
    preview: store?.preview ?? null,
    home: home?.newArrivals.length ?? null,
    list: list?.total ?? null,
    product: product?.name ?? null,
    cart: cart?.lines.length ?? null,
  };
}

const nothing = { preview: null, home: null, list: null, product: null, cart: null };
const everything = { home: 1, list: 1, product: "Lamp", cart: 1 };

async function seed(storeState: "closed" | "waiting" | "declined" | "open") {
  const store = await createBusiness({ storeState });
  const [product] = await admin()
    .insert(products)
    .values({ businessId: store.businessId, name: "Lamp" })
    .returning();
  const [variant] = await admin()
    .insert(productVariants)
    .values({
      businessId: store.businessId,
      productId: product!.id,
      sku: "LAMP",
      retailPrice: 10_000,
    })
    .returning();
  return { ...store, see: () => seen(store.slug, product!.id, variant!.id) };
}

beforeEach(() => {
  session.current = null;
});

describe("the pages of a store that is not open", () => {
  it("show nothing to guests and other people", async () => {
    const stranger = await createBusiness();
    for (const state of ["closed", "waiting", "declined"] as const) {
      const store = await seed(state);
      session.current = null;
      expect(await store.see()).toEqual(nothing);
      session.current = signedIn(stranger.userId);
      expect(await store.see()).toEqual(nothing);
    }
  });

  it("show a preview to the store's team", async () => {
    const store = await seed("closed");
    session.current = signedIn(await addMember(store.businessId, "staff"));
    expect(await store.see()).toEqual({ preview: true, ...everything });
  });

  it("show a preview to an admin only with a recent code, and only while it waits", async () => {
    const boss = await makeAdmin((await createUser("Admin")).id);
    const waiting = await seed("waiting");
    session.current = boss;
    expect(await waiting.see()).toEqual({ preview: true, ...everything });
    expect(await (await seed("closed")).see()).toEqual(nothing);
    session.current = { ...boss, twoStep: false };
    expect(await waiting.see()).toEqual(nothing);
  });
});

it("an open store is no preview, not even for its team", async () => {
  const store = await seed("open");
  session.current = signedIn(store.userId);
  expect(await store.see()).toEqual({ preview: false, ...everything });
});
