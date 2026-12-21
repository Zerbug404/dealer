import { Suspense } from "react";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { loadStore } from "@/modules/storefront/queries";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";

// Until the home sections arrive (M2 ticket 5), the store home shows what the
// business has told buyers about itself.
async function StoreHome({ params }: { params: PageProps<"/s/[store]">["params"] }) {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  if (!store) return null;
  const details: { label: string; value: string }[] = [
    { label: "Business type", value: businessTypeLabels[store.businessType] },
    { label: "City", value: store.city },
    ...(store.address ? [{ label: "Address", value: store.address }] : []),
    ...(store.whatsapp ? [{ label: "WhatsApp", value: formatWhatsapp(store.whatsapp) }] : []),
  ];
  return (
    <Card>
      <CardBody className="flex flex-col gap-5">
        <h2 className="text-title-sm font-semibold text-text">About {store.name}</h2>
        {store.description ? (
          <p className="max-w-prose text-body-lg whitespace-pre-line text-text">
            {store.description}
          </p>
        ) : null}
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {details.map((detail) => (
            <div key={detail.label} className="flex flex-col gap-1">
              <dt className="text-small text-text-secondary">{detail.label}</dt>
              <dd className="text-body-lg text-text">{detail.value}</dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  );
}

export default function StorePage({ params }: PageProps<"/s/[store]">) {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
      <StoreHome params={params} />
    </Suspense>
  );
}
