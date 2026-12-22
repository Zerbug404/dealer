import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { signOut } from "@/modules/accounts/auth-actions";
import { Badge } from "@/ui/badge";
import { Skeleton } from "@/ui/skeleton";
import { ToastProvider } from "@/ui/toast";
import { loadAdminLevel } from "./admin";
import { AdminNav } from "./admin-nav";

// Platform admin (docs/specs/M6-launch.md, ticket 4; decision 0013).

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Tighter than a button, so both fit beside the name at 360 px.
const headerAction =
  "inline-flex h-touch items-center rounded-md px-2 text-body font-medium text-text transition-colors hover:bg-muted";

async function Frame({ children }: { children: React.ReactNode }) {
  const level = await loadAdminLevel();
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto w-full max-w-content px-4 lg:px-6">
          <div className="flex h-16 items-center gap-2">
            <span className="text-title-sm font-semibold tracking-tight text-brand-900">
              DEALER
            </span>
            <Badge>Admin</Badge>
            <div className="-mr-2 ml-auto flex items-center">
              <Link href="/w" className={headerAction}>
                Workspace
              </Link>
              <form action={signOut}>
                <button type="submit" className={headerAction}>
                  Sign out
                </button>
              </form>
            </div>
          </div>
          <AdminNav showAccess={level === "super"} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-content flex-1 px-4 py-6 lg:px-6 lg:py-8">
        <ToastProvider>{children}</ToastProvider>
      </main>
    </div>
  );
}

/** Says nothing about the page until the person is known to be an admin. */
function FrameSkeleton() {
  return (
    <div className="flex flex-1 flex-col" role="status" aria-busy="true" aria-label="Loading">
      <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 py-6 lg:px-6 lg:py-8">
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-5 w-56" />
      </div>
    </div>
  );
}

/** Lets page titles wait for the admin check (see adminTitle). */
async function PerRequest() {
  await connection();
  return null;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <Suspense fallback={null}>
        <PerRequest />
      </Suspense>
      <Suspense fallback={<FrameSkeleton />}>
        <Frame>{children}</Frame>
      </Suspense>
    </>
  );
}
