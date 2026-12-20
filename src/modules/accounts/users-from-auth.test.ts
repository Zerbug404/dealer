import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, expectDatabaseError, asGuest } from "@/test/tenancy";

async function signUp(email: string, meta: Record<string, string>) {
  const id = randomUUID();
  await admin().execute(
    sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${JSON.stringify(meta)}::jsonb)`,
  );
  return id;
}

async function userRow(id: string) {
  const [row] = await admin().execute<{ email: string; name: string; avatar_url: string | null }>(
    sql`select email, name, avatar_url from users where id = ${id}`,
  );
  return row;
}

describe("users from Supabase Auth", () => {
  it("first sign-in creates the user with Google's name and picture", async () => {
    const id = await signUp(`${randomUUID()}@gmail.test`, {
      full_name: "Amaya Perera",
      avatar_url: "https://lh3.googleusercontent.com/a/photo",
    });
    expect(await userRow(id)).toMatchObject({
      name: "Amaya Perera",
      avatar_url: "https://lh3.googleusercontent.com/a/photo",
    });
  });

  it("an email change in Auth updates the user; a name they set stays", async () => {
    const id = await signUp(`${randomUUID()}@gmail.test`, { name: "Nimal" });
    await admin().execute(sql`update users set name = 'Nimal Silva' where id = ${id}`);
    const newEmail = `${randomUUID()}@gmail.test`;
    await admin().execute(
      sql`update auth.users set email = ${newEmail}, raw_user_meta_data = '{"name":"Other"}'::jsonb where id = ${id}`,
    );
    expect(await userRow(id)).toMatchObject({ email: newEmail, name: "Nimal Silva" });
  });

  it("the app role cannot call the sync function or touch auth.users", async () => {
    await expectDatabaseError(
      asGuest((tx) => tx.execute(sql`select app.sync_user_from_auth()`)),
      /permission denied|trigger functions can only be called as triggers/,
    );
    await expectDatabaseError(
      asGuest((tx) => tx.execute(sql`select * from auth.users`)),
      /permission denied/,
    );
  });
});

describe("users from Supabase Auth: edge cases", () => {
  it("Auth users without an email can both sign in", async () => {
    const first = randomUUID();
    const second = randomUUID();
    await admin().execute(sql`insert into auth.users (id) values (${first}), (${second})`);
    expect((await userRow(first))?.email).toBeNull();
    expect((await userRow(second))?.email).toBeNull();
  });

  it("deleting the Auth user removes the user, so the email can be used again", async () => {
    const email = `${randomUUID()}@gmail.test`;
    const id = await signUp(email, {});
    await admin().execute(sql`delete from auth.users where id = ${id}`);
    expect(await userRow(id)).toBeUndefined();
    const again = await signUp(email, {});
    expect((await userRow(again))?.email).toBe(email);
  });

  it("limits the name and ignores picture links that are not Google's", async () => {
    const id = await signUp(`${randomUUID()}@gmail.test`, {
      full_name: "x".repeat(500),
      avatar_url: "https://evil.example/track.png",
    });
    const row = await userRow(id);
    expect(row?.name).toHaveLength(120);
    expect(row?.avatar_url).toBeNull();
  });
});
