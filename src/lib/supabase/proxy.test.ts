import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../../../proxy";

// Stands in for Supabase: refreshes the session cookie, as it does on a real request.
let signedIn = false;
vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    {
      cookies,
    }: { cookies: { setAll: (list: unknown[], headers: Record<string, string>) => void } },
  ) => ({
    auth: {
      getClaims: async () => {
        cookies.setAll([{ name: "session", value: "fresh", options: { path: "/" } }], {
          "cache-control": "private, no-store",
        });
        return { data: signedIn ? { claims: { sub: "user" } } : null };
      },
    },
  }),
}));

const ask = (path: string, method = "GET") =>
  proxy(new NextRequest(`https://dealer.test${path}`, { method }));

beforeEach(() => {
  signedIn = false;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
});

describe("proxy", () => {
  it("serves a store at its public address and keeps the refreshed session", async () => {
    const response = await ask("/acme/products?q=bolt");
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://dealer.test/s/acme/products?q=bolt",
    );
    expect(response.cookies.get("session")?.value).toBe("fresh");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("moves old links for good, with their query", async () => {
    const response = await ask("/s/Acme/products?q=bolt");
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://dealer.test/acme/products?q=bolt");
  });

  it("still answers actions and visits sent to the old address", async () => {
    const response = await ask("/s/acme/events", "POST");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("still sends signed-out people from the workspace to sign in", async () => {
    const response = await ask("/w/acme");
    expect(response.headers.get("location")).toBe("https://dealer.test/sign-in?next=%2Fw%2Facme");
    signedIn = true;
    expect((await ask("/w/acme")).headers.get("location")).toBeNull();
  });
});
