import { beforeEach, expect, it, vi } from "vitest";
import { getAdminSession } from "./auth";

// Two-step sign-in is judged from one claim of the verified token (decision 0013).

const token = vi.hoisted(() => ({ result: {} as unknown }));
vi.mock("next/cache", () => ({ io: async () => undefined }));
vi.mock("./supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getClaims: async () => token.result } }),
}));

const claims = (extra: object) => ({
  data: { claims: { sub: "user-1", email: "a@example.test", ...extra } },
  error: null,
});

beforeEach(() => {
  token.result = { data: null, error: null };
});

it("counts a session as two-step only at assurance level aal2", async () => {
  const amr = [{ method: "totp", timestamp: Date.now() / 1000 }];
  token.result = claims({ aal: "aal2", amr });
  expect(await getAdminSession()).toEqual({ id: "user-1", email: "a@example.test", twoStep: true });
  for (const aal of ["aal1", undefined, null, true, "AAL2", ["aal2"], "aal3"]) {
    token.result = claims({ aal, amr });
    expect((await getAdminSession())?.twoStep).toBe(false);
  }
});

it("asks for the code again once it is 12 hours old", async () => {
  const amr = [{ method: "totp", timestamp: Date.now() / 1000 - 12 * 3600 }];
  token.result = claims({ aal: "aal2", amr });
  expect(await getAdminSession()).toMatchObject({ id: "user-1", twoStep: false });
});

it("gives no session without a verified user", async () => {
  expect(await getAdminSession()).toBeNull();
  token.result = { ...claims({ aal: "aal2" }), error: new Error("expired") };
  expect(await getAdminSession()).toBeNull();
  token.result = { data: { claims: { aal: "aal2" } }, error: null };
  expect(await getAdminSession()).toBeNull();
});
