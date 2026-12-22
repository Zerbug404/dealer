import { NextResponse, type NextRequest } from "next/server";
import { storeRoute } from "@/lib/store-path";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const store = storeRoute(request.nextUrl.pathname);
  if (!store) return updateSession(request);
  const target = request.nextUrl.clone();
  target.pathname = store.pathname;
  if (store.kind === "rewrite") return updateSession(request, target);
  // Only page views move. A page opened before the address changed still posts its
  // actions and visits to the old address, which keeps answering.
  if (request.method === "GET" || request.method === "HEAD") {
    return NextResponse.redirect(target, 308);
  }
  return updateSession(request);
}

export const config = {
  // Skip static files and images; run on pages, actions and route handlers.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
