import { Suspense } from "react";
import { contactEmail } from "@/lib/site";
import { logoUrl } from "@/lib/storage";
import { typeAndCity } from "@/modules/accounts/business-types";
import { Skeleton } from "@/ui/skeleton";
import { SuspendedNotice } from "./suspended-notice";
import { loadSuspension, loadWaiting, loadWorkspace } from "./workspace";
import { OwnPhotos } from "@/ui/product-photo";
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
  const waiting = await loadWaiting(slug);
  return (
    <WorkspaceShell
      user={user}
      role={role}
      business={{
        slug: business.slug,
        name: business.name,
        subtitle: typeAndCity(business.businessType, business.city),
        sells: business.storeState !== "none",
        storeOpen: business.storeState === "open",
        logoUrl: logoUrl(business.logoPath),
        demo: business.demo,
      }}
      businesses={businesses}
      openTradeRequests={waiting.tradeRequests}
      pendingOrders={waiting.pendingOrders}
      waiting={waiting.items}
      helpEmail={contactEmail()}
    >
      <OwnPhotos>{children}</OwnPhotos>
    </WorkspaceShell>
  );
}

function FrameSkeleton() {
  return (
    <div className="flex flex-1" role="status" aria-busy="true" aria-label="Loading workspace">
      <div className="hidden w-sidebar shrink-0 bg-brand-900 lg:block" />
      <div className="flex flex-1 flex-col">
        <div className="flex h-16 items-center gap-2 border-b border-border bg-surface px-4 lg:px-6">
          <Skeleton className="h-5 flex-1 lg:hidden" />
          <Skeleton className="ml-auto h-8 w-40 max-lg:w-16" />
        </div>
        <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 py-6 lg:px-6 lg:py-8">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-5 w-56" />
        </div>
        <div className="sticky bottom-0 mt-auto border-t border-border bg-surface pb-safe-bottom lg:hidden">
          <div className="h-bottom-bar" />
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
