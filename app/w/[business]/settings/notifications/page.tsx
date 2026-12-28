import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { emailConfigured } from "@/lib/email";
import { getOrderEmailSetting } from "@/modules/orders/notifications";
import { getTradeEmailSetting } from "@/modules/pricing/trade-request-email";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn } from "@/ui/page";
import { loadSellerWorkspace } from "../../workspace";
import { NotificationsForm } from "../notifications-form";
import { SettingsHeader } from "../settings-header";
import { SettingsSkeleton } from "../settings-skeleton";

export const metadata: Metadata = { title: "Notifications · DEALER" };

type Props = PageProps<"/w/[business]/settings/notifications">;

async function Notifications({ params }: Pick<Props, "params">) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Staff cannot change settings (docs/glossary.md), so the page does not exist for them,
  // nor for anyone where email is not set up.
  if (role !== "owner" || !emailConfigured()) notFound();
  const [orderEmail, tradeEmail] = await Promise.all([
    getOrderEmailSetting(business.id, user.id),
    getTradeEmailSetting(business.id, user.id),
  ]);
  return (
    <Page>
      <SettingsHeader slug={business.slug} tab="notifications" />
      <PageColumn>
        <Card>
          <CardHeader title="Notifications" description="Changes are saved at once." />
          <CardBody>
            <NotificationsForm
              slug={business.slug}
              orderEmail={orderEmail}
              tradeEmail={tradeEmail}
            />
          </CardBody>
        </Card>
      </PageColumn>
    </Page>
  );
}

export default function NotificationsPage(props: Props) {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <Notifications params={props.params} />
    </Suspense>
  );
}
