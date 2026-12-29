// What every change by a super admin shares. Not a "use server" file: nothing here can be
// called from a browser.
import type { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { ForbiddenError, NotFoundError, withAdmin, type AdminContext } from "@/lib/tenancy";

export type AdminRefusal = { ok: false; error: string; needsCode?: true };

export const problem = (error: z.ZodError): AdminRefusal => ({
  ok: false,
  error: error.issues[0]?.message ?? "Check the form.",
});

/**
 * Runs one change for a super admin; the database checks the person again. `missing` is said
 * both when the thing does not exist and when the person is not an admin.
 */
export async function asSuperAdmin<T>(
  words: { missing: string; restricted: string },
  fn: (context: AdminContext) => Promise<T>,
): Promise<{ value: T } | AdminRefusal> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Sign in again to continue." };
  try {
    return await withAdmin(session, async (context) =>
      context.level === "super"
        ? { value: await fn(context) }
        : { ok: false as const, error: words.restricted },
    );
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return {
        ok: false,
        needsCode: true,
        error: "Enter your authenticator code again to continue.",
      };
    }
    if (error instanceof NotFoundError) return { ok: false, error: words.missing };
    throw error;
  }
}
