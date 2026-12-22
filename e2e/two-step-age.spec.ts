import { expect, test } from "@playwright/test";
import { createUser, directSession } from "./support/supabase";
import { totp } from "./support/totp";

// The admin pages ask for a code again after 12 hours, counted from the time Supabase
// puts in the session's token. If a second code did not move that time, an admin would
// be sent back to the code screen until they signed out.
test("a new code renews the time of the last code in the session", async () => {
  const supabase = await directSession(await createUser("Renewing Admin"));
  const codeTime = async () => {
    const { data } = await supabase.auth.getClaims();
    const amr = data?.claims.amr as { method: string; timestamp: number }[];
    return amr.find((entry) => entry.method === "totp")!.timestamp;
  };
  const { data: factor, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
  expect(error).toBeNull();
  const enter = (code: string) =>
    supabase.auth.mfa.challengeAndVerify({ factorId: factor!.id, code });

  expect((await enter(totp(factor!.totp.secret))).error).toBeNull();
  const first = await codeTime();
  expect(Math.abs(Date.now() / 1000 - first)).toBeLessThan(60);

  // Refreshing the token, which happens every hour, must not count as a new code.
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  expect((await supabase.auth.refreshSession()).error).toBeNull();
  expect(await codeTime()).toBe(first);

  expect((await enter(totp(factor!.totp.secret, Date.now() + 30_000))).error).toBeNull();
  expect(await codeTime()).toBeGreaterThan(first);
});
