import { ExternalLink } from "lucide-react";
import { storePath } from "@/lib/store-path";
import { formatDateTime } from "@/lib/time";
import type { StoreOpening } from "@/modules/accounts/store-opening";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { AskToOpen } from "./ask-to-open";

const states: Record<
  "closed" | "waiting" | "declined",
  { title: string; badge: string; tone: BadgeTone; text: string }
> = {
  closed: {
    title: "Your store is not open yet",
    badge: "Closed",
    tone: "neutral",
    text: "Only your team can see it. Add your products and WhatsApp number, look at the preview, then ask DEALER to open it.",
  },
  waiting: {
    title: "DEALER is checking your store",
    badge: "Waiting",
    tone: "warning",
    text: "Only your team can see it until then. You can keep working on it, and the owners get an email with the answer.",
  },
  declined: {
    title: "Your store was not opened yet",
    badge: "Declined",
    tone: "danger",
    text: "Read the message, make the changes, then ask again.",
  },
};

/** Where the store stands with DEALER, until buyers can see it (decision 0032). */
export function StoreOpeningCard({
  slug,
  timeZone,
  owner,
  opening,
}: {
  slug: string;
  timeZone: string;
  owner: boolean;
  opening: StoreOpening;
}) {
  const { state, message, requestedAt } = opening;
  if (state === "open" || state === "none") return null;
  // DEALER closes an open store with a message; a new one has none.
  const closedByDealer = state === "closed" && message !== null;
  const words = closedByDealer
    ? {
        ...states.closed,
        title: "DEALER closed your store",
        text: "Buyers cannot see it for now. Your orders and bills keep working. Read the message, then ask to open it again.",
      }
    : states[state];
  return (
    <Card id="store-opening" tabIndex={-1} className="max-w-2xl scroll-mt-24">
      <CardHeader
        title={words.title}
        description={words.text}
        action={<Badge tone={words.tone}>{words.badge}</Badge>}
      />
      <CardBody className="flex flex-col gap-4">
        {message ? (
          <p className="max-w-prose rounded-md bg-muted px-4 py-3 text-body break-words whitespace-pre-line text-text">
            {message}
          </p>
        ) : null}
        {state === "waiting" && requestedAt ? (
          <p className="text-small text-text-secondary tabular-nums">
            Asked on {formatDateTime(requestedAt, timeZone)}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          {owner && state !== "waiting" ? <AskToOpen slug={slug} /> : null}
          <a
            href={storePath(slug)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses({ variant: "secondary" })}
          >
            <ExternalLink aria-hidden strokeWidth={1.5} />
            Preview store
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
        {!owner && state !== "waiting" ? (
          <p className="text-small text-text-secondary">Only an owner can ask to open the store.</p>
        ) : null}
      </CardBody>
    </Card>
  );
}
