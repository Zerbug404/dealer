import { emailConfigured } from "@/lib/email";
import { TabNav } from "@/ui/tab-nav";

/** The Settings title and its tabs, for an owner of a business that sells. */
export function SettingsHeader({
  slug,
  tab,
}: {
  slug: string;
  tab: "business" | "bills" | "team" | "notifications";
}) {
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
      <h1 className="text-title font-semibold text-text">Settings</h1>
      <TabNav
        label="Settings pages"
        tabs={tabs.map(({ key, label, href }) => ({ label, href, active: key === tab }))}
      />
    </>
  );
}
