"use client";

import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import type { BuyingChoice } from "@/modules/pricing/buying-as";
import { chooseBuyerAction } from "@/modules/pricing/trade-actions";
import { Button } from "@/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";

/** The person has several businesses and has not said which one the order is for. */
export function mustChoose(buying: BuyingChoice | null): boolean {
  return buying !== null && buying.current === null && buying.businesses.length > 0;
}

/**
 * Changes who the order is for. The choice is remembered on this device, and the server
 * renders the page again with it, so `buying` is the answer. `busy` until then: prices on
 * the page may still be the old buyer's.
 */
export function useBuyerChoice(slug: string, buying: BuyingChoice | null) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const current = buying?.current?.id ?? null;
  // Any new answer ends the wait: another tab may have chosen differently meanwhile.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setTarget(null);
  }
  const busy = pending || target !== null;
  const choose = (buyer: string) => {
    if (busy || buyer === current) return;
    setTarget(buyer);
    setFailed(false);
    startTransition(async () => {
      const result = await chooseBuyerAction({ store: slug, buyer }).catch(() => ({ ok: false }));
      if (result.ok) return;
      setTarget(null);
      setFailed(true);
      // They may have left the business: show the ones they can choose now.
      router.refresh();
    });
  };
  return { choose, busy, failed };
}

/** Whether a newly chosen business has other prices than the buyer before it. */
export type PriceNote = { buyerId: string | null; changed: boolean };

/** Who the order is for, with a way to change it for someone with several businesses. */
export function BuyerChoice({
  id,
  buying,
  choice,
  error,
  updating,
  priceNote,
}: {
  /**
   * The id of the button that chooses. Each page has its own: after a link is followed, Next
   * keeps the page before it in the document, hidden.
   */
  id: string;
  buying: BuyingChoice;
  choice: ReturnType<typeof useBuyerChoice>;
  error?: string;
  /** The prices of the business named here are not on the page yet. */
  updating: boolean;
  priceNote: PriceNote | null;
}) {
  const { businesses, current } = buying;
  if (businesses.length === 0) {
    return (
      <p className="text-body text-text-secondary">
        Ordering for yourself. This order will be listed in Your purchases.
      </p>
    );
  }
  const problem = choice.failed ? "This business could not be chosen. Try again." : error;
  // A note about an earlier choice says nothing about this one.
  const note = current && !updating && priceNote?.buyerId === current.id ? priceNote : null;
  const status = updating
    ? "Updating prices."
    : !note || !current
      ? null
      : note.changed
        ? `Prices changed for ${current.name}. Check the new total.`
        : `Now ordering for ${current.name}.`;
  return (
    <div>
      <div className="flex flex-col gap-2">
        <div
          className={cn(
            "flex gap-x-4 gap-y-2",
            current ? "items-center justify-between" : "flex-col items-start",
          )}
        >
          {current ? (
            <p className="min-w-0 text-body wrap-anywhere text-text-secondary">
              Ordering for <span className="font-medium text-text">{current.name}</span>
            </p>
          ) : (
            <p className="text-body font-medium text-text">Which business is this order for?</p>
          )}
          {businesses.length > 1 ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  id={id}
                  variant="secondary"
                  size="lg"
                  className="shrink-0"
                  aria-describedby={problem ? `${id}-error` : undefined}
                >
                  {current ? "Change" : "Choose a business"}
                  {current ? (
                    <span className="sr-only"> the business this order is for</span>
                  ) : null}
                  <ChevronDown aria-hidden strokeWidth={1.5} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align={current ? "end" : "start"}
                className="max-h-96 max-w-80 overflow-y-auto"
              >
                {businesses.map((business) => (
                  <DropdownMenuCheckboxItem
                    key={business.id}
                    checked={business.id === current?.id}
                    disabled={choice.busy}
                    onSelect={() => choice.choose(business.id)}
                    className="py-3 wrap-anywhere"
                  >
                    {business.name}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {problem ? (
          <p id={`${id}-error`} role="alert" className="text-small text-danger">
            {problem}
          </p>
        ) : !current ? (
          <p className="text-small text-text-secondary">
            Prices can differ between businesses. The order stays with the one you choose.
          </p>
        ) : null}
      </div>
      {/* Stays on the page, so screen readers announce what appears in it. */}
      <div role="status">
        {status ? (
          <p
            className={
              updating
                ? "mt-2 text-small text-text-secondary"
                : note?.changed
                  ? "mt-2 rounded-md bg-muted px-4 py-3 text-body text-text"
                  : "sr-only"
            }
          >
            {status}
          </p>
        ) : null}
      </div>
    </div>
  );
}
