import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listCategories } from "@/modules/catalog/categories";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../../workspace";
import { AddCategoryForm, CategoryList } from "./category-list";

export const metadata: Metadata = { title: "Categories · DEALER" };

const count = new Intl.NumberFormat("en-US");

function Header({ productsHref }: { productsHref: string }) {
  return (
    <div className="flex flex-col gap-2">
      <Link
        href={productsHref}
        className="inline-flex min-h-6 items-center gap-1 self-start rounded-sm text-small font-medium text-text-secondary hover:text-text"
      >
        <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" />
        Products
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-text">Categories</h1>
        <p className="text-body text-text-secondary">
          Group products for your store. Deleting a category keeps its products.
        </p>
      </div>
    </div>
  );
}

async function Categories({
  params,
}: {
  params: PageProps<"/w/[business]/products/categories">["params"];
}) {
  const { business: slug } = await params;
  const { user, business } = await loadSellerWorkspace(slug);
  const rows = await listCategories(business.id, user.id);

  return (
    <div className="flex flex-col gap-6">
      <Header productsHref={`/w/${business.slug}/products`} />
      <Card className="max-w-3xl">
        <CardHeader
          title="Add a category"
          description="It goes to the end of the list. Move it with the arrows."
        />
        <CardBody>
          <AddCategoryForm slug={business.slug} />
        </CardBody>
      </Card>
      <Card className="max-w-3xl">
        <CardHeader
          title="Your categories"
          description={
            rows.length > 0 ? (
              <span className="tabular-nums">
                {count.format(rows.length)} {rows.length === 1 ? "category" : "categories"}
              </span>
            ) : undefined
          }
        />
        <CardBody>
          <CategoryList
            slug={business.slug}
            categories={rows.map((row) => ({
              ...row,
              productsHref: `/w/${business.slug}/products?category=${row.id}`,
            }))}
          />
        </CardBody>
      </Card>
    </div>
  );
}

function CategoriesSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-40 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-80 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function CategoriesPage(props: PageProps<"/w/[business]/products/categories">) {
  return (
    <Suspense fallback={<CategoriesSkeleton />}>
      <Categories params={props.params} />
    </Suspense>
  );
}
