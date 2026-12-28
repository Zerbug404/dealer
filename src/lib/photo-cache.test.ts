import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearResizedCopies, closePhotosLater } from "./photo-cache";

const vercel = vi.hoisted(() => ({ calls: [] as string[][], failures: 0 }));
const alerts = vi.hoisted(() => ({ where: [] as string[] }));

vi.mock("@vercel/functions", () => ({
  dangerouslyDeleteBySrcImage: async (urls: string[]) => {
    vercel.calls.push(urls);
    if (vercel.failures > 0) {
      vercel.failures -= 1;
      throw new Error("429");
    }
  },
}));
const later = vi.hoisted(() => ({ jobs: [] as (() => Promise<void>)[] }));
vi.mock("next/server", () => ({
  after: (job: () => Promise<void>) => void later.jobs.push(job),
}));
vi.mock("./log-failure", () => ({ logFailure: (where: string) => alerts.where.push(where) }));

beforeEach(() => {
  vercel.calls = [];
  vercel.failures = 0;
  alerts.where = [];
});

afterEach(() => vi.unstubAllEnvs());

describe("clearResizedCopies", () => {
  it("clears photos 16 at a time and leaves out missing ones", async () => {
    const urls = Array.from({ length: 20 }, (_, index) => `https://photos.test/${index}.webp`);
    await clearResizedCopies([null, ...urls]);
    expect(vercel.calls).toEqual([urls.slice(0, 16), urls.slice(16)]);
  });

  it("makes no call when there is nothing to clear", async () => {
    await clearResizedCopies([null]);
    expect(vercel.calls).toEqual([]);
  });

  it("raises an alert on Vercel when the request cannot clear anything", async () => {
    vi.stubEnv("VERCEL", "1");
    await clearResizedCopies([null]);
    expect(alerts.where).toEqual([]);
    await clearResizedCopies(["https://photos.test/a.webp"]);
    expect(alerts.where).toEqual(["clearing resized photos is unavailable"]);
    expect(vercel.calls).toEqual([]);

    const key = Symbol.for("@vercel/request-context");
    vi.stubGlobal(key as unknown as string, { get: () => ({ purge: {} }) });
    await clearResizedCopies(["https://photos.test/a.webp"]);
    vi.unstubAllGlobals();
    expect(vercel.calls).toHaveLength(1);
  });

  it("tries again after a refusal, without an alert", async () => {
    vercel.failures = 2;
    await clearResizedCopies(["https://photos.test/a.webp"]);
    expect(vercel.calls).toHaveLength(3);
    expect(alerts.where).toEqual([]);
  });

  it("raises an alert after three refusals, never an error, and goes on", async () => {
    vercel.failures = 3;
    await clearResizedCopies(Array.from({ length: 17 }, (_, index) => `${index}`));
    expect(vercel.calls).toHaveLength(4);
    expect(alerts.where).toEqual(["clearing resized photos failed"]);
  });
});

describe("closePhotosLater", () => {
  it("clears the buyers' addresses after the answer, and alerts when it can't find them", async () => {
    closePhotosLater(() => ["a/b/c.webp"]);
    closePhotosLater(async () => {
      throw new Error("gone");
    });
    expect(vercel.calls).toEqual([]);
    for (const job of later.jobs) await job();
    expect(vercel.calls).toEqual([["/images/a/b/c.webp"]]);
    expect(alerts.where).toEqual(["finding photos to clear failed"]);
  });
});
