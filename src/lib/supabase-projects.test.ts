import { describe, expect, test } from "vitest";
import { assertIsolated, projectOf, supabaseProjects } from "./supabase-projects.mjs";

const live = supabaseProjects.production;
const other = "abcdefghijklmnopqrst";
const pooler = (id: string) =>
  `postgres://dealer_app.${id}:<password>@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres`;

describe("which project an address belongs to", () => {
  test.each([
    [`https://${live}.supabase.co`, live],
    [`postgres://postgres:<password>@db.${live}.supabase.co:5432/postgres`, live],
    [pooler(live), live],
    ["postgres://dealer_app:<password>@localhost:54329/dealer_test", "local"],
    ["http://127.0.0.1:54321", "local"],
    [
      "postgres://dealer_app:<password>@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres",
      "unknown",
    ],
    [`https://${live}.supabase.co.example.com`, "unknown"],
    [`postgres://a.${live}:<password>@example.com/postgres`, "unknown"],
    ["not an address", "unknown"],
  ])("%s", (address, project) => {
    expect(projectOf(address)).toBe(project);
  });
});

describe("keeping environments apart", () => {
  const names = ["NEXT_PUBLIC_SUPABASE_URL", "DATABASE_URL", "DATABASE_ADMIN_URL"];

  test.each([undefined, "preview", "development"])(
    "refuses the production database when VERCEL_ENV is %s",
    (VERCEL_ENV) => {
      for (const name of names) {
        const env = {
          VERCEL_ENV,
          [name]: name.startsWith("NEXT") ? `https://${live}.supabase.co` : pooler(live),
        };
        expect(() => assertIsolated(env)).toThrow(`${name} points at the PRODUCTION database`);
      }
    },
  );

  test("refuses unrecognised and unlisted projects outside production", () => {
    expect(() => assertIsolated({ DATABASE_URL: pooler(other) })).toThrow();
    expect(() =>
      assertIsolated({ DATABASE_URL: "postgres://a:<password>@example.com/db" }),
    ).toThrow();
  });

  test("allows local databases and unset addresses outside production", () => {
    expect(() =>
      assertIsolated({ DATABASE_URL: "postgres://a:<password>@localhost/db" }),
    ).not.toThrow();
    expect(() => assertIsolated({})).not.toThrow();
  });

  test("the development project is allowed everywhere except the live site", () => {
    const development = supabaseProjects.development ?? "";
    expect(development).not.toBe(live);
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: `https://${development}.supabase.co`,
      DATABASE_URL: pooler(development),
    };
    expect(() => assertIsolated({ ...env, VERCEL_ENV: "preview" })).not.toThrow();
    expect(() => assertIsolated(env)).not.toThrow();
    expect(() => assertIsolated({ ...env, VERCEL_ENV: "production" })).toThrow();
  });

  test("production uses only the production project, for every address", () => {
    const env = {
      VERCEL_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: `https://${live}.supabase.co`,
    };
    expect(() => assertIsolated({ ...env, DATABASE_URL: pooler(live) })).not.toThrow();
    expect(() => assertIsolated({ ...env, DATABASE_URL: pooler(other) })).toThrow("DATABASE_URL");
    expect(() =>
      assertIsolated({ ...env, DATABASE_URL: "postgres://a:<password>@localhost/db" }),
    ).toThrow();
  });

  test("never prints an address, which can hold a password", () => {
    expect(() => assertIsolated({ DATABASE_URL: pooler(live) })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret") }),
    );
  });
});
