import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { Page, PageColumn, PageSkeleton } from "@/ui/page";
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
  const { settings, saved } = await getStorefrontSettings(business.id, user.id);

  return (
    <Page>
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
      <StorefrontForm slug={business.slug} initial={settings} everSaved={saved} />
    </Page>
  );
}

function StorefrontSkeleton() {
  return (
    <PageSkeleton label="Loading storefront" action tabs>
      <PageColumn>
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </PageColumn>
    </PageSkeleton>
  );
}

export default function StorefrontPage(props: PageProps<"/w/[business]/storefront">) {
  return (
    <Suspense fallback={<StorefrontSkeleton />}>
      <Storefront params={props.params} />
    </Suspense>
  );
}
