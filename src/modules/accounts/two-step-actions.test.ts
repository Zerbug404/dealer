import { beforeEach, describe, expect, it, vi } from "vitest";
import { readCode } from "./two-step";

// Setting up and entering authenticator codes (docs/specs/M6-launch.md, ticket 3).
// Supabase holds the factors; these tests check what we ask of it and when.

type Factor = { id: string; factor_type: string; status: string };
const state = vi.hoisted(() => ({
  session: null as { id: string; email: string; twoStep: boolean } | null,
  factors: [] as Factor[],
  verifyError: null as { code?: string; status?: number } | null,
  calls: [] as unknown[],
}));
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => state.session }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      mfa: {
        listFactors: async () => ({ data: { all: state.factors }, error: null }),
        unenroll: async (input: unknown) => (state.calls.push(["unenroll", input]), {}),
        enroll: async (input: unknown) => {
          state.calls.push(["enroll", input]);
          return { data: { id: "new", totp: { qr_code: "data:qr", secret: "KEY" } }, error: null };
        },
        challengeAndVerify: async (input: unknown) => {
          state.calls.push(["verify", input]);
          return { error: state.verifyError };
        },
      },
    },
  }),
}));

const actions = () => import("./two-step-actions");
const factor = (id: string, status: string, factor_type = "totp") => ({ id, status, factor_type });

beforeEach(() => {
  state.session = { id: "user", email: "a@example.test", twoStep: false };
  state.factors = [];
  state.verifyError = null;
  state.calls = [];
});

it("reads 6 digits, with the spaces apps show, and nothing else", () => {
  expect(readCode("123456")).toBe("123456");
  expect(readCode(" 123 456 ")).toBe("123456");
  for (const bad of ["12345", "1234567", "12345a", "", "١٢٣٤٥٦", null, 123456, "1".repeat(5000)]) {
    expect(readCode(bad)).toBeNull();
  }
});

it("refuses everything when signed out", async () => {
  state.session = null;
  const { startTwoStepAction, finishTwoStepAction, enterCodeAction } = await actions();
  for (const result of [
    await startTwoStepAction(),
    await finishTwoStepAction("new", "123456"),
    await enterCodeAction("123456"),
  ]) {
    expect(result.ok).toBe(false);
  }
  expect(state.calls).toEqual([]);
});

describe("setting up", () => {
  it("replaces an unfinished setup with a new key", async () => {
    state.factors = [factor("old", "unverified"), factor("phone", "unverified", "phone")];
    expect(await (await actions()).startTwoStepAction()).toEqual({
      ok: true,
      factorId: "new",
      qrCode: "data:qr",
      key: "KEY",
    });
    expect(state.calls).toEqual([
      ["unenroll", { factorId: "old" }],
      ["enroll", { factorType: "totp", issuer: "DEALER" }],
    ]);
  });

  it("never adds a second app or removes a finished one", async () => {
    state.factors = [factor("mine", "verified")];
    expect((await (await actions()).startTwoStepAction()).ok).toBe(false);
    expect(state.calls).toEqual([]);
  });

  it("finishes only the person's own unfinished setup", async () => {
    state.factors = [factor("new", "unverified"), factor("mine", "verified")];
    const { finishTwoStepAction } = await actions();
    expect((await finishTwoStepAction("other", "123456")).ok).toBe(false);
    expect((await finishTwoStepAction("mine", "123456")).ok).toBe(false);
    expect(state.calls).toEqual([]);
    expect(await finishTwoStepAction("new", "123 456")).toEqual({ ok: true });
    expect(state.calls).toEqual([["verify", { factorId: "new", code: "123456" }]]);
  });
});

describe("entering a code", () => {
  it("checks it against the finished app", async () => {
    state.factors = [factor("new", "unverified"), factor("mine", "verified")];
    expect(await (await actions()).enterCodeAction("123456")).toEqual({ ok: true });
    expect(state.calls).toEqual([["verify", { factorId: "mine", code: "123456" }]]);
  });

  it("says what to do when the code is wrong or tried too often", async () => {
    state.factors = [factor("mine", "verified")];
    const { enterCodeAction } = await actions();
    state.verifyError = { code: "mfa_verification_failed", status: 422 };
    expect(await enterCodeAction("123456")).toMatchObject({
      error: expect.stringMatching(/did not match/),
    });
    state.verifyError = { code: "over_request_rate_limit", status: 429 };
    expect(await enterCodeAction("123456")).toMatchObject({
      error: expect.stringMatching(/Too many tries/),
    });
    state.verifyError = { status: 500 };
    expect(await enterCodeAction("123456")).toMatchObject({
      error: expect.stringMatching(/not working right now/),
    });
  });

  it("does not ask Supabase about a code that is not 6 digits, or without an app", async () => {
    const { enterCodeAction } = await actions();
    expect((await enterCodeAction("123456")).ok).toBe(false);
    state.factors = [factor("mine", "verified")];
    expect((await enterCodeAction("12345")).ok).toBe(false);
    expect(state.calls).toEqual([]);
  });
});
