import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isLinkPreview } from "@/lib/link-preview";
import { order } from "@/test/orders";
import { createBusiness } from "@/test/tenancy";
import { checkOrderNumberAction } from "./order-access-actions";
import { openOrder } from "./order-link";

// The number check on an order link (decision 0030). The limits and who it refuses are tested
// in order-access.isolation.test.ts.

const cookiesSet = vi.hoisted(() => [] as [string, string, Record<string, unknown>][]);
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: (...cookie: [string, string, Record<string, unknown>]) => cookiesSet.push(cookie),
  }),
}));

beforeEach(() => {
  cookiesSet.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.dealer.test");
});

function check(token: unknown, phone: string) {
  const form = new FormData();
  form.set("phone", phone);
  return checkOrderNumberAction(token, { error: null, typed: "" }, form);
}

describe("checkOrderNumberAction", () => {
  it.each(["0771234567", "077 123 4567", "+94 77 123 4567", "94771234567"])(
    "opens the order in this browser for 7 days when given %s",
    async (typed) => {
      const { token } = await order(await createBusiness());
      expect(await check(token, typed)).toEqual({ error: null, typed: "" });
      expect(cookiesSet).toEqual([
        [
          "dealer_order",
          expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          {
            httpOnly: true,
            sameSite: "lax",
            secure: true,
            path: `/o/${token}`,
            maxAge: 7 * 86_400,
          },
        ],
      ]);
      const browserHash = createHash("sha256").update(cookiesSet[0]![1]).digest("hex");
      expect(await openOrder(token, { userId: null, browserHash })).toMatchObject({
        viewer: "buyer",
      });
    },
  );

  it("says what went wrong, keeps what was typed and remembers nothing", async () => {
    const { token } = await order(await createBusiness());
    expect(await check(token, "0770000000")).toEqual({
      error: "That number doesn’t match this order. Check it and try again.",
      typed: "0770000000",
    });
    expect((await check(token, "hello")).error).toMatch(/^Enter a WhatsApp number/);
    for (let count = 0; count < 4; count += 1) await check(token, "0770000000");
    expect((await check(token, "0771234567")).error).toMatch(/^Too many tries/);
    for (const wrong of ["x".repeat(43), "../admin", null, 7]) {
      expect((await check(wrong, "0771234567")).error).toMatch(/^This order link is not valid/);
    }
    expect(cookiesSet).toEqual([]);
  });
});

describe("isLinkPreview", () => {
  it("knows the tools that draw previews from the browsers people use", () => {
    for (const tool of [
      "WhatsApp/2.23.20.0 A",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "TelegramBot (like TwitterBot)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    ]) {
      expect(isLinkPreview(tool)).toBe(true);
    }
    for (const person of [
      null,
      "Mozilla/5.0 (Linux; Android 14; SM-A156E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0]",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0",
    ]) {
      expect(isLinkPreview(person)).toBe(false);
    }
  });
});
