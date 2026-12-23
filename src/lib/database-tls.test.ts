import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { databaseTls } from "./database-tls";

const remote = "postgres://db.example.test:6543/postgres";

describe("database encryption", () => {
  it("is required for every hosted address, even one that turns it off", () => {
    for (const address of [remote, `${remote}?sslmode=disable`, `${remote}?ssl=false`]) {
      expect(databaseTls(address)).toBe("require");
      // What the driver makes of it: our option wins over the address.
      const client = postgres(address, { ssl: databaseTls(address) });
      expect(client.options.ssl).toBe("require");
    }
  });

  it("keeps certificate checks that the address asks for", () => {
    expect(databaseTls(`${remote}?sslmode=verify-full`)).toBe("verify-full");
  });

  it("is off for this computer's own test database, and not for look-alike names", () => {
    expect(databaseTls("postgres://localhost:54329/dealer_test")).toBe(false);
    expect(databaseTls("postgres://127.0.0.1:54322/postgres")).toBe(false);
    expect(databaseTls("postgres://localhost.example.test:5432/postgres")).toBe("require");
  });
});
