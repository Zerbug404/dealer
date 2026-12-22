"use client";

import { Building2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { CustomerFilter } from "@/modules/pricing/trade-customers";
import {
  changeCustomerListAction,
  revokeCustomerAction,
} from "@/modules/pricing/trade-customer-actions";
import { cn } from "@/lib/cn";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";

export type CustomerListOption = { id: string; name: string };
export type CustomerItem = {
  id: string;
  buyerName: string;
  /** "Wholesaler · Kandy" */
  buyerDetails: string;
  status: "approved" | "declined" | "revoked";
  priceListId: string | null;
  /** Formatted in the business's time zone. */
  decidedAt: string;
  /** When a declined or revoked buyer may ask again; null when they already can. */
  askAgainAt: string | null;
};

type Result = { ok: true } | { ok: false; error: string };

function Heading({ customer }: { customer: CustomerItem }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-body-lg font-semibold break-words text-text">{customer.buyerName}</h3>
      {customer.buyerDetails ? (
        <p className="text-body text-text-secondary">{customer.buyerDetails}</p>
      ) : null}
    </div>
  );
}

function ApprovedRow({
  slug,
  customer,
  lists,
}: {
  slug: string;
  customer: CustomerItem;
  lists: CustomerListOption[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [listId, setListId] = useState(customer.priceListId ?? "");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const revokeButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const selectId = `customer-list-${customer.id}`;
  const changed = listId !== customer.priceListId;

  function run(action: () => Promise<Result>, done: string) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast({ tone: "success", title: done });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <li className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Heading customer={customer} />
        <p className="text-small text-text-secondary tabular-nums">Approved {customer.decidedAt}</p>
      </div>
      {confirming ? (
        <div
          role="group"
          aria-label={`Revoke ${customer.buyerName}`}
          className="flex flex-col gap-3 rounded-lg bg-bg p-4"
        >
          <p className="text-body text-text">
            Revoke {customer.buyerName}? They see Retail prices from their next page view, and can
            ask again in 7 days.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                run(() => revokeCustomerAction(slug, customer.id), `${customer.buyerName} revoked`)
              }
            >
              {pending ? "Revoking" : "Revoke access"}
            </Button>
            <Button
              ref={keepButton}
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() => revokeButton.current?.focus());
              }}
            >
              Keep access
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2 sm:min-w-64">
            <label htmlFor={selectId} className="text-body font-medium text-text">
              Price list
            </label>
            <Select
              id={selectId}
              value={listId}
              onChange={(event) => setListId(event.target.value)}
              disabled={pending}
            >
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </Select>
          </div>
          {changed ? (
            <Button
              variant="secondary"
              aria-label={`Save price list for ${customer.buyerName}`}
              disabled={pending}
              onClick={() =>
                run(
                  () => changeCustomerListAction(slug, customer.id, listId),
                  `${customer.buyerName} moved to ${lists.find((list) => list.id === listId)?.name ?? "the list"}`,
                )
              }
            >
              {pending ? "Saving" : "Save list"}
            </Button>
          ) : null}
          <Button
            ref={revokeButton}
            variant="ghost"
            aria-label={`Revoke ${customer.buyerName}`}
            disabled={pending}
            onClick={() => {
              setConfirming(true);
              requestAnimationFrame(() => keepButton.current?.focus());
            }}
          >
            Revoke
          </Button>
        </div>
      )}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-body text-danger">{error}</p>
          <Button variant="ghost" onClick={() => router.refresh()}>
            Reload
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function EndedRow({ customer }: { customer: CustomerItem }) {
  const declined = customer.status === "declined";
  return (
    <li className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <Heading customer={customer} />
        <Badge tone={declined ? "danger" : "neutral"}>{declined ? "Declined" : "Revoked"}</Badge>
      </div>
      <p className="text-small text-text-secondary tabular-nums">
        {declined ? "Declined" : "Revoked"} {customer.decidedAt}.{" "}
        {customer.askAgainAt
          ? `They can ask again from ${customer.askAgainAt}.`
          : "They can ask again now."}
      </p>
    </li>
  );
}

/** Approved buyers with their price list, and declined and revoked records. */
export function CustomerList({
  slug,
  filter,
  showsOne,
  counts,
  lists,
  customers,
}: {
  slug: string;
  filter: CustomerFilter;
  /** Only the customer opened from search is listed. */
  showsOne: boolean;
  counts: { approved: number; ended: number };
  lists: CustomerListOption[];
  customers: CustomerItem[];
}) {
  const tabs = [
    { key: "approved", label: "Approved", count: counts.approved, href: `/w/${slug}/customers` },
    {
      key: "ended",
      label: "Declined and revoked",
      count: counts.ended,
      href: `/w/${slug}/customers?show=ended`,
    },
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-text">Customers</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Businesses that buy at your trade prices. Change their price list or revoke access.
        </p>
      </div>
      <nav aria-label="Customers to show">
        <ul className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const active = tab.key === filter;
            return (
              <li key={tab.key}>
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-touch items-center gap-2 rounded-md border px-4 text-body font-medium",
                    active
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-border bg-surface text-text hover:bg-bg",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "text-brand-700" : "text-text-secondary",
                    )}
                  >
                    {tab.count}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {showsOne ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-body text-text-secondary">Showing the customer you searched for.</p>
          <Link
            href={`/w/${slug}/customers`}
            className="inline-flex min-h-touch items-center text-body font-medium text-accent underline-offset-4 hover:underline"
          >
            Show all customers
          </Link>
        </div>
      ) : null}
      <Card className="max-w-3xl">
        {customers.length === 0 ? (
          filter === "approved" ? (
            <EmptyState
              icon={Building2}
              title="No customers yet"
              description="Businesses you approve on Trade requests show here with their price list."
              action={
                <Link href={`/w/${slug}/trade-requests`} className={buttonClasses()}>
                  Go to trade requests
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={Building2}
              title="No declined or revoked buyers"
              description="Requests you decline and customers you revoke show here."
            />
          )
        ) : (
          <CardBody>
            <ul
              aria-label={filter === "approved" ? "Approved customers" : "Declined and revoked"}
              className="flex flex-col divide-y divide-border"
            >
              {customers.map((customer) =>
                customer.status === "approved" ? (
                  <ApprovedRow key={customer.id} slug={slug} customer={customer} lists={lists} />
                ) : (
                  <EndedRow key={customer.id} customer={customer} />
                ),
              )}
            </ul>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
