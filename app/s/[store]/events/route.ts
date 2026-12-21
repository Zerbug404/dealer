import { type NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { isStoreSlug } from "@/lib/tenancy";
import { recordStorePage } from "@/modules/storefront/events";
import {
  isBotUserAgent,
  parseStoreBeacon,
  readStoreSession,
  storeSessionCookie,
  storeSessionSeconds,
} from "@/modules/storefront/rules";

// POST /s/{slug}/events, sent with navigator.sendBeacon after a store page shows.
// Always answers 204 so it reveals nothing; bots, prefetches, other sites and the
// store's own members are not counted. Stores no IP address or user agent.
// The session cookie only groups page views into one visit for counting. It is
// never an identity: nothing may read it to decide who someone is or what they see.
// Limited per store and session (decision 0010); a new visit has no session yet,
// and a bot that drops cookies is already left out by the bot filter.

const maxBodyBytes = 512;

const done = () => new NextResponse(null, { status: 204 });

export async function POST(request: NextRequest, context: RouteContext<"/s/[store]/events">) {
  const { store } = await context.params;
  const slug = store.toLowerCase();
  if (!isStoreSlug(slug)) return done();
  if (request.headers.get("sec-fetch-site") !== "same-origin") return done();
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return done();
  }
  const length = request.headers.get("content-length") ?? "";
  if (!/^\d{1,4}$/.test(length) || Number(length) > maxBodyBytes) return done();
  const purpose = `${request.headers.get("sec-purpose") ?? ""} ${request.headers.get("purpose") ?? ""}`;
  if (/prefetch|prerender/i.test(purpose)) return done();
  if (isBotUserAgent(request.headers.get("user-agent"))) return done();

  const text = await request.text().catch(() => "");
  if (text.length > maxBodyBytes) return done();
  let body: unknown;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    return done();
  }
  const beacon = parseStoreBeacon(body);
  if (!beacon) return done();

  const user = await getCurrentUser().catch(() => null);
  try {
    const session = readStoreSession(request.cookies.get(storeSessionCookie)?.value);
    if (
      session &&
      !(await hitRateLimit(
        rateLimitKey("store-event", "store", slug, "session", session),
        rateLimits.storeEvent,
      ))
    ) {
      return done();
    }
    const sessionId = await recordStorePage({
      slug,
      sessionId: session,
      productId: beacon.productId,
      userId: user?.id ?? null,
    });
    const response = done();
    if (sessionId) {
      // Sliding: every counted page keeps the visit open for another 30 minutes.
      response.cookies.set(storeSessionCookie, sessionId, {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
        path: `/s/${slug}`,
        maxAge: storeSessionSeconds,
      });
    }
    return response;
  } catch (error) {
    console.error("store event failed", { name: error instanceof Error ? error.name : "unknown" });
    return done();
  }
}
