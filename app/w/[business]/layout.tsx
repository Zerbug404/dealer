import { Suspense } from "react";
import { logoUrl } from "@/lib/storage";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { countPendingOrders } from "@/modules/orders/orders-list";
import { countOpenTradeRequests } from "@/modules/pricing/trade-requests";
import { Skeleton } from "@/ui/skeleton";
import { SuspendedNotice } from "./suspended-notice";
import { loadSuspension, loadWorkspace } from "./workspace";
import { WorkspaceShell } from "./workspace-shell";

async function Frame({
  params,
  children,
}: {
  params: LayoutProps<"/w/[business]">["params"];
  children: React.ReactNode;
}) {
  const { business: slug } = await params;
  const suspension = await loadSuspension(slug);
  if (suspension) return <SuspendedNotice {...suspension} />;
  const { user, role, business, businesses } = await loadWorkspace(slug);
  const [openTradeRequests, pendingOrders] = await Promise.all([
    role === "owner" ? countOpenTradeRequests(business.id, user.id) : 0,
    countPendingOrders(business.id, user.id),
  ]);
  const subtitle = [businessTypeLabels[business.businessType], business.city]
    .filter(Boolean)
    .join(" · ");
  return (
    <WorkspaceShell
      user={user}
      role={role}
      business={{
        slug: business.slug,
        name: business.name,
        subtitle,
        logoUrl: logoUrl(business.logoPath),
      }}
      businesses={businesses}
      openTradeRequests={openTradeRequests}
      pendingOrders={pendingOrders}
    >
      {children}
    </WorkspaceShell>
  );
}

function FrameSkeleton() {
  return (
    <div className="flex flex-1" role="status" aria-busy="true" aria-label="Loading workspace">
      <div className="hidden w-sidebar shrink-0 bg-brand-900 lg:block" />
      <div className="flex flex-1 flex-col">
        <div className="flex h-16 items-center gap-2 border-b border-border bg-surface px-4 lg:px-6">
          <Skeleton className="size-touch lg:hidden" />
          <Skeleton className="h-5 flex-1 lg:hidden" />
          <Skeleton className="ml-auto h-8 w-40 max-lg:w-16" />
        </div>
        <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 py-6 lg:px-6 lg:py-8">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-5 w-56" />
        </div>
      </div>
    </div>
  );
}

export default function WorkspaceLayout({ params, children }: LayoutProps<"/w/[business]">) {
  return (
    <Suspense fallback={<FrameSkeleton />}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}
