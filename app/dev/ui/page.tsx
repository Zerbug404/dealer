import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { House, Package, PackageOpen, Plus, Settings, TriangleAlert, Upload } from "lucide-react";
import { signOut } from "@/modules/accounts/auth-actions";
import { Avatar } from "@/ui/avatar";
import { SidebarNav } from "@/ui/sidebar-nav";
import { Badge } from "@/ui/badge";
import { BottomBar, BottomBarButton, BottomBarLink } from "@/ui/bottom-bar";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { EmptyState } from "@/ui/empty-state";
import { ListSearch } from "@/ui/list-search";
import { PageHeader, PageSkeleton } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { Field } from "@/ui/field";
import { CodeInput } from "@/ui/code-input";
import { Input, PrefixInput, Textarea } from "@/ui/input";
import { Logo } from "@/ui/logo";
import { Select } from "@/ui/select";
import { Skeleton } from "@/ui/skeleton";
import { TabNav } from "@/ui/tab-nav";
import { StatCard } from "@/ui/stat-card";
import { UserMenu } from "@/ui/user-menu";
import { CityField } from "../../w/city-field";
import { OverlayDemo } from "./overlay-demo";
import { SaveFormDemo } from "./save-form-demo";
import { SwitchDemo } from "./switch-demo";

export const metadata: Metadata = { title: "Component catalogue", robots: { index: false } };

const colours = [
  ["brand-900", "bg-brand-900"],
  ["brand-700", "bg-brand-700"],
  ["brand-600", "bg-brand-600"],
  ["brand-50", "bg-brand-50"],
  ["bg", "bg-bg"],
  ["surface", "bg-surface"],
  ["muted", "bg-muted"],
  ["border", "bg-border"],
  ["border-strong", "bg-border-strong"],
  ["text", "bg-text"],
  ["text-secondary", "bg-text-secondary"],
  ["warning", "bg-warning"],
  ["warning-bg", "bg-warning-bg"],
  ["danger", "bg-danger"],
  ["danger-bg", "bg-danger-bg"],
  ["info", "bg-info"],
  ["info-bg", "bg-info-bg"],
] as const;

const typeScale = [
  ["display", "text-display"],
  ["title", "text-title"],
  ["value", "text-value"],
  ["title-sm", "text-title-sm"],
  ["body-lg", "text-body-lg"],
  ["body", "text-body"],
  ["small", "text-small"],
  ["caption", "text-caption"],
] as const;

const nameHint = "Shown on your storefront and bills.";
const slugError = "This address is taken. Try another.";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-title-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Development-only catalogue of design tokens and components. Not served in production builds. */
export default function ComponentCatalogue() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto flex w-full max-w-content flex-col gap-12 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">Component catalogue</h1>
        <p className="text-body text-text-secondary">
          Tokens and components from docs/design/tokens.md. Development builds only.
        </p>
      </header>

      <Section title="Logo">
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-border bg-surface p-6 text-brand-900">
            <Logo />
          </div>
          <div className="rounded-lg bg-brand-900 p-6 text-text-on-brand">
            <Logo />
          </div>
        </div>
      </Section>

      <Section title="Colour">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {colours.map(([name, swatch]) => (
            <div key={name} className="flex flex-col gap-2">
              <div className={`h-14 rounded-md border border-border ${swatch}`} />
              <span className="font-mono text-small">{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type">
        <div className="flex flex-col gap-3">
          {typeScale.map(([name, size]) => (
            <div key={name} className="flex items-baseline gap-6">
              <span className="w-20 shrink-0 font-mono text-small text-text-secondary">{name}</span>
              <span className={size}>Confirm order</span>
            </div>
          ))}
          <div className="flex items-baseline gap-6">
            <span className="w-20 shrink-0 font-mono text-small text-text-secondary">mono</span>
            <span className="font-mono text-body">OD-10456 · SKU EB-PRO-BLK</span>
          </div>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>
            <Plus aria-hidden strokeWidth={1.5} />
            Add product
          </Button>
          <Button variant="secondary">
            <Upload aria-hidden strokeWidth={1.5} />
            Import products
          </Button>
          <Button variant="tint">Add 24</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="ghost-brand">More</Button>
          <Button variant="ghost-danger">Remove</Button>
          <Button variant="danger">Decline order</Button>
          <Button disabled>Disabled</Button>
          <Button size="lg">Send order on WhatsApp</Button>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap gap-3">
          <Badge tone="warning" dot>
            Pending
          </Badge>
          <Badge tone="brand" dot>
            Confirmed
          </Badge>
          <Badge tone="neutral" dot>
            Completed
          </Badge>
          <Badge tone="danger" dot>
            Declined
          </Badge>
          <Badge tone="outline">Cancelled</Badge>
          <Badge tone="info">Wholesale</Badge>
        </div>
      </Section>

      <Section title="Form controls">
        <Card className="max-w-xl">
          <CardBody className="flex flex-col gap-5">
            <Field id="name" label="Business name" hint={nameHint}>
              <Input />
            </Field>
            <Field id="slug" label="Store link" error={slugError}>
              <PrefixInput prefix="dealer.lk" defaultValue="unitech" />
            </Field>
            <Field id="type" label="Business type">
              <Select defaultValue="importer">
                <option value="importer">Importer</option>
                <option value="wholesaler">Wholesaler</option>
                <option value="distributor">Distributor</option>
              </Select>
            </Field>
            <CityField />
            <Field id="code" label="6-digit code">
              <CodeInput />
            </Field>
            <Field id="description" label="Description">
              <Textarea />
            </Field>
            <Checkbox
              id="terms"
              label="Accept trade buyers"
              description="Buyers can ask to see your trade prices."
            />
            <SwitchDemo />
          </CardBody>
        </Card>
      </Section>

      <Section title="Sidebar navigation">
        <div className="flex w-sidebar flex-col rounded-lg bg-brand-900 p-4">
          <SidebarNav
            label="Example"
            groups={[
              { items: [{ href: "/dev/ui", icon: House, label: "Active item", active: true }] },
              {
                label: "Group",
                items: [
                  { href: "/dev/ui#count", icon: Package, label: "Count", count: 3 },
                  { href: "/dev/ui#tab", icon: Upload, label: "New tab", newTab: true },
                ],
              },
            ]}
            footer={[{ href: "/dev/ui#bottom", icon: Settings, label: "Bottom item" }]}
          />
        </div>
      </Section>

      <Section title="Account menu">
        <UserMenu
          user={{ name: "Asha Silva", email: "asha@example.com", avatarUrl: null }}
          role="Owner"
          links={[{ href: "/account/purchases", label: "Your purchases" }]}
          signOut={signOut}
        />
      </Section>

      <Section title="Tabs">
        <TabNav
          label="Example tabs"
          tabs={[
            { label: "Active tab", href: "/dev/ui", active: true, count: 3 },
            { label: "Other tab", href: "/dev/ui#other", active: false },
          ]}
        />
      </Section>

      <Section title="Page header">
        <PageHeader
          back={{ href: "/dev/ui", label: "Back to its page" }}
          title="Page title"
          badge={<Badge tone="warning">Unpaid</Badge>}
          description="One line on what the page is for."
          actions={
            <>
              <Button variant="secondary">Export</Button>
              <Button>Add product</Button>
            </>
          }
        />
      </Section>

      <Section title="List search, table and pager">
        <ListSearch
          label="Search examples"
          action="/dev/ui"
          defaultValue=""
          maxLength={100}
          placeholder="Name or number"
          clearHref="/dev/ui"
        />
        <Card className="overflow-hidden">
          <Table caption="Example orders">
            <TableHead>
              <Th>Order</Th>
              <Th numeric>Total</Th>
            </TableHead>
            <TableBody>
              <TableRow>
                <Td className="font-mono">OD-10456</Td>
                <Td numeric>Rs 12,990</Td>
              </TableRow>
            </TableBody>
          </Table>
          <Pager
            page={2}
            pageSize={1}
            shown={1}
            total={3}
            one="order"
            many="orders"
            hrefFor={(page) => `/dev/ui?page=${page}`}
          />
        </Card>
      </Section>

      <Section title="Page skeleton">
        <PageSkeleton label="Loading example" action tabs filters />
      </Section>

      <Section title="Bottom bar">
        <p className="text-body text-text-secondary">Shown below 1,024 px.</p>
        <BottomBar label="Example bottom bar">
          <BottomBarLink href="/dev/ui" icon={House} label="Active item" active />
          <BottomBarLink href="/dev/ui" icon={Package} label="Count" count={3} />
          <BottomBarButton icon={Settings} label="Button" />
        </BottomBar>
      </Section>

      <Section title="Stat cards">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard icon={Package} label="Products" value="2,847" />
          <StatCard icon={TriangleAlert} label="Low stock" value="235" tone="warning" />
          <StatCard icon={PackageOpen} label="Out of stock" value="12" tone="danger" />
          <StatCard
            icon={Package}
            label="Orders"
            value="48"
            change={{ percent: -8, against: "vs previous 30 days" }}
          />
        </div>
      </Section>

      <Section title="Card, avatar and skeleton">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Team" description="People who can manage this business." />
            <CardBody className="flex items-center gap-3">
              <Avatar name="Amaya Perera" />
              <Avatar name="Haction Lanka" shape="square" />
              <div className="flex flex-col">
                <span className="text-body font-medium">Amaya Perera</span>
                <span className="text-small text-text-secondary">Owner</span>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardBody className="flex flex-col gap-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </CardBody>
          </Card>
        </div>
      </Section>

      <Section title="Dialog, side panel, toast and menu">
        <OverlayDemo />
      </Section>

      <Section title="Form with a save bar">
        <SaveFormDemo />
      </Section>

      <Section title="Empty state">
        <Card>
          <EmptyState
            icon={PackageOpen}
            title="No products yet"
            description="Import your catalog from Excel or add products one by one."
            action={<Button variant="secondary">Import products</Button>}
          />
        </Card>
      </Section>
    </main>
  );
}
