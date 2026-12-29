import { getAdminSession } from "@/lib/auth";
import { demoKind } from "@/lib/demo";
import { NotFoundError, withStore, type StoreContext } from "@/lib/tenancy";

/**
 * Reads an open store as a guest would, or a store that is not open for someone who may
 * preview it (decision 0032). Only for showing pages: orders, price requests and visits use
 * `withStore` and `storeIsOpen`, which know open stores only. A person's own demo store opens
 * for them alone and is no preview: they order in it (decision 0045).
 */
export async function viewStore<T>(
  slug: string,
  fn: (context: StoreContext, preview: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await withStore(slug, (context) => fn(context, false));
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }
  const session = await getAdminSession();
  if (!session) throw new NotFoundError();
  return withStore(slug, (context) => fn(context, demoKind(slug) === null), {
    userId: session.id,
    sessionId: session.twoStep ? session.sessionId : null,
  });
}
