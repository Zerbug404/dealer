import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { signInPath } from "@/lib/auth-paths";
import { storePath } from "@/lib/store-path";
import { formatDate } from "@/lib/time";
import { buyingAt } from "@/modules/pricing/buying-as";
import { nextTradeRequestAt } from "@/modules/pricing/rules";
import { chooseBuyingAsAction } from "@/modules/pricing/trade-actions";
import { myTradeAccess, type MyTradeAccess } from "@/modules/pricing/trade-access";
import { loadStore, type StoreSummary } from "@/modules/storefront/queries";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Field } from "@/ui/field";
import { Select } from "@/ui/select";
import { Skeleton } from "@/ui/skeleton";
import { NotInPreview } from "../preview-strip";
import { TradeRequestForm } from "./trade-request-form";

// The buyer's side of trade access (docs/specs/M3-pricing.md): sign in, choose
// the business to buy as, ask for business pricing, and see the answer. No prices here. A store
// that turned requests off (decision 0044) still answers the ones it has.

export const metadata: Metadata = { title: "Business pricing", robots: { index: false } };

function Panel({
  store,
  intro = true,
  children,
}: {
  store: StoreSummary;
  intro?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card className="w-full max-w-2xl">
      <CardBody className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-title-sm font-semibold text-text">Business pricing</h2>
          {intro ? (
            <p className="max-w-prose text-body-lg text-text-secondary">
              Resellers and other businesses can ask {store.name} for their own prices. {store.name}{" "}
              reviews each request.
            </p>
          ) : null}
        </div>
        {children}
      </CardBody>
    </Card>
  );
}

/** For someone without a request here, at a store that turned requests off. */
function NotAsking({ store }: { store: StoreSummary }) {
  return (
    <p className="text-body-lg text-text">
      {store.name} is not taking requests for business pricing now.
    </p>
  );
}

function Status({
  access,
  store,
  now,
  asks,
}: {
  access: MyTradeAccess;
  store: StoreSummary;
  now: Date;
  /** The store takes requests, so an ended buyer may ask again. */
  asks: boolean;
}) {
  // Buyers on DEALER are in Sri Lanka at launch; dates show in its time zone.
  const date = (value: Date) => (
    <span className="whitespace-nowrap">{formatDate(value, "Asia/Colombo")}</span>
  );
  switch (access.status) {
    case "requested":
      return (
        <div className="flex flex-col gap-2">
          <Badge tone="warning" className="self-start">
            Requested
          </Badge>
          <p className="text-body-lg text-text">
            Sent on {date(access.requestedAt)}. {store.name} will review your request.
          </p>
        </div>
      );
    case "approved":
      return (
        <div className="flex flex-col gap-2">
          <Badge tone="brand" className="self-start">
            Approved
          </Badge>
          <p className="text-body-lg text-text">
            {store.name} approved your business
            {access.listLabel ? (
              <>
                {" "}
                for <span className="font-medium">{access.listLabel}</span>
              </>
            ) : null}
            .
          </p>
        </div>
      );
    default: {
      const again = access.decidedAt ? nextTradeRequestAt(access.decidedAt, now) : null;
      return (
        <div className="flex flex-col gap-2">
          <Badge tone={access.status === "declined" ? "danger" : "neutral"} className="self-start">
            {access.status === "declined" ? "Declined" : "Access ended"}
          </Badge>
          <p className="text-body-lg text-text">
            {access.status === "declined"
              ? `${store.name} declined your request`
              : `${store.name} ended your trade access`}
            {access.decidedAt ? <> on {date(access.decidedAt)}</> : null}.
            {!asks ? null : again ? (
              <> You can ask again from {date(again)}.</>
            ) : (
              " You can ask again below."
            )}
          </p>
        </div>
      );
    }
  }
}

async function TradeAccess({ params }: { params: PageProps<"/s/[store]/trade">["params"] }) {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  if (!store) return null;
  const here = storePath(store.slug, "/trade");

  if (store.preview) {
    return (
      <NotInPreview>Buyers can ask for business pricing here once the store is open.</NotInPreview>
    );
  }

  if (store.demo === "master") {
    return <NotInPreview>This is a demo store, so it takes no price requests.</NotInPreview>;
  }

  const asks = store.storefront.askForPricing;
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Panel store={store} intro={asks}>
        {asks ? null : <NotAsking store={store} />}
        <Link
          href={signInPath(here)}
          className={buttonClasses({ size: "lg", className: "sm:self-start" })}
        >
          {asks ? "Sign in to request pricing" : "Sign in to see your prices"}
        </Link>
      </Panel>
    );
  }

  const { candidates, ownStore, buyer } = await buyingAt(user.id, store.id);
  if (candidates.length === 0 && ownStore) {
    return (
      <Panel store={store} intro={asks}>
        <p className="text-body-lg text-text">
          {asks
            ? "This is your store. Buyers from other businesses ask for business pricing here."
            : "This is your store. You turned off requests for business pricing."}
        </p>
      </Panel>
    );
  }
  if (candidates.length === 0 && store.demo && asks) {
    return (
      <Panel store={store}>
        <p className="text-body-lg text-text">
          You are playing a retail customer. Choose “Trade buyer” at the top of the page to ask for
          business pricing as Nila Stores.
        </p>
      </Panel>
    );
  }
  if (candidates.length === 0 && !asks) {
    return (
      <Panel store={store} intro={false}>
        <NotAsking store={store} />
      </Panel>
    );
  }
  if (candidates.length === 0) {
    return (
      <Panel store={store}>
        <p className="text-body-lg text-text">
          Business pricing is for businesses. Add your business to DEALER first, then come back to
          ask.
        </p>
        <Link
          href={`/w/new?next=${encodeURIComponent(here)}`}
          className={buttonClasses({ size: "lg", className: "sm:self-start" })}
        >
          Add your business
        </Link>
      </Panel>
    );
  }

  const access = buyer ? await myTradeAccess(user.id, store.slug, buyer.id) : null;
  const now = new Date();
  // With several businesses and none chosen yet, the only thing to do is to choose one.
  const mayAsk =
    !access ||
    ((access.status === "declined" || access.status === "revoked") &&
      (!access.decidedAt || nextTradeRequestAt(access.decidedAt, now) === null));
  const canAsk = asks && mayAsk;

  return (
    <Panel store={store} intro={canAsk}>
      {candidates.length > 1 || !buyer ? (
        <form
          action={chooseBuyingAsAction}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <input type="hidden" name="store" value={store.slug} />
          <Field id="buying-as" label="Buying as" className="sm:min-w-72">
            <Select name="buyer" size="lg" defaultValue={buyer?.id ?? ""} required>
              {buyer ? null : (
                <option value="" disabled>
                  Choose a business
                </option>
              )}
              {candidates.map((business) => (
                <option key={business.id} value={business.id}>
                  {business.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="secondary" size="lg">
            {buyer ? "Switch business" : "Use this business"}
          </Button>
        </form>
      ) : (
        <p className="text-body text-text-secondary">
          Buying as <span className="font-medium text-text">{buyer.name}</span>
        </p>
      )}
      <div role="status" className="empty:hidden">
        {access ? <Status access={access} store={store} now={now} asks={asks} /> : null}
      </div>
      {!asks && mayAsk && buyer ? <NotAsking store={store} /> : null}
      {canAsk && buyer ? (
        <TradeRequestForm
          slug={store.slug}
          buyerId={buyer.id}
          storeName={store.name}
          hasType={buyer.storeState !== "none"}
        />
      ) : null}
    </Panel>
  );
}

function TradeSkeleton() {
  return (
    <div
      className="flex w-full max-w-2xl flex-col gap-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-touch w-56" />
    </div>
  );
}

export default function TradePage({ params }: PageProps<"/s/[store]/trade">) {
  return (
    <Suspense fallback={<TradeSkeleton />}>
      <TradeAccess params={params} />
    </Suspense>
  );
}
