"use client";

import { Handshake } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  approveTradeRequestAction,
  declineTradeRequestAction,
} from "@/modules/pricing/trade-request-actions";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";
import { WhatsAppMark } from "@/ui/whatsapp-mark";

export type TradeListOption = { id: string; name: string; label: string };
export type TradeRequestItem = {
  id: string;
  buyerName: string;
  /** "Wholesaler · Kandy" */
  buyerDetails: string;
  /** The buyer's WhatsApp number, to check who asks. */
  whatsapp: { shown: string; digits: string } | null;
  message: string | null;
  /** Formatted in the business's time zone. */
  requestedAt: string;
};

function RequestRow({
  slug,
  request,
  lists,
}: {
  slug: string;
  request: TradeRequestItem;
  lists: TradeListOption[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [listId, setListId] = useState(lists[0]?.id ?? "");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const declineButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const selectId = `trade-list-${request.id}`;

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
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
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-body-lg font-semibold break-words text-text">{request.buyerName}</h3>
          <p className="text-small text-text-secondary tabular-nums">{request.requestedAt}</p>
        </div>
        {request.buyerDetails ? (
          <p className="text-body text-text-secondary">{request.buyerDetails}</p>
        ) : null}
        {request.whatsapp ? (
          <a
            href={`https://wa.me/${request.whatsapp.digits}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-touch items-center gap-2 self-start text-body text-accent underline-offset-4 hover:underline sm:min-h-0"
          >
            <WhatsAppMark className="size-4 shrink-0" />
            <span className="tabular-nums">{request.whatsapp.shown}</span>
            <span className="sr-only"> (WhatsApp of {request.buyerName}, opens in a new tab)</span>
          </a>
        ) : null}
      </div>
      {request.message ? (
        <p className="max-w-prose text-body break-words whitespace-pre-line text-text">
          {request.message}
        </p>
      ) : (
        <p className="text-body text-text-secondary">No message.</p>
      )}
      {confirming ? (
        <div
          role="group"
          aria-label={`Decline ${request.buyerName}`}
          className="flex flex-col gap-3 rounded-lg bg-bg p-4"
        >
          <p className="text-body text-text">
            Decline {request.buyerName}? They can ask again in 7 days.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                run(() => declineTradeRequestAction(slug, request.id), "Request declined")
              }
            >
              {pending ? "Declining" : "Decline request"}
            </Button>
            <Button
              ref={keepButton}
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() => declineButton.current?.focus());
              }}
            >
              Keep request
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {lists.length > 0 ? (
            <>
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
              <Button
                variant="secondary"
                aria-label={`Approve ${request.buyerName}`}
                disabled={pending}
                onClick={() =>
                  run(
                    () => approveTradeRequestAction(slug, request.id, listId),
                    `${request.buyerName} approved`,
                  )
                }
              >
                {pending ? "Approving" : "Approve"}
              </Button>
            </>
          ) : null}
          <Button
            ref={declineButton}
            variant={lists.length > 0 ? "ghost" : "secondary"}
            aria-label={`Decline ${request.buyerName}`}
            disabled={pending}
            onClick={() => {
              setConfirming(true);
              requestAnimationFrame(() => keepButton.current?.focus());
            }}
          >
            Decline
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

/** Open trade access requests, newest first: approve with a price list or decline. */
export function TradeRequestList({
  slug,
  lists,
  requests,
}: {
  slug: string;
  lists: TradeListOption[];
  requests: TradeRequestItem[];
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-text">Trade requests</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Businesses that ask your store for trade prices. Approve them with a price list, or
          decline.
        </p>
      </div>
      {lists.length === 0 && requests.length > 0 ? (
        <p className="max-w-3xl rounded-lg bg-warning-bg px-4 py-3 text-body text-warning">
          Add a price list besides Retail before you approve a request.{" "}
          <Link
            href={`/w/${slug}/price-lists`}
            className="font-medium underline underline-offset-4"
          >
            Go to price lists
          </Link>
        </p>
      ) : null}
      <Card className="max-w-3xl">
        {requests.length === 0 ? (
          <EmptyState
            icon={Handshake}
            title="No open requests"
            description={
              lists.length > 0
                ? "When a business asks your store for trade prices, the request shows here."
                : "Buyers can ask for trade prices once you add a price list besides Retail."
            }
            action={
              lists.length > 0 ? undefined : (
                <Link href={`/w/${slug}/price-lists`} className={buttonClasses()}>
                  Add a price list
                </Link>
              )
            }
          />
        ) : (
          <CardBody>
            <ul aria-label="Open requests" className="flex flex-col divide-y divide-border">
              {requests.map((request) => (
                <RequestRow key={request.id} slug={slug} request={request} lists={lists} />
              ))}
            </ul>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
