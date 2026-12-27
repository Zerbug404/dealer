import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { emailConfigured } from "@/lib/email";
import { storeDomain } from "@/lib/site";
import { logoUrl } from "@/lib/storage";
import { formatWhatsapp, suggestSlug } from "@/modules/accounts/rules";
import { maySetUpStore } from "@/modules/accounts/businesses";
import { getBillingSettings } from "@/modules/billing/settings";
import { getOrderEmailSetting } from "@/modules/orders/notifications";
import { getTradeEmailSetting } from "@/modules/pricing/trade-request-email";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { loadWorkspace } from "../workspace";
import { BillingForm } from "./billing-form";
import { DetailsForm } from "./details-form";
import { LogoForm } from "./logo-form";
import { NotificationsForm } from "./notifications-form";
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
    const invited = await maySetUpStore(user.id);
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-title font-semibold text-text">Settings</h1>
        {invited ? (
          <Card id="sell" className="max-w-3xl scroll-mt-24">
            <CardHeader
              title="Add your store"
              description="DEALER invited you to sell. Your purchases and team stay, and your store opens after DEALER checks it."
            />
            <CardBody>
              <StartSellingForm slug={business.slug} suggestion={suggestSlug(business.name)} />
            </CardBody>
          </Card>
        ) : null}
        <Card className="max-w-3xl">
          <CardHeader
            title="Business details"
            description="Stores you ask for trade prices see your business name, city and WhatsApp number."
          />
          <CardBody>
            <DetailsForm slug={business.slug} initial={initial} sells={false} />
          </CardBody>
        </Card>
      </div>
    );
  }
  const [billing, emails] = await Promise.all([
    getBillingSettings(business.id, user.id),
    // Offered only where email is set up, so the setting always does something.
    emailConfigured()
      ? Promise.all([
          getOrderEmailSetting(business.id, user.id),
          getTradeEmailSetting(business.id, user.id),
        ])
      : null,
  ]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title font-semibold text-text">Settings</h1>
      <Card className="max-w-3xl">
        <CardHeader title="Logo" description="Shown in your workspace." />
        <CardBody>
          <LogoForm
            slug={business.slug}
            businessName={business.name}
            initialUrl={logoUrl(business.logoPath)}
          />
        </CardBody>
      </Card>
      <Card className="max-w-3xl">
        <CardHeader
          title="Business details"
          description={`Your store link is ${storeDomain}/${business.slug}. It cannot be changed.`}
        />
        <CardBody>
          <DetailsForm slug={business.slug} initial={initial} sells />
        </CardBody>
      </Card>
      <Card className="max-w-3xl">
        <CardHeader
          title="Billing"
          description="Bills show your legal name (or business name), address and WhatsApp number from the details above."
        />
        <CardBody>
          <BillingForm slug={business.slug} initial={billing} />
        </CardBody>
      </Card>
      {emails === null ? null : (
        <Card className="max-w-3xl">
          <CardHeader title="Notifications" description="Changes are saved at once." />
          <CardBody>
            <NotificationsForm slug={business.slug} orderEmail={emails[0]} tradeEmail={emails[1]} />
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-80 w-full max-w-3xl rounded-lg sm:h-52" />
      <Skeleton className="h-96 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-96 w-full max-w-3xl rounded-lg" />
      {emailConfigured() ? <Skeleton className="h-60 w-full max-w-3xl rounded-lg" /> : null}
    </div>
  );
}

export default function SettingsPage(props: PageProps<"/w/[business]/settings">) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Settings params={props.params} />
    </Suspense>
  );
}
