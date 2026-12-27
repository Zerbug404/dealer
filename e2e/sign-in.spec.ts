import { expect, test, type Page, type Request } from "@playwright/test";
import { createUser, signIn } from "./support/supabase";
import { createBusiness, uniqueSlug } from "./support/workspace";

// The local stack has no Google, so these tests stop at Supabase's sign-in address: getting
// there means the server accepted the press.
const toGoogle = (page: Page) =>
  page.waitForRequest((request) => request.url().includes("/auth/v1/authorize?provider=google"));
const scripts = "**/_next/static/chunks/*.js";
const secret = "/invite/SECRETSECRETSECRET";
const signInPage = `/sign-in?next=${encodeURIComponent(secret)}`;

/** Leaves the page for Google and checks that no other site was told the secret address. */
async function pressAndLeave(page: Page, button: string, hidden: string) {
  const outside: Request[] = [];
  const own = new URL(page.url()).origin;
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== own) outside.push(request);
  });
  const leaving = toGoogle(page);
  await page.getByRole("button", { name: button }).click({ noWaitAfter: true });
  const request = await leaving;
  const returnTo = new URL(new URL(request.url()).searchParams.get("redirect_to")!);
  expect(returnTo.searchParams.get("next")).toBe(hidden);
  expect(outside.length).toBeGreaterThan(0);
  for (const sent of outside) {
    expect((await sent.allHeaders()).referer ?? "").not.toContain("invite");
  }
}

for (const [label, viewport] of [
  ["phone", { width: 360, height: 780 }],
  ["desktop", { width: 1440, height: 900 }],
] as const) {
  test.describe(`sign-in on a ${label}`, () => {
    test.use({ viewport });

    test("works when the page's scripts never load", async ({ page }) => {
      await page.route(scripts, (route) => route.abort());
      await page.goto(signInPage);
      await pressAndLeave(page, "Sign in with Google", secret);
    });

    test("works when pressed while the scripts are still loading", async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(scripts, async (route) => {
        await held;
        await route.continue().catch(() => {});
      });
      await page.goto(signInPage, { waitUntil: "commit" });
      await pressAndLeave(page, "Sign in with Google", secret);
      release();
    });

    test("works once the page is ready", async ({ page }) => {
      await page.goto(signInPage, { waitUntil: "networkidle" });
      await pressAndLeave(page, "Sign in with Google", secret);
    });
  });
}

test("one press is sent once, and a lost connection can be tried again", async ({ page }) => {
  await page.goto("/sign-in", { waitUntil: "networkidle" });
  let online = false;
  let sent = 0;
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/sign-in", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent += 1;
    if (!online) return route.abort();
    await held;
    return route.continue();
  });

  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(page.getByText("Could not reach DEALER.")).toBeVisible();
  expect(sent).toBe(1);

  online = true;
  const leaving = toGoogle(page);
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  const opening = page.getByRole("button", { name: "Opening Google" });
  await expect(opening).toHaveAttribute("aria-busy", "true");
  await expect(page.getByText("Could not reach DEALER.")).toHaveCount(0);
  await opening.click({ force: true });
  await opening.press("Enter");
  expect(sent).toBe(2);
  answer();
  await leaving;
  expect(sent).toBe(2);
});

test("says at once when Google sign-in is not available", async ({ page }) => {
  await page.goto("/sign-in", { waitUntil: "networkidle" });
  // The answer the action gives when Supabase cannot start sign-in.
  await page.route("**/sign-in", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 303,
          headers: { "x-action-redirect": "/sign-in?error=unavailable&next=%2Fw;push" },
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(page.getByText("Google sign-in is not available right now.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
});

test("an unknown error in the address shows the plain form", async ({ page }) => {
  await page.goto("/sign-in?error=constructor");
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
});

test("a form sent from another site is refused", async ({ page, request, baseURL }) => {
  await page.goto("/sign-in");
  const form = page.locator("form").filter({ has: page.getByRole("button") });
  await expect(form).toBeVisible();
  const fields = await form
    .locator("input[type=hidden]")
    .evaluateAll((inputs) =>
      Object.fromEntries(
        inputs.map((i) => [(i as HTMLInputElement).name, (i as HTMLInputElement).value]),
      ),
    );
  const send = (origin: string) =>
    request.post("/sign-in", { headers: { origin }, multipart: fields, maxRedirects: 0 });
  expect((await send(baseURL!)).status()).toBe(303);
  expect((await send("https://evil.example")).status()).toBe(500);
  expect((await send("null")).status()).toBe(500);
});

test("someone without an account is told that new accounts are closed", async ({ page }) => {
  await page.goto("/auth/callback?next=%2Fw&error=access_denied&error_code=signup_disabled");
  await expect(page).toHaveURL(/\/sign-in\?error=closed/);
  await expect(
    page.getByRole("alert").filter({ hasText: "New accounts are not open yet." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await expect(page.getByText("Signing in creates your account")).toHaveCount(0);
});

test("an invite link works before the page's scripts load", async ({ browser, baseURL }) => {
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await signIn(ownerContext, await createUser("Early Owner"), baseURL!);
  const slug = uniqueSlug("invite");
  await createBusiness(owner, "Early Invites", slug);
  await owner.goto(`/w/${slug}/team`);
  await owner.getByRole("button", { name: "Create invite link" }).click();
  const link = new URL(await owner.getByLabel("Invite link for staff").inputValue()).pathname;
  await ownerContext.close();

  const guestContext = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const guest = await guestContext.newPage();
  await guest.route(scripts, (route) => route.abort());
  await guest.goto(link);
  await expect(guest.getByText("You need a DEALER account to join.")).toBeVisible();
  await pressAndLeave(guest, "Sign in with Google to join", link);
  await guestContext.close();
});
