import { expect, test } from "@playwright/test";

// Pages anyone can open without signing in.

test("landing, terms and privacy pages open", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const path of ["/terms", "/privacy"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("terms and privacy name who runs DEALER, and claim no company", async ({ page }) => {
  for (const path of ["/terms", "/privacy"]) {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Who runs DEALER" })).toBeVisible();
    await expect(main).toContainText(
      "Mohamed Amanullah, an individual trading as HACTION Business Solutions, Kattankudy, Sri Lanka",
    );
    await expect(main).toContainText("DEALER is not a company yet");
    await expect(
      main.getByRole("heading", { name: "When DEALER becomes a company" }),
    ).toBeVisible();
    await expect(main).not.toContainText(/\(Pvt\)|registered/i);
  }
});

test("the workspace sends signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/w/some-business/team");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fw%2Fsome-business%2Fteam$/);
  await expect(page.getByRole("button", { name: /Sign in with Google/ })).toBeVisible();
});

test("an unknown page shows not found", async ({ page }) => {
  // Two hyphens in a row: not an address a store can have (e2e/store.spec.ts covers those).
  const response = await page.goto("/no--such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("a made-up invite link explains that it is not valid", async ({ page }) => {
  await page.goto(`/invite/${"x".repeat(43)}`);
  await expect(page.getByRole("heading", { name: "This link is not valid" })).toBeVisible();
});

test("no other site can show our pages in a frame", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/some-store", "/api/none"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"]).toBe("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});
