import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../workspace";
import { StorefrontForm } from "./storefront-form";

export const metadata: Metadata = { title: "Storefront · DEALER" };

async function Storefront({ params }: { params: PageProps<"/w/[business]/storefront">["params"] }) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Storefront settings are owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const { settings } = await getStorefrontSettings(business.id, user.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-3xl flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Storefront</h1>
          <p className="text-body text-text-secondary">
            How your store looks to buyers. The store description is in{" "}
            <Link
              href={`/w/${business.slug}/settings`}
              className="font-medium text-brand-600 hover:underline"
            >
              Settings
            </Link>
            .
          </p>
        </div>
        <a
          href={storePath(business.slug)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses({ variant: "secondary" })}
        >
          <ExternalLink aria-hidden strokeWidth={1.5} />
          Preview store
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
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
