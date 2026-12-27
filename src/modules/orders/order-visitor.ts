// Who is opening an order link (decision 0030): the signed-in person, and the secret this
// browser holds for the order. The database keeps only the secret's hash and decides what the
// visitor sees; nothing here grants anything.
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { siteOrigin } from "@/lib/site-origin";

const orderBrowserCookie = "dealer_order";
/** As long as the database lets the browser in (migration 0029). */
export const orderBrowserDays = { ordered: 90, numberChecked: 7 } as const;

export type OrderVisitor = { userId: string | null; browserHash: string | null };

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export function newBrowserSecret(): { secret: string; hash: string } {
  const secret = randomBytes(32).toString("base64url");
  return { secret, hash: hash(secret) };
}

/** The visitor of the current request, with the email of the account in use. */
export async function currentOrderVisitor(): Promise<OrderVisitor & { email: string | null }> {
  const [user, jar] = await Promise.all([getCurrentUser(), cookies()]);
  const secret = jar.get(orderBrowserCookie)?.value;
  return {
    userId: user?.id ?? null,
    email: user?.email || null,
    browserHash: secret ? hash(secret) : null,
  };
}

/** Keeps the secret in this browser. It is sent back only to this order's own address. */
export async function rememberOrderBrowser(token: string, secret: string, days: number) {
  const [jar, origin] = await Promise.all([cookies(), siteOrigin()]);
  jar.set(orderBrowserCookie, secret, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: `/o/${token}`,
    maxAge: days * 86_400,
  });
}
