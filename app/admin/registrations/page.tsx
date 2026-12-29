import { ClipboardList, ExternalLink } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { formatDate } from "@/lib/time";
import { businessTypeLabels, businessTypes } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import {
  getBetaPage,
  listBetaRegistrations,
  type BetaRegistration,
} from "@/modules/admin/beta-queries";
import {
  betaListHref,
  betaListParams,
  betaStatusLabels,
  betaTabs,
  betaWantsLabels,
  hasBetaFilters,
  parseBetaListQuery,
  type BetaListQuery,
  type BetaStatus,
} from "@/modules/admin/beta-rules";
import { whatsappChatLink } from "@/modules/storefront/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Input } from "@/ui/input";
import { ListSearch } from "@/ui/list-search";
import { Page, PageHeader } from "@/ui/page";
import { Select } from "@/ui/select";
import { TabNav } from "@/ui/tab-nav";
import { RowList, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../admin";
import { ListSkeleton, Pager } from "../list-parts";
import {
  EditText,
  ExportRegistrations,
  OpenSwitch,
  RemoveRegistration,
  StatusSelect,
} from "./registration-controls";

export const generateMetadata = () => adminTitle("Beta registrations");

const tones: Record<BetaStatus, BadgeTone> = {
  new: "warning",
  contacted: "info",
  approved: "brand",
  invited: "brand",
  onboarded: "neutral",
  declined: "outline",
};

/** Opens a chat on WhatsApp. No name in the message: a stranger could have typed anything there. */
function Chat({ row }: { row: BetaRegistration }) {
  const href = whatsappChatLink(
    row.whatsapp,
    "Hello, this is DEALER. You registered for our beta.",
  );
  const number = formatWhatsapp(row.whatsapp);
  if (!href) return number;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-touch items-center text-body whitespace-nowrap text-accent tabular-nums underline-offset-4 hover:underline sm:min-h-6"
    >
      {number}
      <span className="sr-only"> (opens WhatsApp in a new tab)</span>
    </a>
  );
}

const kind = (row: BetaRegistration) =>
  row.businessType ? businessTypeLabels[row.businessType] : null;

/** The day, and when the same number was sent again (perhaps with other details, not kept). */
function Registered({ row }: { row: BetaRegistration }) {
  return (
    <>
      <span className="block whitespace-nowrap">{formatDate(row.createdAt, adminTimeZone)}</span>
      {row.timesSent > 1 ? (
        <span className="block text-small text-text-secondary">
          Sent again {formatDate(row.lastSentAt, adminTimeZone)}
        </span>
      ) : null}
    </>
  );
}

function Status({ row, canChange }: { row: BetaRegistration; canChange: boolean }) {
  return canChange ? (
    <StatusSelect id={row.id} person={row.name} status={row.status} />
  ) : (
    <Badge tone={tones[row.status]}>{betaStatusLabels[row.status]}</Badge>
  );
}

function Rows({ rows, canChange }: { rows: BetaRegistration[]; canChange: boolean }) {
  return (
    <>
      <Table caption="Beta registrations">
        <TableHead>
          <Th>Person</Th>
          <Th>WhatsApp</Th>
          <Th>City</Th>
          <Th>Wants to</Th>
          <Th>Registered</Th>
          <Th>Status</Th>
          {canChange ? (
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          ) : null}
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <Td className="max-w-xs">
                <span className="block truncate font-medium">
                  <bdi>{row.name}</bdi>
                </span>
                <span className="block truncate text-small text-text-secondary">
                  <bdi>{row.businessName}</bdi>
                </span>
                {row.email ? (
                  <span className="block text-small wrap-anywhere text-text-secondary">
                    {row.email}
                  </span>
                ) : null}
              </Td>
              <Td>
                <Chat row={row} />
              </Td>
              <Td>
                <span className="block min-w-28 wrap-anywhere">{row.city}</span>
              </Td>
              <Td>
                <span className="block whitespace-nowrap">{betaWantsLabels[row.wants]}</span>
                <span className="block text-small text-text-secondary">{kind(row)}</span>
              </Td>
              <Td>
                <Registered row={row} />
              </Td>
              <Td>
                <Status row={row} canChange={canChange} />
              </Td>
              {canChange ? (
                <Td>
                  <RemoveRegistration id={row.id} person={row.name} />
                </Td>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-2 px-4 py-4">
            <div className="flex flex-col">
              <span className="text-body font-medium wrap-anywhere text-text">
                <bdi>{row.name}</bdi>
              </span>
              <span className="text-small wrap-anywhere text-text-secondary">
                <bdi>{row.businessName}</bdi>
              </span>
              {row.email ? (
                <span className="text-small wrap-anywhere text-text-secondary">{row.email}</span>
              ) : null}
              <span className="text-small wrap-anywhere text-text-secondary">
                {[row.city, betaWantsLabels[row.wants], kind(row)].filter(Boolean).join(" · ")}
              </span>
              <Chat row={row} />
              <span className="text-small text-text-secondary">
                <Registered row={row} />
              </span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <Status row={row} canChange={canChange} />
              {canChange ? <RemoveRegistration id={row.id} person={row.name} /> : null}
            </div>
          </li>
        ))}
      </RowList>
    </>
  );
}

function DateFilter({ name, label, value }: { name: string; label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
      <label htmlFor={`beta-${name}`} className="text-body font-medium text-text">
        {label}
      </label>
      <Input id={`beta-${name}`} name={name} type="date" defaultValue={value ?? ""} />
    </div>
  );
}

function Filters({ query, cities }: { query: BetaListQuery; cities: string[] }) {
  const cleared = betaListHref({ ...parseBetaListQuery({}), tab: query.tab });
  return (
    <ListSearch
      // The boxes start again from the address when it changes.
      key={betaListHref(query)}
      label="Search registrations"
      action="/admin/registrations"
      hidden={query.tab === "all" ? undefined : { status: query.tab }}
      defaultValue={query.search}
      maxLength={100}
      placeholder="Name, business, email, number or city"
      clearHref={hasBetaFilters(query) ? cleared : null}
    >
      <Select name="city" aria-label="City" defaultValue={query.city} className="sm:w-44">
        <option value="">All cities</option>
        {/* A city in the address that nobody registered from still shows as the filter. */}
        {[...new Set(query.city ? [...cities, query.city] : cities)].map((city) => (
          <option key={city}>{city}</option>
        ))}
      </Select>
      <Select
        name="type"
        aria-label="Business type"
        defaultValue={query.type ?? ""}
        className="sm:w-44"
      >
        <option value="">All business types</option>
        {businessTypes.map((type) => (
          <option key={type} value={type}>
            {businessTypeLabels[type]}
          </option>
        ))}
      </Select>
      <Select
        name="wants"
        aria-label="Wants to"
        defaultValue={query.wants ?? ""}
        className="sm:w-44"
      >
        <option value="">Sellers and buyers</option>
        <option value="sell">Wants to sell</option>
        <option value="buy">Wants to buy</option>
      </Select>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <DateFilter name="from" label="From" value={query.from} />
        <DateFilter name="to" label="To" value={query.to} />
      </div>
    </ListSearch>
  );
}

async function Registrations({
  searchParams,
}: Pick<PageProps<"/admin/registrations">, "searchParams">) {
  const query = parseBetaListQuery(await searchParams);
  const session = await loadAdmin();
  const [{ rows, counts, cities, canChange }, { isOpen, ...text }] = await Promise.all([
    orNotFound(listBetaRegistrations(session, query)),
    getBetaPage(),
  ]);
  const total = counts[query.tab];
  return (
    <Page>
      <PageHeader
        title="Beta registrations"
        description="People who asked to join on the website. Someone who wants to sell also needs an invitation with their Google email. If a number was sent again, check the details with the person: only the first ones are kept."
        actions={
          canChange && total > 0 ? <ExportRegistrations params={betaListParams(query)} /> : null
        }
      />
      <TabNav
        label="Status"
        tabs={betaTabs.map((tab) => ({
          label: tab === "all" ? "All" : betaStatusLabels[tab],
          href: betaListHref({ ...query, tab, page: 1 }),
          active: tab === query.tab,
          count: counts[tab],
        }))}
      />
      <Filters query={query} cities={cities} />
      <Card className="overflow-hidden">
        {rows.length > 0 ? (
          <>
            <Rows rows={rows} canChange={canChange} />
            <Pager
              page={query.page}
              shown={rows.length}
              total={total}
              one="registration"
              many="registrations"
              hrefFor={(page) => betaListHref({ ...query, page })}
            />
          </>
        ) : total > 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No registrations on this page"
            description="Go back to the first page to see them."
            action={
              <Link
                href={betaListHref({ ...query, page: 1 })}
                className={buttonClasses({ variant: "secondary" })}
              >
                Go to first page
              </Link>
            }
          />
        ) : hasBetaFilters(query) ? (
          <EmptyState
            icon={ClipboardList}
            title="No registrations match"
            description="Try another search or fewer filters."
          />
        ) : (
          <EmptyState
            icon={ClipboardList}
            title={
              query.tab === "all"
                ? "No registrations yet"
                : `No one is marked ${betaStatusLabels[query.tab].toLowerCase()}`
            }
            description="People who register on the website appear here."
          />
        )}
      </Card>
      <Card>
        <CardHeader
          title="Registration page"
          description="What visitors see after pressing the beta button on the website."
        />
        <CardBody className="flex flex-col items-start gap-4">
          {canChange ? (
            <OpenSwitch initial={isOpen} />
          ) : (
            <Badge tone={isOpen ? "brand" : "neutral"}>{isOpen ? "Open" : "Closed"}</Badge>
          )}
          <div className="flex flex-wrap gap-3">
            {canChange ? <EditText text={text} /> : null}
            <a
              href="/beta"
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: "ghost" })}
            >
              <ExternalLink aria-hidden strokeWidth={1.5} />
              Open page
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </CardBody>
      </Card>
    </Page>
  );
}

export default function RegistrationsPage({ searchParams }: PageProps<"/admin/registrations">) {
  return (
    <Suspense fallback={<ListSkeleton search />}>
      <Registrations searchParams={searchParams} />
    </Suspense>
  );
}
