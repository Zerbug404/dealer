"use client";

import { Building2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CustomerFilter } from "@/modules/pricing/trade-customers";
import {
  changeCustomerListAction,
  revokeCustomerAction,
} from "@/modules/pricing/trade-customer-actions";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { EmptyState } from "@/ui/empty-state";
import { Select } from "@/ui/select";
import { RowList, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { useToast } from "@/ui/toast";
import { FigureCells, FigureHeads, FigureLines, type CustomerFigures } from "./figures";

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
  figures: CustomerFigures;
  /** When a declined or revoked buyer may ask again; null when they already can. */
  askAgainAt: string | null;
};

type Result = { ok: true } | { ok: false; error: string };

const askAgainText = (customer: CustomerItem) =>
  customer.askAgainAt ? `Can ask again from ${customer.askAgainAt}` : "Can ask again now";

function Name({ customer }: { customer: CustomerItem }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-medium break-words text-text">{customer.buyerName}</span>
      {customer.buyerDetails ? (
        <span className="text-small text-text-secondary">{customer.buyerDetails}</span>
      ) : null}
    </span>
  );
}

function EndedBadge({ customer }: { customer: CustomerItem }) {
  const declined = customer.status === "declined";
  return <Badge tone={declined ? "danger" : "neutral"}>{declined ? "Declined" : "Revoked"}</Badge>;
}

/** Picks another price list. Nothing changes until it is saved. */
function PriceListPicker({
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
  const [choice, setChoice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const listId = choice ?? customer.priceListId ?? "";
  const changed = listId !== (customer.priceListId ?? "");

  function save() {
    setError(null);
    startTransition(async () => {
      const result: Result | null = await changeCustomerListAction(slug, customer.id, listId).catch(
        () => null,
      );
      if (!result?.ok) {
        setError(result?.error ?? "The list was not saved. Check your connection and try again.");
        return;
      }
      toast({
        tone: "success",
        title: `${customer.buyerName} moved to ${lists.find((list) => list.id === listId)?.name ?? "the list"}`,
      });
      // Together, so the old list never shows in between.
      startTransition(() => {
        router.refresh();
        setChoice(null);
      });
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label={`Price list for ${customer.buyerName}`}
          className="min-w-40 grow lg:grow-0 xl:min-w-48"
          value={listId}
          onChange={(event) => setChoice(event.target.value)}
          disabled={pending}
        >
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </Select>
        {changed ? (
          <Button
            variant="secondary"
            aria-label={`Save price list for ${customer.buyerName}`}
            disabled={pending}
            onClick={save}
          >
            {pending ? "Saving" : "Save list"}
          </Button>
        ) : null}
      </div>
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-body text-danger">{error}</p>
          <Button variant="ghost" onClick={() => router.refresh()}>
            Reload
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Ends a customer's trade prices, after confirming. */
function RevokeAccess({ slug, customer }: { slug: string; customer: CustomerItem }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function revoke() {
    if (busy) return;
    setError(null);
    startTransition(async () => {
      const result: Result | null = await revokeCustomerAction(slug, customer.id).catch(() => null);
      if (!result?.ok) {
        setError(result?.error ?? "Access was not revoked. Check your connection and try again.");
        return;
      }
      setOpen(false);
      toast({ tone: "success", title: `${customer.buyerName} revoked` });
      router.refresh();
      // After the dialog has handed focus back to its button, which goes with the row.
      setTimeout(() => document.getElementById("customers-title")?.focus(), 50);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setError(null);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label={`Revoke ${customer.buyerName}`}>
          Revoke
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Revoke ${customer.buyerName}?`}
        description="They see Retail prices from their next page view, and can ask again in 7 days."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" aria-disabled={busy || undefined}>
                Keep access
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={revoke}
            >
              {busy ? "Revoking" : "Revoke access"}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ApprovedCustomers({
  slug,
  customers,
  lists,
}: {
  slug: string;
  customers: CustomerItem[];
  lists: CustomerListOption[];
}) {
  return (
    <>
      <Table caption="Trade customers">
        <TableHead>
          <Th>Business</Th>
          <Th>Price list</Th>
          <FigureHeads />
          <Th className="hidden xl:table-cell">Approved</Th>
          <Th>
            <span className="sr-only">Actions</span>
          </Th>
        </TableHead>
        <TableBody>
          {customers.map((customer) => (
            <TableRow key={customer.id}>
              <Td>
                <Name customer={customer} />
              </Td>
              <Td>
                <PriceListPicker slug={slug} customer={customer} lists={lists} />
              </Td>
              <FigureCells figures={customer.figures} />
              <Td className="hidden whitespace-nowrap text-text-secondary xl:table-cell">
                {customer.decidedAt}
              </Td>
              <Td className="text-right">
                <RevokeAccess slug={slug} customer={customer} />
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {customers.map((customer) => (
          <li key={customer.id} className="flex flex-col gap-3 px-4 py-4">
            <div className="flex items-start justify-between gap-4 text-body">
              <Name customer={customer} />
              <RevokeAccess slug={slug} customer={customer} />
            </div>
            <FigureLines figures={customer.figures} />
            <div className="flex flex-col gap-1">
              {/* The picker's own label names the customer too. */}
              <span aria-hidden className="text-small text-text-secondary">
                Price list
              </span>
              <PriceListPicker slug={slug} customer={customer} lists={lists} />
            </div>
            <p className="text-small text-text-secondary">Approved {customer.decidedAt}</p>
          </li>
        ))}
      </RowList>
    </>
  );
}

function EndedCustomers({ customers }: { customers: CustomerItem[] }) {
  return (
    <>
      <Table caption="Declined and revoked">
        <TableHead>
          <Th>Business</Th>
          <Th>Status</Th>
          <FigureHeads />
        </TableHead>
        <TableBody>
          {customers.map((customer) => (
            <TableRow key={customer.id}>
              <Td>
                <Name customer={customer} />
              </Td>
              <Td>
                <span className="flex flex-col items-start gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <EndedBadge customer={customer} />
                    <span className="text-text-secondary">{customer.decidedAt}</span>
                  </span>
                  <span className="text-small text-text-secondary">{askAgainText(customer)}</span>
                </span>
              </Td>
              <FigureCells figures={customer.figures} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {customers.map((customer) => (
          <li key={customer.id} className="flex flex-col gap-3 px-4 py-4">
            <div className="flex items-start justify-between gap-4 text-body">
              <Name customer={customer} />
              <EndedBadge customer={customer} />
            </div>
            <FigureLines figures={customer.figures} />
            <p className="text-small text-text-secondary">
              {customer.status === "declined" ? "Declined" : "Revoked"} {customer.decidedAt}.{" "}
              {askAgainText(customer)}.
            </p>
          </li>
        ))}
      </RowList>
    </>
  );
}

/** Approved buyers with their price list, and declined and revoked records, with what each ordered. */
export function CustomerList({
  slug,
  filter,
  showsOne,
  lists,
  customers,
}: {
  slug: string;
  filter: CustomerFilter;
  /** Only the customer opened from search is listed. */
  showsOne: boolean;
  lists: CustomerListOption[];
  customers: CustomerItem[];
}) {
  return (
    <div className="flex flex-col gap-6">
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
      <Card className="overflow-hidden">
        {customers.length === 0 ? (
          filter === "approved" ? (
            <EmptyState
              icon={Building2}
              title="No customers yet"
              description="Businesses you approve under Requests show here with their price list."
              action={
                <Link
                  href={`/w/${slug}/trade-requests`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Go to requests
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
        ) : filter === "ended" ? (
          <EndedCustomers customers={customers} />
        ) : (
          <ApprovedCustomers slug={slug} customers={customers} lists={lists} />
        )}
      </Card>
    </div>
  );
}
