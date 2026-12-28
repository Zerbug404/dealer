import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPublic } from "./[...path]/route";
import { GET as getOwn } from "./own/[...path]/route";

const id = "0b8f6f0e-6f3c-4a55-9f0e-0d5e3c1f7a11";
const path = `${id}/${id}/${id}.webp`;
const photo = await sharp({
  create: { width: 400, height: 300, channels: 3, background: { r: 8, g: 127, b: 79 } },
})
  .webp()
  .toBuffer();

// What Storage answers to everyone, and to the person's own session.
const storage = vi.hoisted(() => ({
  everyone: 400,
  own: 400,
  signedIn: true,
  asked: [] as string[],
}));
const client = (who: "everyone" | "own") => ({
  storage: {
    from: () => ({
      download: async (name: string) => {
        storage.asked.push(name);
        return storage[who] === 200
          ? { data: new Blob([new Uint8Array(photo)]), error: null }
          : { data: null, error: { status: storage[who] } };
      },
    }),
  },
});
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client("everyone") }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    ...client("own"),
    auth: { getSession: async () => ({ data: { session: storage.signedIn ? {} : null } }) },
  }),
}));
vi.mock("@/lib/supabase/env", () => ({
  supabaseEnv: () => ({ url: "http://127.0.0.1:54321", key: "test" }),
}));
vi.mock("@/lib/log-failure", () => ({ logFailure: () => {} }));

const context = (name: string) => ({ params: Promise.resolve({ path: name.split("/") }) });
const everyone = (name = path) =>
  getPublic(new Request("https://dealer.test/images/x"), context(name));
const own = (width: string, name = path) =>
  getOwn(new Request(`https://dealer.test/images/own/x?w=${width}`), context(name));

beforeEach(() => {
  storage.everyone = 400;
  storage.own = 400;
  storage.signedIn = true;
  storage.asked = [];
  // The old public address, which the migration closes.
  vi.stubGlobal("fetch", async () => new Response(null, { status: 400 }));
});

describe("photo addresses", () => {
  it("give buyers a photo that Storage opens to everyone", async () => {
    storage.everyone = 200;
    const response = await everyone();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("public, max-age=0");
  });

  it("answer not found to buyers when only the seller may see it", async () => {
    storage.own = 200;
    const response = await everyone();
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("give the seller their photo, resized and kept by their browser only", async () => {
    storage.own = 200;
    const response = await own("128");
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.format, meta.width]).toEqual(["webp", 128]);
    storage.own = 400;
    expect((await own("128")).status).toBe(404);
  });

  it("resize nothing for someone signed out", async () => {
    storage.own = 200;
    storage.signedIn = false;
    expect((await own("128")).status).toBe(404);
    expect(storage.asked).toEqual([]);
  });

  it("refuse other widths and names without asking Storage", async () => {
    for (const width of ["", "129", "99999", "abc"]) expect((await own(width)).status).toBe(400);
    expect((await everyone("a/b.webp")).status).toBe(404);
    expect((await own("128", "../logos/x.png")).status).toBe(404);
    expect(storage.asked).toEqual([]);
  });

  it("say so, uncached, when Storage does not answer", async () => {
    storage.everyone = 500;
    const response = await everyone();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
