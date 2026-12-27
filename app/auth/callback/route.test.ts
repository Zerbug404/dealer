import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

let exchangeError: Error | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: exchangeError }) },
  }),
}));

const back = async (query: string) => {
  const response = await GET(new NextRequest(`https://dealer.test/auth/callback?${query}`));
  return response.headers.get("location");
};

beforeEach(() => {
  exchangeError = null;
});

describe("coming back from Google", () => {
  it("goes on to the page the person asked for", async () => {
    expect(await back("code=abc&next=%2Fw%2Fshop")).toBe("https://dealer.test/w/shop");
  });

  it("says that new accounts are closed, and keeps where the person was going", async () => {
    expect(
      await back(
        "next=%2Finvite%2Fabc&error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance",
      ),
    ).toBe("https://dealer.test/sign-in?error=closed&next=%2Finvite%2Fabc");
  });

  it("offers another try after a cancelled or failed sign-in", async () => {
    const again = "https://dealer.test/sign-in?error=failed&next=%2Fw";
    expect(await back("error=access_denied&error_description=The+user+denied+access")).toBe(again);
    exchangeError = new Error("expired");
    expect(await back("code=old")).toBe(again);
  });

  it("never sends anyone to another site", async () => {
    expect(await back("code=abc&next=https%3A%2F%2Fevil.example")).toBe("https://dealer.test/w");
    expect(await back("error_code=signup_disabled&next=%2F%2Fevil.example")).toBe(
      "https://dealer.test/sign-in?error=closed&next=%2Fw",
    );
  });
});
