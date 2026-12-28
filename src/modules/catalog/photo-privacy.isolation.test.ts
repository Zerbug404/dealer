import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { withAdmin } from "@/lib/tenancy";
import {
  addMember,
  admin,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
  makeAdmin,
} from "@/test/tenancy";

// Who may open a product photo (migration 0032, decision 0041).

type Viewer = { id: string; sessionId?: string } | null;
const opening = "storage.object.get_authenticated";

/** The names of these photos that Storage would find for this person, during this operation. */
function seen(viewer: Viewer, names: string[], operation = opening) {
  return admin().transaction(async (tx) => {
    await tx.execute(sql`select set_config('storage.operation', ${operation}, true)`);
    if (viewer) {
      const claims = JSON.stringify({ sub: viewer.id, session_id: viewer.sessionId });
      await tx.execute(sql`select set_config('request.jwt.claim.sub', ${viewer.id}, true),
        set_config('request.jwt.claims', ${claims}, true)`);
    }
    await tx.execute(viewer ? sql`set local role authenticated` : sql`set local role anon`);
    const rows = await tx.execute<{ name: string }>(sql`select name from storage.objects
      where bucket_id = 'product-images'
        and name in (${sql.join(
          names.map((name) => sql`${name}`),
          sql`, `,
        )})`);
    return rows.map((row) => row.name).sort();
  });
}

async function storeFile(name: string) {
  await admin().execute(
    sql`insert into storage.objects (bucket_id, name) values ('product-images', ${name})`,
  );
}

async function addPhoto(businessId: string, status = "active") {
  const product = randomUUID();
  const path = `${businessId}/${product}/${randomUUID()}.webp`;
  await admin().execute(sql`insert into products (id, business_id, name, status, images)
    values (${product}, ${businessId}, 'Kettle', ${status}, array[${path}])`);
  await storeFile(path);
  return { product, path };
}

async function addCategoryPhoto(businessId: string) {
  const path = `${businessId}/categories/${randomUUID()}.webp`;
  await admin().execute(sql`insert into categories (business_id, name, slug, image_path)
    values (${businessId}, 'Kitchen', 'kitchen', ${path})`);
  await storeFile(path);
  return path;
}

const setStore = (businessId: string, state: string) =>
  admin().execute(sql`update businesses set store_state = ${state} where id = ${businessId}`);

let shop: Awaited<ReturnType<typeof createBusiness>>;
let other: Awaited<ReturnType<typeof createBusiness>>;
beforeEach(async () => {
  shop = await createBusiness({ name: "Business A" });
  other = await createBusiness({ name: "Business B" });
});

describe("product photo policies", () => {
  it("close the public address of the bucket and leave logos and banners public", async () => {
    const buckets = await admin().execute<{ id: string; public: boolean }>(
      sql`select id, public from storage.buckets order by id`,
    );
    expect([...buckets]).toEqual([
      { id: "logos", public: true },
      { id: "product-images", public: false },
      { id: "store-banners", public: true },
    ]);
  });

  it("show everyone the photos of active products and categories, and nothing else", async () => {
    const active = await addPhoto(shop.businessId);
    const hidden = await addPhoto(shop.businessId, "hidden");
    const category = await addCategoryPhoto(shop.businessId);
    // Files left behind: taken off their product, or in a folder of no product.
    const removed = `${shop.businessId}/${active.product}/${randomUUID()}.webp`;
    const orphan = `${shop.businessId}/${randomUUID()}/${randomUUID()}.webp`;
    for (const name of [removed, orphan]) await storeFile(name);
    const all = [active.path, hidden.path, category, removed, orphan];
    const open = [active.path, category].sort();
    expect(await seen(null, all)).toEqual(open);
    // Someone signed in, from another business, sees what the public rule gives through the
    // app, and nothing through their own session.
    expect(await seen({ id: other.userId }, all)).toEqual([]);

    await admin().execute(sql`update products set status = 'hidden' where id = ${active.product}`);
    expect(await seen(null, all)).toEqual([category]);
    await admin().execute(sql`delete from products where id = ${hidden.product}`);
    expect(await seen(null, all)).toEqual([category]);
  });

  it("follow the store: suspended, closed, waiting and declined stores show nothing", async () => {
    const { path } = await addPhoto(shop.businessId);
    const category = await addCategoryPhoto(shop.businessId);
    const names = [path, category];
    for (const state of ["closed", "waiting", "declined"]) {
      await setStore(shop.businessId, state);
      expect(await seen(null, names)).toEqual([]);
    }
    await setStore(shop.businessId, "open");
    expect(await seen(null, names)).toHaveLength(2);
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${shop.businessId}`,
    );
    expect(await seen(null, names)).toEqual([]);
  });

  it("let nobody list photos or ask for them in another way", async () => {
    const { path } = await addPhoto(shop.businessId);
    for (const operation of ["storage.object.list", "storage.object.sign", ""]) {
      expect(await seen(null, [path], operation)).toEqual([]);
    }
    await expectDatabaseError(
      admin().transaction(async (tx) => {
        await tx.execute(sql`set local role anon`);
        await tx.execute(sql`select dealer_storage.photo_business(${path})`);
      }),
      /permission denied/,
    );
  });

  it("let the seller's team see their hidden photos, and no other business's", async () => {
    const mine = await addPhoto(shop.businessId, "hidden");
    const theirs = await addPhoto(other.businessId, "hidden");
    const names = [mine.path, theirs.path];
    const staff = await addMember(shop.businessId, "staff");
    for (const id of [shop.userId, staff]) expect(await seen({ id }, names)).toEqual([mine.path]);
    expect(await seen({ id: other.userId }, names)).toEqual([theirs.path]);
    expect(await seen({ id: (await createUser()).id }, names)).toEqual([]);
  });

  it("let an admin with a two-step session preview a waiting store only", async () => {
    const boss = await makeAdmin((await createUser("Super admin")).id);
    const active = await addPhoto(shop.businessId);
    const hidden = await addPhoto(shop.businessId, "hidden");
    const names = [active.path, hidden.path];
    const viewer = { id: boss.id, sessionId: boss.sessionId };
    await setStore(shop.businessId, "waiting");
    expect(await seen(viewer, names)).toEqual([active.path]);
    expect(await seen({ id: boss.id }, names)).toEqual([]);
    expect(await seen({ id: boss.id, sessionId: randomUUID() }, names)).toEqual([]);
    expect(await seen({ id: other.userId, sessionId: boss.sessionId }, names)).toEqual([]);
    for (const state of ["closed", "declined"]) {
      await setStore(shop.businessId, state);
      expect(await seen(viewer, names)).toEqual([]);
    }
  });

  it("give a business's photo paths to admins only", async () => {
    const { path } = await addPhoto(shop.businessId, "hidden");
    const category = await addCategoryPhoto(shop.businessId);
    await addPhoto(other.businessId);
    const list = sql`select path from app.admin_business_photos(${shop.businessId})`;
    const boss = await makeAdmin((await createUser("Super admin")).id);
    const rows = await withAdmin(boss, ({ tx }) => tx.execute<{ path: string }>(list));
    expect(rows.map((row) => row.path).sort()).toEqual([path, category].sort());
    await expectDatabaseError(
      asMember(shop, ({ tx }) => tx.execute(list)),
      /not a platform admin/,
    );
  });
});
