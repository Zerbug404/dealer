import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { storeDomain } from "@/lib/site";
import { logoUrl } from "@/lib/storage";
import { formatWhatsapp, suggestSlug } from "@/modules/accounts/rules";
import { maySetUpStore } from "@/modules/accounts/businesses";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn, PageHeader } from "@/ui/page";
import { loadWorkspace } from "../workspace";
import { DetailsForm } from "./details-form";
import { LogoForm } from "./logo-form";
import { SettingsHeader } from "./settings-header";
import { SettingsSkeleton } from "./settings-skeleton";
import { StartSellingForm } from "./start-selling-form";

export const metadata: Metadata = { title: "Settings · DEALER" };

async function Settings({ params }: { params: PageProps<"/w/[business]/settings">["params"] }) {
  const { business: slug } = await params;
  const { role, business, user } = await loadWorkspace(slug);
  // Staff cannot change settings (docs/glossary.md), so the page does not exist for them.
  if (role !== "owner") notFound();
  const initial = {
    name: business.name,
    legalName: business.legalName ?? "",
    businessType: business.businessType,
    city: business.city,
    address: business.address ?? "",
    whatsapp: formatWhatsapp(business.whatsapp),
    description: business.description ?? "",
  };
  if (business.storeState === "none") {
    const invited = !business.demo && (await maySetUpStore(user.id));
    return (
      <Page>
        <PageHeader title="Settings" description="Your business details." />
        <PageColumn>
          {invited ? (
            <Card>
              <CardHeader
                title="Add your store"
                description="DEALER invited you to sell. Your purchases and team stay, and your store opens after DEALER checks it."
              />
              <CardBody>
                <StartSellingForm slug={business.slug} suggestion={suggestSlug(business.name)} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader
              title="Business details"
              description="Stores you ask for business pricing see your business name, city and WhatsApp number."
            />
            <CardBody>
              <DetailsForm
                slug={business.slug}
                initial={initial}
                sells={false}
                quiet={invited}
                demo={business.demo}
              />
            </CardBody>
          </Card>
        </PageColumn>
      </Page>
    );
  }
  return (
    <Page>
      <SettingsHeader slug={business.slug} tab="business" />
      <PageColumn>
        <Card>
          <CardHeader title="Logo" description="Shown in your workspace and your store." />
          <CardBody>
            <LogoForm
              slug={business.slug}
              businessName={business.name}
              initialUrl={logoUrl(business.logoPath)}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Business details"
            description={`Your store link is ${storeDomain}/${business.slug}. It cannot be changed.`}
          />
          <CardBody>
            <DetailsForm slug={business.slug} initial={initial} sells demo={business.demo} />
          </CardBody>
        </Card>
      </PageColumn>
    </Page>
  );
}

export default function SettingsPage(props: PageProps<"/w/[business]/settings">) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Settings params={props.params} />
    </Suspense>
  );
}
