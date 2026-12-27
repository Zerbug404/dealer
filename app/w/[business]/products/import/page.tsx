import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../../workspace";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Import products · DEALER" };

async function ImportPage({
  params,
}: {
  params: PageProps<"/w/[business]/products/import">["params"];
}) {
  const { business: slug } = await params;
  const { user, business } = await loadSellerWorkspace(slug);
  const lists = (await listPriceLists(business.id, user.id)).filter((list) => !list.isRetail);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={`/w/${business.slug}/products`}
          className="inline-flex min-h-6 items-center gap-1 self-start rounded-sm text-small font-medium text-text-secondary hover:text-text"
        >
          <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" />
          Products
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Import products</h1>
          <p className="text-body text-text-secondary">
            Bring in your catalogue from Excel or CSV. Rows with a SKU you already have update that
            product.
          </p>
        </div>
      </div>
      <ImportWizard slug={business.slug} listNames={lists.map((list) => list.name)} />
    </div>
  );
}

function ImportSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-72 w-full rounded-lg" />
    </div>
  );
}

export default function Page(props: PageProps<"/w/[business]/products/import">) {
  return (
    <Suspense fallback={<ImportSkeleton />}>
      <ImportPage params={props.params} />
    </Suspense>
  );
}
