import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/modules/accounts/auth-actions";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { listOwnPurchases } from "@/modules/orders/order-link";
import { Logo } from "@/ui/logo";
import { Skeleton } from "@/ui/skeleton";
import { PurchaseList, purchasesPageParam } from "../../purchase-list";

// Your purchases (docs/specs/M4-orders.md): the orders a signed-in person placed for
// themselves. Orders placed for a business are in that business's Purchases.

export const metadata: Metadata = {
  title: "Your purchases · DEALER",
  robots: { index: false, follow: false },
};

const path = "/account/purchases";
// A person has no time zone of their own; this is the default for businesses.
const timeZone = "Asia/Colombo";

const headerAction =
  "inline-flex h-touch items-center rounded-md px-2 text-body font-medium text-text transition-colors hover:bg-muted";

async function HeaderActions() {
  const user = await requireUser(path);
  const mine = await listMyBusinesses(user.id);
  return (
    <div className="-mr-2 ml-auto flex items-center">
      <Link href="/w" className={headerAction}>
        {mine.length > 0 ? "Workspace" : "Create a business"}
      </Link>
      <form action={signOut}>
        <button type="submit" className={headerAction}>
          Sign out
        </button>
      </form>
    </div>
  );
}

async function OwnPurchases({
  searchParams,
}: {
  searchParams: PageProps<"/account/purchases">["searchParams"];
}) {
  const [user, query] = await Promise.all([requireUser(path), searchParams]);
  const page = purchasesPageParam(query.page);
  const { purchases, total } = await listOwnPurchases(user.id, page);
  return (
    <PurchaseList
      purchases={purchases}
      total={total}
      page={page}
      path={path}
      timeZone={timeZone}
      emptyDescription="Orders you place at a store while signed in, but not for a business, appear here."
    />
  );
}

export default function OwnPurchasesPage({ searchParams }: PageProps<"/account/purchases">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center gap-2 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-touch items-center rounded-sm text-brand-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <Logo compact />
          </Link>
          <Suspense fallback={<Skeleton className="ml-auto h-6 w-40" />}>
            <HeaderActions />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
        <div className="flex flex-col gap-2">
          <h1 className="text-title font-semibold text-text">Your purchases</h1>
          <p className="max-w-prose text-body text-text-secondary">
            Orders you placed for yourself. Orders placed for a business are in that business&apos;s
            workspace, under Purchases.
          </p>
        </div>
        <Suspense
          fallback={
            <div role="status" aria-busy="true" aria-label="Loading purchases">
              <Skeleton className="h-72 w-full rounded-lg" />
            </div>
          }
        >
          <OwnPurchases searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
