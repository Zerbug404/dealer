import { emailConfigured } from "@/lib/email";
import { PageHeader } from "@/ui/page";
import { TabNav } from "@/ui/tab-nav";

type SettingsTab = "business" | "bills" | "team" | "notifications";

const descriptions: Record<SettingsTab, string> = {
  business: "Your logo and business details.",
  bills: "What your bills say and how they are numbered.",
  team: "Owners can change everything. Staff manage products and orders.",
  notifications: "The emails DEALER sends you.",
};

/** The Settings title and its tabs, for an owner of a business that sells. */
export function SettingsHeader({ slug, tab }: { slug: string; tab: SettingsTab }) {
  const base = `/w/${slug}`;
  const tabs = [
    { key: "business", label: "Business", href: `${base}/settings` },
    { key: "bills", label: "Bills", href: `${base}/settings/bills` },
    // The team page is older than these tabs and keeps its address.
    { key: "team", label: "Team", href: `${base}/team` },
    // Offered only where email is set up, so the settings always do something.
    ...(emailConfigured()
      ? [{ key: "notifications", label: "Notifications", href: `${base}/settings/notifications` }]
      : []),
  ];
  return (
    <>
      <PageHeader title="Settings" description={descriptions[tab]} />
      <TabNav
        label="Settings pages"
        tabs={tabs.map(({ key, label, href }) => ({ label, href, active: key === tab }))}
      />
    </>
  );
}
