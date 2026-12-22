import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "../../app/w/[business]/search/route";
import { order } from "@/test/orders";
import { addMember, admin, createBusiness, createUser } from "@/test/tenancy";
import { hitRateLimit, rateLimitKey, rateLimits } from "./rate-limit";
import type { SearchGroup } from "./workspace-search";

// The workspace search (docs/specs/M6-launch.md, ticket 6): only the business's own
// products, orders and customers, and only for its members.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () =>
    session.userId ? { id: session.userId, email: "person@example.test" } : null,
}));

type Business = Awaited<ReturnType<typeof createBusiness>>;
let a: Business;
let b: Business;

async function fill(business: Business) {
  const productId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name, brand)
    values (${productId}, ${business.businessId}, 'Nimal lamp 100%', 'Lumo')`);
  await admin()
    .execute(sql`insert into product_variants (business_id, product_id, sku, retail_price)
    values (${business.businessId}, ${productId}, 'LAMP-9', 64000)`);
  const list = randomUUID();
  await admin().execute(sql`insert into price_lists (id, business_id, name, label)
    values (${list}, ${business.businessId}, 'Reseller', 'Reseller')`);
  const buyer = await createBusiness({ name: "Nimal Buyers" });
  const access = randomUUID();
  await admin()
    .execute(sql`insert into trade_access (id, business_id, buyer_business_id, requested_by)
    values (${access}, ${business.businessId}, ${buyer.businessId}, ${buyer.userId})`);
  await admin().execute(sql`update trade_access set status = 'approved', price_list_id = ${list}
    where id = ${access}`);
  await order(business);
  await order(business);
}

async function search(slug: string, q: string) {
  const response = await GET(
    new Request(`http://localhost/w/${slug}/search?q=${encodeURIComponent(q)}`),
    { params: Promise.resolve({ business: slug }) },
  );
  const groups = response.ok ? ((await response.json()) as { groups: SearchGroup[] }).groups : [];
  return { response, groups, links: groups.flatMap((group) => group.results.map((r) => r.href)) };
}

beforeEach(async () => {
  a = await createBusiness({ name: "A" });
  b = await createBusiness({ name: "B" });
  await fill(a);
  await fill(b);
  session.userId = a.userId;
});

it("finds products, orders and customers of the business only", async () => {
  const { response, groups, links } = await search(a.slug, "nimal");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(groups.map((group) => [group.label, group.results.length])).toEqual([
    ["Products", 1],
    ["Orders", 2],
    ["Customers", 2],
  ]);
  expect(links.every((href) => href.startsWith(`/w/${a.slug}/`))).toBe(true);
  expect(groups[2]!.results.map((item) => [item.title, item.detail])).toEqual([
    ["Nimal Buyers", "Trade buyer · Reseller"],
    ["Nimal Perera", "+94 77 123 4567 · 2 orders"],
  ]);
  const own = await admin().execute<{ id: string }>(
    sql`select id from products where business_id = ${a.businessId}`,
  );
  expect(groups[0]!.results.map((item) => item.id)).toEqual(own.map((row) => row.id));
});

it("finds by SKU, order number and phone, and treats % as a plain character", async () => {
  expect((await search(a.slug, "lamp-9")).groups[0]).toMatchObject({
    label: "Products",
    results: [{ title: "Nimal lamp 100%", code: "LAMP-9", detail: "" }],
  });
  expect((await search(a.slug, "TB-00002")).groups).toMatchObject([
    { label: "Orders", results: [{ title: "TB-00002" }] },
  ]);
  expect((await search(a.slug, "077 123 4567")).groups[0]?.results).toHaveLength(2);
  expect((await search(a.slug, "100%")).groups[0]?.label).toBe("Products");
  expect((await search(a.slug, "%%")).groups).toEqual([]);
  expect((await search(a.slug, "s")).groups).toEqual([]);
});

it("does not show staff who the approved buyers are", async () => {
  session.userId = await addMember(a.businessId, "staff");
  const { groups } = await search(a.slug, "nimal");
  expect(JSON.stringify(groups)).not.toContain("Nimal Buyers");
  expect(groups.find((group) => group.label === "Customers")?.results).toHaveLength(1);
});

it("answers 404 to other businesses, people with none, guests and a suspended business", async () => {
  expect((await search(b.slug, "nimal")).response.status).toBe(404);
  session.userId = (await createUser()).id;
  expect((await search(a.slug, "nimal")).response.status).toBe(404);
  session.userId = null;
  expect((await search(a.slug, "nimal")).response.status).toBe(404);
  session.userId = a.userId;
  await admin().execute(sql`update businesses set status = 'suspended' where id = ${a.businessId}`);
  expect((await search(a.slug, "nimal")).response.status).toBe(404);
});

it("stops a member who searches in a loop, in that business only", async () => {
  const key = rateLimitKey("workspace-search", a.businessId, a.userId);
  let status = 200;
  // Twice at most: the one-minute window may end between the hits and the search.
  for (let round = 0; round < 2 && status !== 429; round++) {
    await Promise.all(
      Array.from({ length: rateLimits.workspaceSearch.max }, () =>
        hitRateLimit(key, rateLimits.workspaceSearch),
      ),
    );
    status = (await search(a.slug, "nimal")).response.status;
  }
  expect(status).toBe(429);
  session.userId = b.userId;
  expect((await search(b.slug, "nimal")).response.status).toBe(200);
});
