import type { Metadata } from "next";
import { Suspense } from "react";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { Page, PageHeader, PageSkeleton } from "@/ui/page";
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
    <Page>
      <PageHeader
        back={{ href: `/w/${business.slug}/products`, label: "Products" }}
        title="Import products"
        description="Bring in your catalogue from Excel or CSV. Rows with a SKU you already have update that product."
      />
      <ImportWizard slug={business.slug} listNames={lists.map((list) => list.name)} />
    </Page>
  );
}

function ImportSkeleton() {
  return (
    <PageSkeleton label="Loading import">
      <Skeleton className="h-72 w-full rounded-lg" />
    </PageSkeleton>
  );
}

export default function ImportProductsPage(props: PageProps<"/w/[business]/products/import">) {
  return (
    <Suspense fallback={<ImportSkeleton />}>
      <ImportPage params={props.params} />
    </Suspense>
  );
}
