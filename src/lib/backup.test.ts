import { describe, expect, test } from "vitest";
import { differences } from "../../scripts/backup/supabase.mjs";

const saved = {
  tables: {
    "public.orders": { rows: 2, fingerprint: "a" },
    "auth.users": { rows: 3, fingerprint: "" },
  },
  rules: ["grant orders dealer_app SELECT #1", "policy members #2"],
};

describe("comparing a restored database with its backup", () => {
  test("finds nothing when they match", () => {
    expect(differences(saved, structuredClone(saved))).toEqual([]);
  });

  test("names lost rows, changed contents, missing tables and changed access rules", () => {
    const orders = (rows: number, fingerprint: string) => ({
      ...saved,
      tables: { ...saved.tables, "public.orders": { rows, fingerprint } },
    });
    expect(differences(saved, orders(1, "b"))).toEqual(["public.orders: 2 rows, now 1"]);
    expect(differences(saved, orders(2, "b"))).toEqual(["public.orders: the contents differ"]);
    expect(
      differences(saved, { ...saved, tables: { "auth.users": saved.tables["auth.users"] } }),
    ).toEqual(["public.orders: the table is missing"]);
    expect(
      differences(saved, { ...saved, rules: [saved.rules[0], "grant orders anon SELECT #3"] }),
    ).toEqual([
      "1 access rules or functions are missing, such as: policy members",
      "1 access rules or functions are new, such as: grant orders anon SELECT",
    ]);
  });
});
