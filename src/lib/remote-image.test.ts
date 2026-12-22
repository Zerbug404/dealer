import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRemoteImageFetcher,
  isFetchableUrl,
  isPublicAddress,
  remoteImageMaxBytes,
  RemoteImageError,
  type RemoteImageDeps,
} from "./remote-image";

describe("isPublicAddress", () => {
  it("allows public unicast addresses", () => {
    for (const address of [
      "1.1.1.1",
      "8.8.8.8",
      "142.250.4.100",
      "2606:4700::1111",
      "2a00:1450::1",
    ]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
  });

  it("refuses private, loopback, link-local, shared, reserved and mapped addresses", () => {
    for (const address of [
      "0.0.0.0",
      "10.1.2.3",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.8",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "64:ff9b::a9fe:a9fe",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "2001::1",
      "2001:db8::1",
      "2002:7f00:1::1",
      "not an address",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });
});

describe("isFetchableUrl", () => {
  it("accepts https links to host names on the default port", () => {
    expect(isFetchableUrl(new URL("https://cdn.example.com/a/b.jpg?x=1"))).toBe(true);
  });

  it("refuses other schemes, ports, credentials and IP literals", () => {
    for (const link of [
      "http://cdn.example.com/a.jpg",
      "https://cdn.example.com:8443/a.jpg",
      "https://user:pass@cdn.example.com/a.jpg",
      "https://127.0.0.1/a.jpg",
      "https://[::1]/a.jpg",
      "https://localhost/a.jpg",
      `https://cdn.example.com/${"a".repeat(2100)}`,
    ]) {
      expect(isFetchableUrl(new URL(link)), link).toBe(false);
    }
  });
});

// A local https server stands in for the internet. Its certificate names
// images.test and other.test; the resolver maps those names to 127.0.0.1.
const png = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360f8ffff3f0005fe02fea7d6a4" +
    "3a0000000049454e44ae426082",
  "hex",
);

let dir: string;
let server: https.Server;
let cert: string;
let videoSent = 0;
let port: number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "remote-image-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-nodes",
      "-keyout",
      join(dir, "key.pem"),
      "-out",
      join(dir, "cert.pem"),
      "-days",
      "1",
      "-subj",
      "/CN=images.test",
      "-addext",
      "subjectAltName=DNS:images.test,DNS:other.test,DNS:private.test",
    ],
    { stdio: "ignore" },
  );
  cert = readFileSync(join(dir, "cert.pem"), "utf8");
  server = https.createServer(
    { key: readFileSync(join(dir, "key.pem")), cert },
    (request, response) => {
      const path = request.url ?? "/";
      if (path === "/photo.png") {
        response.writeHead(200, { "content-type": "image/png" });
        return response.end(png);
      }
      if (path.startsWith("/redirect/")) {
        const count = Number(path.split("/")[2]);
        response.writeHead(302, {
          location: count > 1 ? `/redirect/${count - 1}` : "/photo.png",
        });
        return response.end();
      }
      if (path === "/to-private") {
        response.writeHead(302, { location: "https://private.test/photo.png" });
        return response.end();
      }
      if (path === "/to-http") {
        response.writeHead(301, { location: "http://images.test/photo.png" });
        return response.end();
      }
      if (path === "/missing") {
        response.writeHead(404);
        return response.end();
      }
      if (path === "/declared-huge") {
        response.writeHead(200, { "content-length": String(remoteImageMaxBytes + 1) });
        return response.end();
      }
      if (path === "/streamed-huge" || path === "/video") {
        // No length header: the limit must hold while reading.
        let sent = 0;
        response.writeHead(200, { "content-type": "image/png" });
        if (path === "/streamed-huge") response.write(png.subarray(0, 12));
        else response.once("close", () => (videoSent = sent));
        const chunk = Buffer.alloc(1024 * 1024);
        const write = () => {
          while (sent <= remoteImageMaxBytes) {
            sent += chunk.length;
            if (!response.write(chunk)) return void response.once("drain", write);
          }
          response.end();
        };
        return write();
      }
      if (path === "/gzip") {
        response.writeHead(200, { "content-encoding": "gzip" });
        return response.end(png);
      }
      if (path === "/slow") {
        response.writeHead(200);
        response.write(png.subarray(0, 4));
        return; // Never finishes.
      }
      response.writeHead(404);
      response.end();
    },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

function fetcher(overrides: Partial<RemoteImageDeps> = {}) {
  return createRemoteImageFetcher({
    resolve: async (hostname) => {
      if (hostname === "private.test") return [{ address: "127.0.0.2", family: 4 }];
      if (hostname.endsWith(".test")) return [{ address: "127.0.0.1", family: 4 }];
      throw new Error("not found");
    },
    // Stands in for "public": the test server's address only.
    allowAddress: (address) => address === "127.0.0.1",
    port,
    ca: cert,
    timeoutMs: 2_000,
    ...overrides,
  });
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(RemoteImageError);
  return (error as Error).message;
}

describe("fetchRemoteImage", () => {
  it("drops anything that is not an image at its first bytes", async () => {
    expect(await refusal(fetcher()("https://images.test/video"))).toMatch(/not a PNG/);
    await expect.poll(() => videoSent).toBeGreaterThan(0);
    expect(videoSent).toBeLessThan(remoteImageMaxBytes);
  });

  it("downloads an image", async () => {
    expect(await fetcher()("https://images.test/photo.png")).toEqual(png);
  });

  it("follows up to 3 redirects and refuses a fourth", async () => {
    expect(await fetcher()("https://images.test/redirect/3")).toEqual(png);
    expect(await refusal(fetcher()("https://images.test/redirect/4"))).toMatch(/too many/);
  });

  it("checks every redirect hop's address and scheme", async () => {
    expect(await refusal(fetcher()("https://images.test/to-private"))).toMatch(/cannot be used/);
    expect(await refusal(fetcher()("https://images.test/to-http"))).toMatch(/https/);
  });

  it("refuses a host when any of its addresses is private", async () => {
    const mixed = fetcher({
      resolve: async () => [
        { address: "127.0.0.1", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ],
    });
    expect(await refusal(mixed("https://images.test/photo.png"))).toMatch(/cannot be used/);
  });

  it("refuses loopback with the real address check", async () => {
    expect(
      await refusal(fetcher({ allowAddress: isPublicAddress })("https://images.test/photo.png")),
    ).toMatch(/cannot be used/);
  });

  it("refuses unknown hosts, error statuses and links that are not https", async () => {
    expect(await refusal(fetcher()("https://nowhere.example/photo.png"))).toMatch(/cannot be used/);
    expect(await refusal(fetcher()("https://images.test/missing"))).toMatch(/No image/);
    expect(await refusal(fetcher()("ftp://images.test/photo.png"))).toMatch(/https/);
    expect(await refusal(fetcher()("not a link"))).toMatch(/https/);
  });

  it("enforces 10 MB from the header and while streaming", async () => {
    expect(await refusal(fetcher()("https://images.test/declared-huge"))).toMatch(/10 MB/);
    expect(await refusal(fetcher()("https://images.test/streamed-huge"))).toMatch(/10 MB/);
  });

  it("refuses compressed bodies and slow servers", async () => {
    expect(await refusal(fetcher()("https://images.test/gzip"))).toMatch(/compressed/);
    expect(await refusal(fetcher({ timeoutMs: 300 })("https://images.test/slow"))).toMatch(
      /10 seconds|stopped/,
    );
  });

  it("counts DNS inside the time limit", async () => {
    const hanging = fetcher({ timeoutMs: 200, resolve: () => new Promise(() => {}) });
    expect(await refusal(hanging("https://images.test/photo.png"))).toMatch(/10 seconds/);
  });

  it("strips a trailing dot from the host name it sends", async () => {
    expect(await fetcher()("https://images.test./photo.png")).toEqual(png);
  });

  it("verifies the certificate against the host name", async () => {
    expect(await refusal(fetcher({ ca: undefined })("https://images.test/photo.png"))).toMatch(
      /certificate/,
    );
    expect(await refusal(fetcher()("https://wrong-name.test/photo.png"))).toMatch(/certificate/);
  });
});
