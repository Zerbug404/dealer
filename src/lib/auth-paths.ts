import { storeRoute } from "./store-path";

/** Where to go after signing in. Only same-site paths are allowed, so `next` cannot redirect elsewhere. */
export function safeNextPath(next: string | null | undefined, fallback = "/w"): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  try {
    const parsed = new URL(next, "https://dealer.invalid");
    if (parsed.origin !== "https://dealer.invalid") return fallback;
    const path = parsed.pathname + parsed.search + parsed.hash;
    // Normalising can turn "/.//host" into "//host", which browsers treat as another site.
    if (path.startsWith("//") || path.startsWith("/\\")) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

export function signInPath(next?: string): string {
  return next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in";
}

/** True for the signed-in workspace (`/w` and everything under `/w/`), not for paths like `/wholesale`. */
export function isWorkspacePath(pathname: string): boolean {
  return pathname === "/w" || pathname.startsWith("/w/");
}

/**
 * A store page to return to after creating a business (for example a store's
 * trade prices page), or null. Only paths of a store on this site are kept.
 */
export function storeReturnPath(next: string | null | undefined): string | null {
  const path = safeNextPath(next, "");
  return storeRoute(path.split(/[?#]/)[0]!) ? path : null;
}
