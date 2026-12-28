import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { cookieSession, createUser, directSession, signIn } from "./support/supabase";
import { totp } from "./support/totp";

test("a person sets up an authenticator app and enters a code in a new session", async ({
  browser,
  baseURL,
}) => {
  const user = await createUser("Ruwan Admin");
  const first = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await first.newPage();
  await page.goto("/account/two-step");
  await expect(page).toHaveURL(/\/sign-in\?next=/);

  await signIn(first, user, baseURL!);
  await page.goto("/account/two-step?next=/terms");
  await page.getByRole("button", { name: "Set up authenticator app" }).click();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  const key = await page.getByText(/^[A-Z2-7]{16,}$/).innerText();
  await expectAccessible(page);

  // Someone else with the same sign-in starts a setup of their own at the same time.
  const rival = await (
    await directSession(user)
  ).auth.mfa.enroll({ factorType: "totp", friendlyName: "Rival" });
  expect(rival.error).toBeNull();

  // A wrong code is refused with words, and the same setup can still be finished.
  const right = totp(key);
  await page.getByLabel("6-digit code").fill(right === "000000" ? "000001" : "000000");
  await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expect(page.getByText(/That code did not match/)).toBeVisible();
  await page.getByLabel("6-digit code").fill(totp(key));
  await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expect(page).toHaveURL(`${baseURL}/terms`);
  await page.goto("/account/two-step");
  await expect(page.getByText("you entered your code for this session")).toBeVisible();
  await first.close();

  // Their setup is worth nothing now, even without going through DEALER.
  const later = await directSession(user);
  const { data: factors } = await later.auth.mfa.listFactors();
  expect(factors?.all).toHaveLength(1);
  const leftover = await later.auth.mfa.challengeAndVerify({
    factorId: rival.data!.id,
    code: totp((rival.data as { totp: { secret: string } }).totp.secret),
  });
  expect(leftover.error).not.toBeNull();
  const another = await later.auth.mfa.enroll({ factorType: "totp", friendlyName: "Another" });
  expect(another.error).not.toBeNull();

  // A new sign-in starts without it and asks for a code, never for a new setup.
  const second = await browser.newContext();
  const again = await second.newPage();
  await signIn(second, user, baseURL!);
  await again.goto("/account/two-step?next=/terms");
  await expect(again.getByRole("button", { name: "Set up authenticator app" })).toHaveCount(0);
  await expectAccessible(again);
  // The next code: the app never accepts one that was already used.
  await again.getByLabel("6-digit code").fill(totp(key, Date.now() + 30_000));
  await again.getByRole("button", { name: "Continue" }).click();
  await expect(again).toHaveURL(`${baseURL}/terms`);
  await second.close();
});

test("the code boxes take pasting, typing over a digit and a filled-in code", async ({
  browser,
  baseURL,
}) => {
  const user = await createUser("Boxes Admin");
  const { supabase } = await cookieSession(user);
  const { data: factor } = await supabase.auth.mfa.enroll({ factorType: "totp" });
  const key = factor!.totp.secret;
  const id = factor!.id;
  expect(
    (await supabase.auth.mfa.challengeAndVerify({ factorId: id, code: totp(key) })).error,
  ).toBeNull();

  const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
  await signIn(context, user, baseURL!);
  const page = await context.newPage();
  await page.goto("/account/two-step?next=/terms");
  const code = page.getByLabel("6-digit code");
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("autocomplete", "one-time-code");
  // Nothing sticks out sideways on the narrowest screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const paste = (text: string) =>
    code.evaluate((_, value) => document.execCommand("insertText", false, value), text);
  await paste("123 456");
  await expect(code).toHaveValue("123456");
  await page.keyboard.type("7x");
  await expect(code).toHaveValue("123456");

  // A click on the left half of the third box, then a digit, replaces the 3.
  const box = (await code.boundingBox())!;
  await code.click({ position: { x: (box.width / 6) * 2 + 8, y: box.height / 2 } });
  await page.keyboard.type("9");
  await expect(code).toHaveValue("129456");
  await page.keyboard.press("Backspace");
  await expect(code).toHaveValue("12456");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Enter the 6 digits from your authenticator app.")).toBeVisible();
  await expect(code).toBeFocused();
  // The whole code is selected, and shown so, ready to be typed over.
  await expect(page.locator("form [data-current]")).toHaveCount(5);
  await expectAccessible(page);

  // A password app sets the value itself. The digits are drawn, and the code is accepted.
  const next = totp(key, Date.now() + 30_000);
  await code.evaluate((input: HTMLInputElement, value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, next);
  await expect(page.locator("form")).toContainText(next);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${baseURL}/terms`);
  await context.close();
});
