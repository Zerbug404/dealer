import { expect, test } from "@playwright/test";
import { addPlatformAdmin, approveAuthenticator } from "./support/catalog";
import { cookieSession, createUser } from "./support/supabase";
import { totp } from "./support/totp";

// Someone with an admin's session can add an authenticator of their own through Supabase,
// use it for a fresh code and remove it again. The token still says two-step with a new
// time, so the database checks which authenticator the session used (decision 0014).
test("another authenticator never opens the admin pages, even after it is removed", async ({
  browser,
  baseURL,
}) => {
  const admin = await createUser("Ruwan Admin");
  await addPlatformAdmin(admin.id);
  const { supabase, addTo } = await cookieSession(admin);
  const setUp = async (friendlyName: string) => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName });
    expect(error).toBeNull();
    const verified = await supabase.auth.mfa.challengeAndVerify({
      factorId: data!.id,
      code: totp(data!.totp.secret),
    });
    expect(verified.error).toBeNull();
    return data!.id;
  };

  await setUp("Approved");
  await approveAuthenticator(admin.id);
  const context = await browser.newContext();
  const page = await context.newPage();
  await addTo(context, baseURL!);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Businesses" })).toBeVisible();

  const rival = await setUp("Rival");
  await addTo(context, baseURL!);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

  expect((await supabase.auth.mfa.unenroll({ factorId: rival })).error).toBeNull();
  const { data } = await supabase.auth.getClaims();
  expect(data?.claims.aal).toBe("aal2");
  await addTo(context, baseURL!);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
