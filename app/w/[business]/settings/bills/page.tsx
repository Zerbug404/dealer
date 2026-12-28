import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getBillingSettings } from "@/modules/billing/settings";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn } from "@/ui/page";
import { loadSellerWorkspace } from "../../workspace";
import { BillingForm } from "../billing-form";
import { SettingsHeader } from "../settings-header";
import { SettingsSkeleton } from "../settings-skeleton";

export const metadata: Metadata = { title: "Bill settings · DEALER" };

type Props = PageProps<"/w/[business]/settings/bills">;

async function BillSettings({ params }: Pick<Props, "params">) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Staff cannot change settings (docs/glossary.md), so the page does not exist for them.
  if (role !== "owner") notFound();
  const billing = await getBillingSettings(business.id, user.id);
  return (
    <Page>
      <SettingsHeader slug={business.slug} tab="bills" />
      <PageColumn>
        <Card>
          <CardHeader
            title="Billing"
            description="Bills show your legal name (or business name), address and WhatsApp number from the Business tab."
          />
          <CardBody>
            <BillingForm slug={business.slug} initial={billing} />
          </CardBody>
        </Card>
      </PageColumn>
    </Page>
  );
}

export default function BillSettingsPage(props: Props) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <BillSettings params={props.params} />
    </Suspense>
  );
}
