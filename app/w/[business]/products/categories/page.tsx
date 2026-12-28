import type { Metadata } from "next";
import { Suspense } from "react";
import { listCategories } from "@/modules/catalog/categories";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn, PageHeader, PageSkeleton } from "@/ui/page";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../../workspace";
import { AddCategoryForm, CategoryList } from "./category-list";

export const metadata: Metadata = { title: "Categories · DEALER" };

const count = new Intl.NumberFormat("en-US");

async function Categories({
  params,
}: {
  params: PageProps<"/w/[business]/products/categories">["params"];
}) {
  const { business: slug } = await params;
  const { user, business } = await loadSellerWorkspace(slug);
  const rows = await listCategories(business.id, user.id);

  return (
    <Page>
      <PageHeader
        back={{ href: `/w/${business.slug}/products`, label: "Products" }}
        title="Categories"
        description="Group products for your store. Deleting a category keeps its products."
      />
      <PageColumn>
        <Card>
          <CardHeader
            title="Add a category"
            description="It goes to the end of the list. Move it with the arrows."
          />
          <CardBody>
            <AddCategoryForm slug={business.slug} />
          </CardBody>
        </Card>
        <Card>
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
      </PageColumn>
    </Page>
  );
}

function CategoriesSkeleton() {
  return (
    <PageSkeleton label="Loading categories">
      <PageColumn>
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </PageColumn>
    </PageSkeleton>
  );
}

export default function CategoriesPage(props: PageProps<"/w/[business]/products/categories">) {
  return (
    <Suspense fallback={<CategoriesSkeleton />}>
      <Categories params={props.params} />
    </Suspense>
  );
}
