import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import {
  addMember,
  admin,
  asMember,
  createBusiness as createTestBusiness,
  expectDatabaseError,
} from "@/test/tenancy";
import { setBusinessLogo } from "./businesses";
import { isLogoPathFor, logoImageType } from "./rules";
import { businesses } from "./schema";

const logoPath = (businessId: string, extension = "webp") =>
  `${businessId}/${randomUUID()}.${extension}`;

async function storedLogo(businessId: string) {
  const [row] = await admin().select().from(businesses).where(eq(businesses.id, businessId));
  return row?.logoPath ?? null;
}

describe("logoImageType", () => {
  const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(16).fill(0)]);

  it("recognises PNG, JPG and WebP by their first bytes", () => {
    expect(logoImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.extension).toBe(
      "png",
    );
    expect(logoImageType(bytes(0xff, 0xd8, 0xff, 0xe0))?.extension).toBe("jpg");
    expect(
      logoImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))?.contentType,
    ).toBe("image/webp");
  });

  it("refuses anything else, including SVG, GIF, other RIFF files and empty files", () => {
    expect(
      logoImageType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>")),
    ).toBe(null);
    expect(logoImageType(bytes(0x47, 0x49, 0x46, 0x38))).toBe(null);
    expect(logoImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBe(
      null,
    );
    expect(logoImageType(new Uint8Array())).toBe(null);
  });
});

describe("isLogoPathFor", () => {
  const id = randomUUID();
  it("accepts only our own file names inside the business folder", () => {
    expect(isLogoPathFor(id, logoPath(id))).toBe(true);
    expect(isLogoPathFor(id, logoPath(randomUUID()))).toBe(false);
    expect(isLogoPathFor(id, `${id}/../${randomUUID()}/x.webp`)).toBe(false);
    expect(isLogoPathFor(id, `${id}/${randomUUID()}.svg`)).toBe(false);
    expect(isLogoPathFor(id, `${id}/nested/${randomUUID()}.png`)).toBe(false);
  });
});

describe("setBusinessLogo", () => {
  it("lets an owner set and clear the logo, returning the previous file", async () => {
    const a = await createTestBusiness();
    const first = logoPath(a.businessId);
    const second = logoPath(a.businessId, "png");
    expect(await setBusinessLogo(a.businessId, a.userId, first)).toBe(null);
    expect(await setBusinessLogo(a.businessId, a.userId, second)).toBe(first);
    expect(await storedLogo(a.businessId)).toBe(second);
    expect(await setBusinessLogo(a.businessId, a.userId, null)).toBe(second);
    expect(await storedLogo(a.businessId)).toBe(null);
  });

  it("refuses a path in another business's folder", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    expect(() => setBusinessLogo(a.businessId, a.userId, logoPath(b.businessId))).toThrow();
    expect(await storedLogo(a.businessId)).toBe(null);
  });

  it("refuses staff, other businesses and suspended businesses", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    const path = logoPath(a.businessId);
    await expect(setBusinessLogo(a.businessId, staff, path)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setBusinessLogo(a.businessId, b.userId, path)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    await expect(setBusinessLogo(a.businessId, a.userId, path)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await storedLogo(a.businessId)).toBe(null);
  });
});

describe("businesses update policy", () => {
  it("lets the database itself refuse staff, even without the role check in withBusiness", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const updated = await asMember({ businessId: a.businessId, userId: staff }, ({ tx }) =>
      tx
        .update(businesses)
        .set({ name: "Changed by staff" })
        .where(eq(businesses.id, a.businessId))
        .returning({ id: businesses.id }),
    );
    expect(updated).toHaveLength(0);
    const [row] = await admin().select().from(businesses).where(eq(businesses.id, a.businessId));
    expect(row?.name).toBe("Business A");
  });

  it("still lets an owner update their own business", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const updated = await asMember(a, ({ tx }) =>
      tx
        .update(businesses)
        .set({ name: "Renamed" })
        .where(eq(businesses.id, a.businessId))
        .returning({ id: businesses.id }),
    );
    expect(updated).toHaveLength(1);
  });
});

describe("dealer_storage.can_manage_logos", () => {
  // Storage policies call this as the Supabase `authenticated` role, with auth.uid() from the token.
  async function canManage(userId: string, folder: string) {
    return admin().transaction(async (tx) => {
      await tx.execute(sql`select set_config('request.jwt.claim.sub', ${userId}, true)`);
      await tx.execute(sql`set local role authenticated`);
      const [row] = await tx.execute<{ allowed: boolean }>(
        sql`select dealer_storage.can_manage_logos(${folder}) as allowed`,
      );
      return row!.allowed;
    });
  }

  it("allows only owners of the active business named by the folder", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    expect(await canManage(a.userId, a.businessId)).toBe(true);
    expect(await canManage(staff, a.businessId)).toBe(false);
    expect(await canManage(b.userId, a.businessId)).toBe(false);
    expect(await canManage(a.userId, "not-a-uuid")).toBe(false);
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await canManage(a.userId, a.businessId)).toBe(false);
  });

  it("cannot be called by the app role or anonymous visitors", async () => {
    const a = await createTestBusiness();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.execute(sql`select dealer_storage.can_manage_logos(${a.businessId})`),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      admin().transaction(async (tx) => {
        await tx.execute(sql`set local role anon`);
        await tx.execute(sql`select dealer_storage.can_manage_logos(${a.businessId})`);
      }),
      /permission denied/,
    );
  });
});

describe("logos bucket policies", () => {
  // Runs SQL as a signed-in Supabase user, as Storage does for direct API calls.
  function asAuthUser<T>(
    userId: string,
    fn: (tx: Parameters<Parameters<ReturnType<typeof admin>["transaction"]>[0]>[0]) => Promise<T>,
  ) {
    return admin().transaction(async (tx) => {
      await tx.execute(sql`select set_config('request.jwt.claim.sub', ${userId}, true)`);
      await tx.execute(sql`set local role authenticated`);
      return fn(tx);
    });
  }
  const insert = (userId: string, name: string) =>
    asAuthUser(userId, (tx) =>
      tx.execute(sql`insert into storage.objects (bucket_id, name) values ('logos', ${name})`),
    );
  const objectsIn = async (businessId: string) =>
    (
      await admin().execute<{ name: string }>(
        sql`select name from storage.objects where name like ${`${businessId}/%`} order by name`,
      )
    ).map((row) => row.name);

  it("creates a public logos bucket limited to 2 MB images", async () => {
    const [bucket] = await admin().execute<{ public: boolean; file_size_limit: string }>(
      sql`select public, file_size_limit::text from storage.buckets where id = 'logos'`,
    );
    expect(bucket).toEqual({ public: true, file_size_limit: "2097152" });
  });

  it("lets an owner add files with our names in their own folder only", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    const staff = await addMember(a.businessId, "staff");
    const good = logoPath(a.businessId);
    await insert(a.userId, good);
    expect(await objectsIn(a.businessId)).toEqual([good]);

    for (const [userId, name] of [
      [b.userId, logoPath(a.businessId)],
      [staff, logoPath(a.businessId)],
      [a.userId, `${a.businessId}/nested/${randomUUID()}.png`],
      [a.userId, `${a.businessId}/${randomUUID()}.html`],
      [a.userId, `${a.businessId}/logo.png`],
    ] as const) {
      await expectDatabaseError(insert(userId, name), /row-level security/);
    }
    expect(await objectsIn(a.businessId)).toEqual([good]);
  });

  it("allows at most 3 files per business", async () => {
    const a = await createTestBusiness();
    for (let index = 0; index < 3; index++) await insert(a.userId, logoPath(a.businessId));
    await expectDatabaseError(insert(a.userId, logoPath(a.businessId)), /row-level security/);
    expect(await objectsIn(a.businessId)).toHaveLength(3);
  });

  it("lets only the owner see and delete a business's files, and nobody rename them", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    const path = logoPath(a.businessId);
    await insert(a.userId, path);

    const seenByB = await asAuthUser(b.userId, (tx) =>
      tx.execute(sql`delete from storage.objects where name = ${path} returning name`),
    );
    expect(seenByB).toHaveLength(0);
    const renamed = await asAuthUser(a.userId, (tx) =>
      tx.execute(
        sql`update storage.objects set name = ${logoPath(b.businessId)} where name = ${path} returning name`,
      ),
    );
    expect(renamed).toHaveLength(0);
    expect(await objectsIn(a.businessId)).toEqual([path]);

    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    await expectDatabaseError(insert(a.userId, logoPath(a.businessId)), /row-level security/);
    await admin()
      .update(businesses)
      .set({ status: "active" })
      .where(eq(businesses.id, a.businessId));

    const deleted = await asAuthUser(a.userId, (tx) =>
      tx.execute(sql`delete from storage.objects where name = ${path} returning name`),
    );
    expect(deleted).toHaveLength(1);
  });

  it("refuses a stored logo path that is not one of our file names", async () => {
    const a = await createTestBusiness();
    await expectDatabaseError(
      admin()
        .update(businesses)
        .set({ logoPath: `${a.businessId}/../x.png` })
        .where(eq(businesses.id, a.businessId)),
      /businesses_logo_path_check/,
    );
  });
});
