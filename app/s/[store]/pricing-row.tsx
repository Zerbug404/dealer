import { Check, Tags } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import type { PricingOffer } from "@/modules/storefront/rules";

/**
 * One slim row about business pricing, under a price or above a list: an invitation to ask, or
 * a request that waits for an answer. Approved buyers see their own price instead, and a store
 * that turned the invitation off shows nothing (decision 0044). It never names a price list.
 */
export function PricingRow({
  slug,
  offer,
  invitation = "Business pricing available",
  className,
}: {
  slug: string;
  offer: PricingOffer | null;
  /** What the row says before the link that asks. */
  invitation?: string;
  className?: string;
}) {
  if (offer !== "invite" && offer !== "requested") return null;
  const waiting = offer === "requested";
  const Icon = waiting ? Check : Tags;
  return (
    <p
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 border-y border-border text-body text-text sm:justify-start sm:border-y-0",
        className,
      )}
    >
      <span className="flex items-center gap-2">
        <Icon aria-hidden className="size-5 shrink-0 text-accent" strokeWidth={1.5} />
        {waiting ? "Pricing requested" : invitation}
      </span>
      <Link
        href={storePath(slug, "/trade")}
        className="inline-flex min-h-touch items-center font-medium text-accent underline-offset-4 hover:underline"
      >
        {waiting ? "View request" : "Request pricing"}
      </Link>
    </p>
  );
}
