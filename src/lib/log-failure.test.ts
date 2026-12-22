import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { logFailure } from "./log-failure";

const sentry = vi.hoisted(() => ({ captureException: vi.fn(), flush: vi.fn(async () => true) }));
vi.mock("@sentry/nextjs", () => sentry);
const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

const cause = Object.assign(new Error("Key (name)=(Nimal)"), {
  code: "23505",
  constraint_name: "products_sku_key",
});
const error = new Error("Failed query\nparams: Nimal", { cause });

it("logs the name and codes only", () => {
  logFailure("saveProductAction failed", error);
  expect(log).toHaveBeenCalledWith("saveProductAction failed", {
    name: "Error",
    code: "23505",
    constraint: "products_sku_key",
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain("Nimal");
  expect(sentry.captureException).not.toHaveBeenCalled();
});

it("also sends an alert once Sentry is set up", async () => {
  vi.stubEnv("SENTRY_DSN", "https://key@example.test/1");
  logFailure("saveProductAction failed", error);
  await vi.waitFor(() => expect(sentry.flush).toHaveBeenCalled());
  expect(sentry.captureException).toHaveBeenCalledWith(error, {
    tags: { where: "saveProductAction failed" },
  });
});

it("never throws when the alert cannot be sent", async () => {
  vi.stubEnv("SENTRY_DSN", "https://key@example.test/1");
  sentry.flush.mockRejectedValueOnce(new Error("no answer"));
  logFailure("saveProductAction failed", "odd");
  await vi.waitFor(() =>
    expect(log).toHaveBeenLastCalledWith("Error alerts failed", { name: "Error" }),
  );
});
