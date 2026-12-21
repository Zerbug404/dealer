import { lookup } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP } from "node:net";

// Fetches an image from a link a business put in an import file (M1 ticket 8).
// The link is untrusted, so the request may only reach the public internet:
// - https on port 443 only, no credentials, a host name (never an IP literal);
// - the host is resolved once, every address is checked, and the request connects
//   to the checked address, so a second DNS answer cannot swap in a private one;
// - redirects are followed by hand, at most 3, and each hop is checked the same way;
// - 10 seconds in all, and at most 10 MB, counted while the body streams in.
// The caller still decodes the bytes (sharp) before anything is stored.

export const remoteImageMaxBytes = 10 * 1024 * 1024;
const timeoutMs = 10_000;
const maxRedirects = 3;
const maxUrlLength = 2048;

/** Why a link could not be fetched. The message is safe to show to the business. */
export class RemoteImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteImageError";
  }
}

// Everything that is not ordinary public unicast address space.
const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
// IPv6: only global unicast (2000::/3) is allowed, minus ranges inside it that
// carry or translate to other addresses (Teredo, 6to4, documentation, ORCHID).
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** Whether an address is public unicast, so a request to it cannot reach a private network. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) {
    return globalUnicast.check(address, "ipv6") && !blocked.check(address, "ipv6");
  }
  return false;
}

/** Whether a link may be requested: https, default port, a host name, no credentials. */
export function isFetchableUrl(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    !url.username &&
    !url.password &&
    url.hostname.includes(".") &&
    !url.hostname.startsWith("[") &&
    isIP(url.hostname) === 0 &&
    url.href.length <= maxUrlLength
  );
}

export type ResolvedAddress = { address: string; family: 4 | 6 };

export type RemoteImageDeps = {
  /** Every address the host name resolves to. */
  resolve: (hostname: string) => Promise<ResolvedAddress[]>;
  /** Whether a resolved address may be contacted. */
  allowAddress: (address: string) => boolean;
  port: number;
  /** Extra trusted certificates (tests only). */
  ca?: string;
  timeoutMs: number;
};

const defaults: RemoteImageDeps = {
  resolve: async (hostname) =>
    (await lookup(hostname, { all: true, verbatim: true })).map((entry) => ({
      address: entry.address,
      family: entry.family === 6 ? 6 : 4,
    })),
  allowAddress: isPublicAddress,
  port: 443,
  timeoutMs,
};

type Hop = { kind: "redirect"; location: string } | { kind: "image"; bytes: Buffer };

async function checkedAddress(url: URL, deps: RemoteImageDeps): Promise<ResolvedAddress> {
  if (!isFetchableUrl(url)) throw new RemoteImageError("Only https:// links can be used.");
  let addresses: ResolvedAddress[];
  try {
    addresses = await deps.resolve(url.hostname);
  } catch {
    throw new RemoteImageError("This web address could not be found.");
  }
  // Every answer must be public: one private address is enough to refuse.
  if (addresses.length === 0 || !addresses.every((entry) => deps.allowAddress(entry.address))) {
    throw new RemoteImageError("This link points to a private address.");
  }
  return addresses[0]!;
}

function requestOnce(
  url: URL,
  target: ResolvedAddress,
  deps: RemoteImageDeps,
  signal: AbortSignal,
): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const fail = (message: string) => reject(new RemoteImageError(message));
    const request = https.request(
      {
        // Connect to the checked address; the certificate is still verified
        // against the host name through SNI (servername).
        host: target.address,
        family: target.family,
        servername: url.hostname,
        port: deps.port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          host: url.hostname,
          accept: "image/png,image/jpeg,image/webp,image/gif;q=0.9",
          "accept-encoding": "identity",
          "user-agent": "DEALER image import",
        },
        agent: false,
        ca: deps.ca,
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          response.resume();
          const location = response.headers.location;
          if (!location) return fail("The link redirected without an address.");
          return resolve({ kind: "redirect", location });
        }
        if (status !== 200) {
          response.resume();
          return fail(`The link answered with status ${status}.`);
        }
        const encoding = response.headers["content-encoding"];
        if (encoding && encoding !== "identity") {
          response.destroy();
          return fail("The image was sent compressed in a way that is not supported.");
        }
        const declared = Number(response.headers["content-length"]);
        if (Number.isFinite(declared) && declared > remoteImageMaxBytes) {
          response.destroy();
          return fail("The image is larger than 10 MB.");
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > remoteImageMaxBytes) {
            response.destroy();
            fail("The image is larger than 10 MB.");
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({ kind: "image", bytes: Buffer.concat(chunks) }));
        response.on("error", () => fail("The image download stopped. Try again."));
      },
    );
    request.on("error", (error) => {
      if (signal.aborted) return fail("The link took longer than 10 seconds.");
      const code = (error as { code?: string }).code ?? "";
      if (/CERT|SSL|TLS|SELF_SIGNED|ALTNAME/i.test(code)) {
        return fail("The site's security certificate is not valid.");
      }
      fail("The site could not be reached.");
    });
    request.end();
  });
}

/**
 * Downloads the bytes behind an image link with the guards above. Throws
 * RemoteImageError with a message for the business when anything is refused.
 */
export function createRemoteImageFetcher(deps: RemoteImageDeps = defaults) {
  return async function fetchRemoteImage(link: string): Promise<Buffer> {
    const signal = AbortSignal.timeout(deps.timeoutMs);
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      throw new RemoteImageError("Only https:// links can be used.");
    }
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const target = await checkedAddress(url, deps);
      if (signal.aborted) throw new RemoteImageError("The link took longer than 10 seconds.");
      const result = await requestOnce(url, target, deps, signal);
      if (result.kind === "image") return result.bytes;
      try {
        url = new URL(result.location, url);
      } catch {
        throw new RemoteImageError("The link redirected to an address that cannot be used.");
      }
    }
    throw new RemoteImageError("The link redirected too many times.");
  };
}

export const fetchRemoteImage = createRemoteImageFetcher();
