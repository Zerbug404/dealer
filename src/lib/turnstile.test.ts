import { describe, expect, it, vi } from "vitest";
import { maxTurnstileTokenLength, turnstileHostnames, verifyTurnstile } from "./turnstile";

const answer = (body: unknown, ok = true) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 }));

describe("verifyTurnstile", () => {
  it("passes only when Cloudflare says the token is genuine", async () => {
    const fetcher = answer({ success: true });
    expect(await verifyTurnstile("token", { secret: "s", fetcher })).toBe("passed");
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(String(init.body)).toBe("secret=s&response=token");

    expect(
      await verifyTurnstile("token", { secret: "s", fetcher: answer({ success: false }) }),
    ).toBe("failed");
    expect(await verifyTurnstile("token", { secret: "s", fetcher: answer({}, false) })).toBe(
      "failed",
    );
  });

  it("fails without asking for a missing or oversized token", async () => {
    const fetcher = answer({ success: true });
    expect(await verifyTurnstile(undefined, { secret: "s", fetcher })).toBe("missing");
    expect(await verifyTurnstile("", { secret: "s", fetcher })).toBe("missing");
    expect(
      await verifyTurnstile("x".repeat(maxTurnstileTokenLength + 1), { secret: "s", fetcher }),
    ).toBe("failed");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails a token from another action, or in production from another host", async () => {
    const ok = (body: object) => ({ secret: "s", fetcher: answer({ success: true, ...body }) });
    expect(await verifyTurnstile("t", ok({ action: "login" }))).toBe("failed");
    expect(await verifyTurnstile("t", ok({ action: "checkout" }))).toBe("passed");
    const beta = { ...ok({ action: "checkout" }), action: "beta" } as const;
    expect(await verifyTurnstile("t", beta)).toBe("failed");
    const live = (hostname: string) => ({
      ...ok({ action: "checkout", hostname }),
      production: true,
      hostnames: ["www.dealer.lk", "dealer.lk"],
    });
    expect(await verifyTurnstile("t", live("www.dealer.lk"))).toBe("passed");
    expect(await verifyTurnstile("t", live("DEALER.lk"))).toBe("passed");
    expect(await verifyTurnstile("t", live("example.com"))).toBe("failed");
    expect(await verifyTurnstile("t", { ...live("www.dealer.lk"), hostnames: [] })).toBe("failed");
  });

  it("takes the hosts from the site address, or from TURNSTILE_HOSTNAMES", () => {
    expect(turnstileHostnames({ NEXT_PUBLIC_SITE_URL: "https://www.dealer.lk" })).toEqual([
      "www.dealer.lk",
      "dealer.lk",
    ]);
    expect(turnstileHostnames({ NEXT_PUBLIC_SITE_URL: "https://dealer.lk/" })).toEqual([
      "dealer.lk",
      "www.dealer.lk",
    ]);
    expect(
      turnstileHostnames({
        NEXT_PUBLIC_SITE_URL: "https://dealer.lk",
        TURNSTILE_HOSTNAMES: " Example.com ",
      }),
    ).toEqual(["example.com"]);
    expect(turnstileHostnames({})).toEqual([]);
  });

  it("fails when Cloudflare cannot be reached", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await verifyTurnstile("token", { secret: "s", fetcher })).toBe("failed");
  });

  it("refuses in production without a secret and passes in development", async () => {
    expect(await verifyTurnstile("token", { secret: "", production: true })).toBe("unavailable");
    expect(await verifyTurnstile(undefined, { secret: "", production: false })).toBe("passed");
  });
});
