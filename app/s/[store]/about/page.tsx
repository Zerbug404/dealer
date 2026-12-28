import type { Metadata } from "next";
import { Suspense } from "react";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { loadStore } from "@/modules/storefront/queries";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { ContactOnWhatsApp } from "../contact-whatsapp";

export const metadata: Metadata = { title: "About" };

async function StoreAbout({ params }: { params: PageProps<"/s/[store]/about">["params"] }) {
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
    <Card className="max-w-3xl">
      <CardBody className="flex flex-col gap-6">
        <h2 className="text-title-sm font-semibold text-text">About {store.name}</h2>
        {store.description ? (
          <p className="max-w-prose text-body-lg whitespace-pre-line text-text">
            {store.description}
          </p>
        ) : null}
        <dl className="grid gap-4 sm:grid-cols-2">
          {details.map((detail) => (
            <div key={detail.label} className="flex flex-col gap-1">
              <dt className="text-small text-text-secondary">{detail.label}</dt>
              <dd className="text-body-lg whitespace-pre-line text-text">{detail.value}</dd>
            </div>
          ))}
        </dl>
        <ContactOnWhatsApp store={store} className="sm:self-start" />
      </CardBody>
    </Card>
  );
}

export default function StoreAboutPage({ params }: PageProps<"/s/[store]/about">) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
      <StoreAbout params={params} />
    </Suspense>
  );
}
