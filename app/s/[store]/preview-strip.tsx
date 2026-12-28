import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import type { StoreSummary } from "@/modules/storefront/queries";

/** Above a store that is not open yet, for the few who may see it (decision 0032). */
export async function PreviewStrip({ store }: { store: StoreSummary }) {
  const user = await getCurrentUser();
  const member =
    user !== null && (await listMyBusinesses(user.id)).some((item) => item.id === store.id);
  return (
    <div className="border-b border-border bg-warning-bg">
      <div className="mx-auto flex w-full max-w-content flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-body text-text lg:px-6">
        <p>
          {member
            ? "Only your team can see this. Your store is not open yet."
            : "This store waits for DEALER. Buyers cannot see it yet."}
        </p>
        <Link
          href={member ? `/w/${store.slug}` : `/admin/businesses/${store.id}`}
          className="inline-flex min-h-touch items-center font-medium underline underline-offset-4"
        >
          {member ? "Go to workspace" : "Review store"}
        </Link>
      </div>
    </div>
  );
}

/** In place of checkout and price requests during a preview. */
export function NotInPreview({ children }: { children: string }) {
  return (
    <p className="max-w-2xl rounded-lg border border-border bg-surface p-5 text-body-lg text-text sm:p-6">
      {children}
    </p>
  );
}
