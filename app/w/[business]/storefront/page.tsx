import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../workspace";
import { StorefrontForm } from "./storefront-form";
import { StorefrontHeader } from "./storefront-header";

export const metadata: Metadata = { title: "Storefront · DEALER" };

async function Storefront({ params }: { params: PageProps<"/w/[business]/storefront">["params"] }) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Storefront settings are owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const { settings } = await getStorefrontSettings(business.id, user.id);

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader slug={business.slug} tab="design">
        How your store looks to buyers. The store description is in{" "}
        <Link
          href={`/w/${business.slug}/settings`}
          className="font-medium text-brand-600 hover:underline"
        >
          Settings
        </Link>
        .
      </StorefrontHeader>
      <StorefrontForm slug={business.slug} initial={settings} />
    </div>
  );
}

function StorefrontSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading storefront"
    >
      <div className="flex max-w-3xl flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-36 rounded-md" />
      </div>
      <Skeleton className="h-touch w-52 rounded-md" />
      <Skeleton className="h-56 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-40 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-64 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function StorefrontPage(props: PageProps<"/w/[business]/storefront">) {
  return (
    <Suspense fallback={<StorefrontSkeleton />}>
      <Storefront params={props.params} />
    </Suspense>
  );
}
