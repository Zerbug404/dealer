import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support/axe";
import { createUser, directSession, signIn } from "./support/supabase";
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
