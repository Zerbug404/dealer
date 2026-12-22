import { describe, expect, it, vi } from "vitest";
import { maxTurnstileTokenLength, verifyTurnstile } from "./turnstile";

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
    expect(await verifyTurnstile(undefined, { secret: "s", fetcher })).toBe("failed");
    expect(await verifyTurnstile("", { secret: "s", fetcher })).toBe("failed");
    expect(
      await verifyTurnstile("x".repeat(maxTurnstileTokenLength + 1), { secret: "s", fetcher }),
    ).toBe("failed");
    expect(fetcher).not.toHaveBeenCalled();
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
