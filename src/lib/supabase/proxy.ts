import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "./env";
import { isWorkspacePath } from "@/lib/auth-paths";

/**
 * Refreshes the Supabase session cookie on every request and sends signed-out
 * visitors of the workspace to sign in. This is the optimistic check; pages
 * check the user again on the server before reading any data. With `rewriteTo`, the
 * page at that address answers while the browser keeps the one it asked for.
 */
export async function updateSession(request: NextRequest, rewriteTo?: URL) {
  const next = () =>
    rewriteTo ? NextResponse.rewrite(rewriteTo, { request }) : NextResponse.next({ request });
  let response = next();
  let cacheHeaders: Record<string, string> = {};
  const { url, key } = supabaseEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = next();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        cacheHeaders = headers ?? {};
        for (const [header, value] of Object.entries(cacheHeaders)) {
          response.headers.set(header, value);
        }
      },
    },
  });

  // Do not run code between creating the client and this call (Supabase guidance).
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && isWorkspacePath(request.nextUrl.pathname)) {
    const target = request.nextUrl.clone();
    target.pathname = "/sign-in";
    target.search = "";
    target.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    const redirect = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    for (const [header, value] of Object.entries(cacheHeaders)) redirect.headers.set(header, value);
    return redirect;
  }
  return response;
}
