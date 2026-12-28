"use client";

import { Check, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { storePath } from "@/lib/store-path";
import {
  isFresh,
  linesToCheck,
  readSubmission,
  writeSubmission,
  type Submission,
} from "@/modules/orders/submission-store";
import {
  checkOrderAction,
  placeOrderAction,
  type CheckOrderInput,
  type CheckOrderResult,
  type OrderAnswer,
} from "@/modules/orders/submit-actions";
import { deliveryFee } from "@/modules/orders/rules";
import type { BuyingChoice } from "@/modules/pricing/buying-as";
import type { CartView } from "@/modules/storefront/cart";
import { loadCartAction } from "@/modules/storefront/cart-actions";
import {
  cartSubtotal,
  pricesDiffer,
  quantityChanges,
  type QuantityChange,
} from "@/modules/storefront/cart-store";
import { quantityLabel } from "@/modules/storefront/price-lines";
import { productCountLabel } from "@/modules/storefront/rules";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { TurnstileCheck } from "@/ui/turnstile-check";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { CartSkeleton } from "../cart/cart-view";
import { BuyerChoice, mustChoose, useBuyerChoice, type PriceNote } from "../buyer-choice";
import { CartNotes } from "../cart-notes";
import { useStoreCart } from "../store-cart";

export type CheckoutPrefill = {
  name: string;
  phone: string;
  shopName: string;
  /** Who a signed-in person's order is for: a business of theirs, or themselves without one. */
  buying: BuyingChoice;
};

type Details = {
  name: string;
  phone: string;
  shopName: string;
  method: "pickup" | "delivery";
  address: string;
  note: string;
};
type FieldName = "buyer" | "name" | "phone" | "shopName" | "address" | "note";
type Step = "details" | "review" | "sent";
type Sent = OrderAnswer & {
  /** WhatsApp opened with the message. */
  opened: boolean;
};

const steps = ["Cart", "Details", "Review", "Submit"] as const;

const refusalText: Record<string, string> = {
  changed: "Prices changed since you opened checkout. Check the new total and send again.",
  unavailable: "Something in your order is no longer available. Check your order and send again.",
  unit: "A product is now sold by a different unit. Check the quantities and send again.",
  quantity: "A quantity no longer fits the store's minimum or pack size. Check your order.",
  method: "The store changed how it takes orders. Choose pickup or delivery again.",
  limited: "Too many orders were sent just now. Wait a few minutes and try again.",
  refused: "This store is not taking orders now.",
  buyer: "This order is now for a different buyer. Check your details, then review it again.",
  choose: "Choose which business this order is for, then review it again.",
  "own-store": "You work for this store, so you can’t order from it.",
  invalid: "Check your details and send again.",
  check: "The security check did not pass. Wait for it to finish and send again.",
  "check-unavailable": "Guest orders are not available right now. Try again later.",
};
const sentByAnother =
  "An order was already sent from this browser with a different account. Sign in with that account to see it.";
const notSaved = "Your order was not saved. Send it again.";
const cannotCheck =
  "We can’t check yet. Send again when you are back online. It will not be ordered twice.";

/** How long the server may still be saving an order whose answer was lost. */
const recheckAfter = 2_000;

/** Asks whether a checkout saved its order. No answer counts as not known. */
async function checkOrder(input: CheckOrderInput): Promise<CheckOrderResult> {
  return checkOrderAction(input).catch(() => ({ status: "unknown" }));
}

export function CheckoutFlow({
  slug,
  storeName,
  prefill,
  turnstileSiteKey,
}: {
  slug: string;
  storeName: string;
  prefill: CheckoutPrefill | null;
  /** Set for guests: they pass Cloudflare's check before sending. */
  turnstileSiteKey: string | null;
}) {
  const router = useRouter();
  const { lines, ready, update, storeId } = useStoreCart();
  const choice = useBuyerChoice(slug, prefill?.buying ?? null);
  const buyerId = prefill?.buying.current?.id ?? null;
  const [cart, setCart] = useState<CartView | null>(null);
  // The last prices shown, to tell the buyer when another business has different ones.
  const priced = useRef<CartView | null>(null);
  const [priceNote, setPriceNote] = useState<PriceNote | null>(null);
  // Quantities the store changed in this cart, told to the buyer before they send.
  const [changes, setChanges] = useState<QuantityChange[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<Step>("details");
  const [details, setDetails] = useState<Details>({
    name: prefill?.name ?? "",
    phone: prefill?.phone ?? "",
    shopName: prefill?.shopName ?? "",
    method: "pickup",
    address: "",
    note: "",
  });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  // When the buyer changes under an open checkout, what was filled in for the old one goes;
  // what they typed stays.
  const [filledFrom, setFilledFrom] = useState(prefill);
  if (
    buyerId !== (filledFrom?.buying.current?.id ?? null) ||
    mustChoose(prefill?.buying ?? null) !== mustChoose(filledFrom?.buying ?? null)
  ) {
    setFilledFrom(prefill);
    setDetails((current) => ({
      ...current,
      phone: current.phone === (filledFrom?.phone ?? "") ? (prefill?.phone ?? "") : current.phone,
      shopName:
        current.shopName === (filledFrom?.shopName ?? "")
          ? (prefill?.shopName ?? "")
          : current.shopName,
    }));
    // These fields may just have been filled in, so an earlier problem with them is out of date.
    setErrors((current) => ({
      ...current,
      buyer: undefined,
      phone: undefined,
      shopName: undefined,
    }));
    // The buyer reviewed the order for someone else, so they review it again.
    if (step === "review") {
      setStep("details");
      setProblem(refusalText[mustChoose(prefill?.buying ?? null) ? "choose" : "buyer"]!);
    }
  }
  const [sending, setSending] = useState<"order" | "check" | null>(null);
  // The checkout being sent, until its order is known to be saved (decision 0028).
  const submission = useRef<Submission | null>(null);
  // Whether an earlier visit's checkout has been looked up; nothing shows before that.
  const [looked, setLooked] = useState(false);
  // An order this checkout saved before the buyer changed something, or one that only another
  // account may see. The checkout is kept until the buyer chooses to send a new order.
  const [earlier, setEarlier] = useState<OrderAnswer | "another-account" | null>(null);
  const [checkToken, setCheckToken] = useState<string | null>(null);
  const [checkRound, setCheckRound] = useState(0);
  const [checkNudge, setCheckNudge] = useState(0);
  const [sent, setSent] = useState<Sent | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  // A field to focus after the step changes, instead of the step's heading.
  const focusField = useRef<string | null>(null);
  const started = useRef(false);

  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    const result = await loadCartAction(slug, lines).catch(() => null);
    // A later request has the prices to show, for example another business's.
    if (id !== request.current) return null;
    if (!result?.ok) {
      setLoadFailed(true);
      return null;
    }
    setLoadFailed(false);
    setCart(result.cart);
    setChanges(quantityChanges(lines, result.cart.lines));
    if (result.cart.pricedFor !== buyerId) {
      // Another tab changed the buyer. These prices stay hidden until the page names them.
      router.refresh();
      return null;
    }
    const before = priced.current;
    if (before && before.pricedFor !== result.cart.pricedFor) {
      setPriceNote({ buyerId, changed: pricesDiffer(before.lines, result.cart.lines) });
    }
    priced.current = result.cart;
    return result.cart;
  }, [slug, lines, buyerId, router]);

  const keepSubmission = useCallback(
    (value: Submission | null) => {
      submission.current = value;
      writeSubmission(storeId, value);
    },
    [storeId],
  );
  /** The order is saved: the cart is done and the next order is a new one. */
  const finish = useCallback(
    (order: OrderAnswer, opened: boolean) => {
      keepSubmission(null);
      update(() => []);
      setEarlier(null);
      setSent({ ...order, opened });
      setStep("sent");
    },
    [keepSubmission, update],
  );

  // A checkout sent on an earlier visit whose answer never came: find out before anything else.
  const lookUp = async () => {
    const stored = readSubmission(storeId);
    if (stored) {
      submission.current = stored;
      const result = await checkOrder({
        slug,
        submissionId: stored.id,
        buyingFor: buyerId,
        lines: linesToCheck(stored, lines),
        details: null,
      });
      if (result.status === "saved") {
        // With an empty cart there is nothing left to send as a new order.
        if (result.order.earlier === "changed" && lines.length > 0) setEarlier(result.order);
        else finish(result.order, false);
      } else if (result.status === "used") {
        setEarlier("another-account");
      } else if (result.status === "unknown") {
        setProblem(cannotCheck);
      }
    }
    setLooked(true);
  };
  const lookedUp = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      if (lookedUp.current) return;
      lookedUp.current = true;
      void lookUp();
    }, 0);
    return () => window.clearTimeout(timer);
    // Once, with the cart as it was when checkout opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const key = JSON.stringify(lines);
  useEffect(() => {
    if (!ready || lines.length === 0 || sent) return;
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
    // `key` stands for the lines. `prefill` is new whenever the server rendered the page again,
    // for example for another buyer, who has other prices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, prefill]);

  // Counts that checkout opened, once, for the store's analytics. Nothing personal.
  useEffect(() => {
    if (started.current || typeof navigator.sendBeacon !== "function") return;
    started.current = true;
    navigator.sendBeacon(
      storePath(slug, "/events"),
      new Blob([JSON.stringify({ event: "checkout_started" })], { type: "application/json" }),
    );
  }, [slug]);

  // Each step starts at its heading, for keyboard and screen reader users.
  useEffect(() => {
    const field = focusField.current ? document.getElementById(focusField.current) : null;
    focusField.current = null;
    (field ?? heading.current)?.focus();
  }, [step]);

  const shown = cart !== null;
  // A refusal or an earlier order shows above the form; bring it into view where the buyer is.
  useEffect(() => {
    if (!looked || !shown || (!problem && !earlier)) return;
    alert.current?.focus();
    alert.current?.scrollIntoView({ block: "center" });
  }, [looked, shown, problem, earlier]);

  if (sent) {
    return (
      <SentView
        sent={sent}
        slug={slug}
        storeName={storeName}
        ownPurchase={prefill !== null && prefill.buying.businesses.length === 0}
        heading={heading}
      />
    );
  }
  // First in both views below, so it stays on the page and its notes are announced.
  const notes = <CartNotes removed={cart?.unavailable.length ?? 0} changes={changes} />;
  if (!ready || !looked || (!cart && !loadFailed && lines.length > 0)) {
    return (
      <div className="flex flex-col gap-6">
        {notes}
        <CartSkeleton />
      </div>
    );
  }
  if (lines.length === 0) {
    const notice = problem ?? (earlier === "another-account" ? sentByAnother : null);
    return (
      <Card>
        <CardBody>
          {notice ? (
            <p role="alert" className="rounded-md bg-warning-bg px-4 py-3 text-body text-text">
              {notice}
            </p>
          ) : null}
          <EmptyState
            icon={ShoppingCart}
            title="Your cart is empty"
            description={`Add products from ${storeName} before checking out.`}
            action={
              <Link href={storePath(slug, "/products")} className={buttonClasses({ size: "lg" })}>
                Browse products
              </Link>
            }
          />
        </CardBody>
      </Card>
    );
  }
  if (loadFailed || !cart) {
    return (
      <Card>
        <CardBody className="flex flex-col items-start gap-3">
          <p role="alert" className="text-body-lg text-text">
            Checkout could not be loaded.
          </p>
          <Button variant="secondary" size="lg" onClick={() => void refresh()}>
            Try again
          </Button>
        </CardBody>
      </Card>
    );
  }

  // Pickup is the default; a store without pickup takes delivery orders only.
  const method: Details["method"] = cart.checkout.pickup ? details.method : "delivery";
  const order = { ...details, method };
  const subtotal = cartSubtotal(cart.lines);
  const fee =
    method === "delivery"
      ? deliveryFee(subtotal, {
          fee: cart.checkout.deliveryFee,
          freeOver: cart.checkout.freeDeliveryOver,
        })
      : 0;
  const total = subtotal + fee;
  // Never the prices of a buyer other than the one named on the page.
  const pricesReady = !choice.busy && cart.pricedFor === buyerId;
  const set = (field: keyof Details, value: string) => {
    setDetails((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const toReview = (): boolean => {
    if (!pricesReady) return false;
    const found: Partial<Record<FieldName, string>> = {};
    if (mustChoose(prefill?.buying ?? null)) {
      found.buyer = "Choose which business this order is for.";
    }
    if (!details.name.trim()) found.name = "Enter your name.";
    if (details.phone.replace(/\D/g, "").length < 9) {
      found.phone = "Enter a WhatsApp number, for example 077 123 4567.";
    }
    if (method === "delivery" && !details.address.trim()) {
      found.address = "Enter the delivery address.";
    }
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`checkout-${first}`)?.focus();
      return false;
    }
    setProblem(null);
    setStep("review");
    return true;
  };

  const send = async () => {
    if (sending || !pricesReady) return;
    if (turnstileSiteKey && !checkToken) {
      // The line under the check says what to do; the page scrolls to it.
      setCheckNudge((nudge) => nudge + 1);
      return;
    }
    setSending("order");
    setProblem(null);
    setEarlier(null);
    // Opened now, while the tap still counts, so the browser does not block it.
    const whatsapp = window.open("", "_blank");
    if (whatsapp) {
      whatsapp.opener = null;
      whatsapp.document.title = "Saving your order";
    }
    const items = cart.lines.map(({ variantId, quantity, unit }) => ({
      variantId,
      quantity,
      unit,
    }));
    // The same id until an order is known to be saved, so a repeat finds the first order.
    const now = Date.now();
    const current = submission.current ?? readSubmission(storeId);
    const { id, at } =
      current && isFresh(current, now) ? current : { id: crypto.randomUUID(), at: now };
    keepSubmission({ id, at, cart: lines, sent: items });
    const checkout = {
      slug,
      submissionId: id,
      lines: items,
      details: order,
      buyingFor: buyerId,
    };
    const result = await placeOrderAction({
      ...checkout,
      expectedTotal: total,
      turnstileToken: checkToken ?? undefined,
    }).catch(() => null);
    let answer: OrderAnswer | null = result?.ok ? result : null;
    let lost: CheckOrderResult["status"] | null = null;
    if (!result) {
      // The answer was lost, not always the order.
      setSending("check");
      let check = await checkOrder(checkout);
      if (check.status === "none") {
        await new Promise((resolve) => window.setTimeout(resolve, recheckAfter));
        check = await checkOrder(checkout);
      }
      lost = check.status;
      if (check.status === "saved") answer = check.order;
    }
    setSending(null);
    // A token is good for one order: ask for a fresh one whatever happened.
    if (turnstileSiteKey) setCheckRound((round) => round + 1);
    if (answer && answer.earlier !== "changed") {
      const opened = Boolean(whatsapp && answer.whatsappUrl);
      if (whatsapp && answer.whatsappUrl) whatsapp.location.href = answer.whatsappUrl;
      else whatsapp?.close();
      finish(answer, opened);
      return;
    }
    whatsapp?.close();
    if (answer) {
      setEarlier(answer);
      return;
    }
    if (lost === "used" || (result && !result.ok && result.reason === "used")) {
      setEarlier("another-account");
      return;
    }
    if (!result || result.ok) {
      setProblem(lost === "none" ? notSaved : cannotCheck);
      return;
    }
    if (result.reason === "invalid" && result.field) {
      setErrors({ [result.field]: result.message ?? "Check this field." });
      focusField.current = `checkout-${result.field}`;
      if (step === "details") document.getElementById(focusField.current)?.focus();
      setStep("details");
      return;
    }
    setProblem(refusalText[result.reason] ?? refusalText.invalid!);
    if (["changed", "unavailable", "unit", "quantity"].includes(result.reason)) await refresh();
    if (result.reason === "buyer" || result.reason === "choose") {
      // Shows who the order is for now.
      router.refresh();
      setStep("details");
    }
    if (result.reason === "method") {
      focusField.current = "checkout-method-0";
      setStep("details");
    }
  };

  // The buyer has seen the earlier order and wants this one too.
  const sendAsNew = () => {
    // Details that need fixing keep the notice, and with it the way to the earlier order.
    if (step === "details" && !toReview()) return;
    keepSubmission(null);
    setEarlier(null);
    if (step === "review") void send();
  };

  const action = !pricesReady ? (
    <Skeleton className="h-touch w-full rounded-md" />
  ) : step === "details" ? (
    <Button size="lg" className="w-full" onClick={() => toReview()}>
      Review order
    </Button>
  ) : (
    <div className="flex flex-col gap-2 pb-4 sm:pb-0">
      <Button
        size="lg"
        className="w-full aria-disabled:opacity-50"
        onClick={() => void send()}
        aria-disabled={sending !== null}
      >
        <WhatsAppMark />
        {sending === "order"
          ? "Sending"
          : sending === "check"
            ? "Checking your order"
            : "Send order on WhatsApp"}
      </Button>
      <p className="text-small text-text-secondary">
        Your order is saved in DEALER before WhatsApp opens.
      </p>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {notes}
      <Stepper current={step === "details" ? 1 : 2} slug={slug} />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {problem ? (
            <div
              ref={alert}
              tabIndex={-1}
              role="alert"
              className="rounded-md bg-danger-bg px-4 py-3 text-body text-text outline-none"
            >
              {problem}
            </div>
          ) : earlier ? (
            <div
              ref={alert}
              tabIndex={-1}
              role="alert"
              className="flex flex-col gap-3 rounded-md bg-warning-bg px-4 py-3 text-body text-text outline-none"
            >
              {earlier === "another-account" ? (
                <p>{sentByAnother}</p>
              ) : (
                <p>
                  Order <span className="font-mono">{earlier.number}</span> was already saved before
                  your changes.
                </p>
              )}
              <div className="flex flex-col gap-3 sm:flex-row">
                {earlier === "another-account" || !earlier.link ? null : (
                  <a
                    href={earlier.link}
                    className={buttonClasses({ variant: "secondary", size: "lg" })}
                  >
                    View order
                  </a>
                )}
                <Button variant="secondary" size="lg" onClick={sendAsNew}>
                  Send as a new order
                </Button>
              </div>
            </div>
          ) : null}
          {step === "details" ? (
            <Card>
              <CardBody className="flex flex-col gap-5">
                <h3
                  ref={heading}
                  tabIndex={-1}
                  className="text-title-sm font-semibold text-text outline-none"
                >
                  Your details
                </h3>
                {prefill ? (
                  <BuyerChoice
                    id="checkout-buyer"
                    buying={prefill.buying}
                    choice={{
                      ...choice,
                      choose: (buyer) => {
                        setProblem(null);
                        choice.choose(buyer);
                      },
                    }}
                    error={errors.buyer}
                    updating={!pricesReady}
                    priceNote={priceNote}
                  />
                ) : null}
                <Field id="checkout-name" label="Full name" error={errors.name}>
                  <Input
                    value={details.name}
                    onChange={(event) => set("name", event.target.value)}
                    autoComplete="name"
                    maxLength={120}
                    className="sm:h-touch"
                  />
                </Field>
                <Field
                  id="checkout-phone"
                  label="WhatsApp number"
                  hint={`${storeName} replies on this number.`}
                  error={errors.phone}
                >
                  <Input
                    value={details.phone}
                    onChange={(event) => set("phone", event.target.value)}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={30}
                    className="sm:h-touch"
                  />
                </Field>
                <Field id="checkout-shopName" label="Shop name (optional)" error={errors.shopName}>
                  <Input
                    value={details.shopName}
                    onChange={(event) => set("shopName", event.target.value)}
                    autoComplete="organization"
                    maxLength={120}
                    className="sm:h-touch"
                  />
                </Field>
                <MethodChoice
                  cart={cart}
                  storeName={storeName}
                  method={method}
                  onChange={(method) => set("method", method)}
                />
                {method === "delivery" ? (
                  <Field id="checkout-address" label="Delivery address" error={errors.address}>
                    <Textarea
                      value={details.address}
                      onChange={(event) => set("address", event.target.value)}
                      autoComplete="street-address"
                      rows={3}
                      maxLength={500}
                    />
                  </Field>
                ) : null}
                <Field id="checkout-note" label="Note for the store (optional)" error={errors.note}>
                  <Textarea
                    value={details.note}
                    onChange={(event) => set("note", event.target.value)}
                    rows={3}
                    maxLength={500}
                  />
                </Field>
              </CardBody>
            </Card>
          ) : !pricesReady ? (
            <CartSkeleton />
          ) : (
            <Review
              cart={cart}
              details={order}
              buyer={prefill ? (prefill.buying.current?.name ?? "yourself") : null}
              storeName={storeName}
              heading={heading}
              onEdit={() => setStep("details")}
            />
          )}
          {step === "review" && turnstileSiteKey ? (
            <TurnstileCheck
              siteKey={turnstileSiteKey}
              action="checkout"
              round={checkRound}
              nudge={checkNudge}
              onToken={setCheckToken}
            />
          ) : null}
        </div>
        <Totals
          cart={cart}
          subtotal={subtotal}
          fee={fee}
          total={total}
          ready={pricesReady}
          method={method}
          action={<div className="hidden sm:block">{action}</div>}
        />
      </div>
      {/* On phones the action stays in reach at the bottom, above the footer. */}
      <div
        data-bottom-bar
        className="sticky bottom-0 z-20 -mx-4 flex flex-col gap-3 border-t border-border bg-surface px-4 pt-4 pb-safe-bottom sm:hidden"
      >
        <div
          aria-hidden
          className="flex justify-between text-body-lg font-semibold text-text tabular-nums"
        >
          <span>Total</span>
          {pricesReady ? <span>{formatMoney(total)}</span> : <Skeleton className="h-6 w-24" />}
        </div>
        {action}
      </div>
    </div>
  );
}

function Stepper({ current, slug }: { current: number; slug: string }) {
  return (
    <ol
      aria-label="Checkout steps"
      className="grid grid-cols-4 gap-2 text-small sm:flex sm:items-center sm:gap-4 sm:text-body"
    >
      {steps.map((label, index) => {
        const done = index < current;
        const here = index === current;
        const marker = (
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-full text-small font-medium tabular-nums",
              done || here ? "bg-accent text-text-on-brand" : "bg-muted text-text-secondary",
            )}
            aria-hidden
          >
            {done ? <Check className="size-4" strokeWidth={2} /> : index + 1}
          </span>
        );
        return (
          <li
            key={label}
            aria-current={here ? "step" : undefined}
            className={cn(
              "flex flex-col items-center gap-1 text-center sm:flex-row sm:gap-2",
              here ? "font-medium text-text" : "text-text-secondary",
            )}
          >
            {index === 0 ? (
              <Link
                href={storePath(slug, "/cart")}
                className="inline-flex min-h-touch flex-col items-center gap-1 underline-offset-4 hover:underline sm:flex-row sm:gap-2"
              >
                {marker}
                {label}
                <span className="sr-only"> (done, edit cart)</span>
              </Link>
            ) : (
              <>
                {marker}
                {label}
                {done ? <span className="sr-only"> (done)</span> : null}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function MethodChoice({
  cart,
  storeName,
  method,
  onChange,
}: {
  cart: CartView;
  storeName: string;
  method: Details["method"];
  onChange: (method: Details["method"]) => void;
}) {
  const { checkout } = cart;
  const options = [
    checkout.pickup
      ? { value: "pickup" as const, label: "Pickup", text: `Collect from ${storeName}.` }
      : null,
    checkout.delivery
      ? {
          value: "delivery" as const,
          label: "Delivery",
          text:
            checkout.deliveryFee === 0
              ? "Free delivery."
              : checkout.freeDeliveryOver === null
                ? `${formatMoney(checkout.deliveryFee)} delivery fee.`
                : `${formatMoney(checkout.deliveryFee)} delivery fee, free from ${formatMoney(checkout.freeDeliveryOver)}.`,
        }
      : null,
  ].filter((option) => option !== null);
  if (options.length === 1) {
    const only = options[0]!;
    return (
      <div className="flex flex-col gap-1">
        <p className="text-body font-medium text-text">{only.label}</p>
        <p className="text-small text-text-secondary">{only.text}</p>
      </div>
    );
  }
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-body font-medium text-text">Pickup or delivery</legend>
      {options.map((option, index) => (
        <label
          key={option.value}
          className="flex min-h-touch cursor-pointer items-start gap-3 py-2"
        >
          <input
            type="radio"
            id={`checkout-method-${index}`}
            name="checkout-method"
            value={option.value}
            checked={method === option.value}
            onChange={() => onChange(option.value)}
            className="mt-0.5 size-5 shrink-0 cursor-pointer accent-accent"
          />
          <span className="flex flex-col">
            <span className="text-body-lg text-text sm:text-body">{option.label}</span>
            <span className="text-small text-text-secondary">{option.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Review({
  cart,
  details,
  buyer,
  storeName,
  heading,
  onEdit,
}: {
  cart: CartView;
  details: Details;
  /** Who a signed-in person's order is for; null for a guest. */
  buyer: string | null;
  storeName: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
}) {
  return (
    <Card>
      <CardBody className="flex flex-col gap-5">
        <h3
          ref={heading}
          tabIndex={-1}
          className="text-title-sm font-semibold text-text outline-none"
        >
          Review your order
        </h3>
        <p className="text-body text-text-secondary">
          This is sent to {storeName} as an order request on WhatsApp.
        </p>
        <ul className="flex flex-col divide-y divide-border">
          {cart.lines.map((line) => (
            <li
              key={line.variantId}
              className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 flex-col">
                <span className="text-body-lg text-text sm:text-body">{line.productName}</span>
                {line.variantLabel ? (
                  <span className="text-small text-text-secondary">{line.variantLabel}</span>
                ) : null}
                <span className="text-small text-text-secondary tabular-nums">
                  {quantityLabel(line, line.quantity)} × {formatMoney(line.unitPrice)}
                </span>
              </div>
              <span className="text-body-lg font-medium text-text tabular-nums sm:text-body">
                {formatMoney(line.lineTotal)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-4">
            <h4 className="text-body font-semibold text-text">Your details</h4>
            <Button variant="ghost" size="lg" className="-mr-5" onClick={onEdit}>
              Edit details
            </Button>
          </div>
          {buyer ? (
            <p className="text-body wrap-anywhere text-text-secondary">
              Ordering for <span className="font-medium text-text">{buyer}</span>
            </p>
          ) : null}
          <dl className="flex flex-col gap-2 text-body">
            <Detail term="Name">{details.name}</Detail>
            <Detail term="WhatsApp">{details.phone}</Detail>
            {details.shopName ? <Detail term="Shop">{details.shopName}</Detail> : null}
            <Detail term={details.method === "delivery" ? "Deliver to" : "Pickup"}>
              {details.method === "delivery" ? details.address : `From ${storeName}`}
            </Detail>
            {details.note ? <Detail term="Note">{details.note}</Detail> : null}
          </dl>
        </div>
      </CardBody>
    </Card>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:gap-4">
      <dt className="shrink-0 text-text-secondary sm:w-28">{term}</dt>
      <dd className="whitespace-pre-line text-text">{children}</dd>
    </div>
  );
}

function Totals({
  cart,
  subtotal,
  fee,
  total,
  ready,
  method,
  action,
}: {
  cart: CartView;
  subtotal: number;
  fee: number;
  total: number;
  /** False while another buyer's prices are being loaded: no amount is shown. */
  ready: boolean;
  method: Details["method"];
  /** The step's one primary action: fixed to the bottom on phones. */
  action: React.ReactNode;
}) {
  const waiting = <Skeleton className="h-5 w-20" />;
  return (
    <section
      aria-labelledby="checkout-summary"
      className="flex flex-col gap-4 rounded-lg border border-border bg-accent-tint p-4 sm:p-5 lg:sticky lg:top-22"
    >
      <h3 id="checkout-summary" className="text-title-sm font-semibold text-text">
        Order summary
      </h3>
      {ready && cart.label ? (
        <Badge tone="neutral" className="self-start">
          {cart.label}
        </Badge>
      ) : null}
      <dl className="flex flex-col gap-2 text-body tabular-nums">
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">Subtotal ({productCountLabel(cart.lines.length)})</dt>
          <dd className="text-text">{ready ? formatMoney(subtotal) : waiting}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">{method === "delivery" ? "Delivery" : "Pickup"}</dt>
          <dd className="text-text">{!ready ? waiting : fee === 0 ? "Free" : formatMoney(fee)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-border-strong pt-2">
          <dt className="font-semibold text-text">Total</dt>
          <dd aria-live="polite" className="font-semibold text-text">
            {ready ? formatMoney(total) : waiting}
          </dd>
        </div>
      </dl>
      {action}
    </section>
  );
}

function SentView({
  sent,
  slug,
  storeName,
  ownPurchase,
  heading,
}: {
  sent: Sent;
  slug: string;
  storeName: string;
  /** Ordered by a signed-in person for themselves, so it is in Your purchases. */
  ownPurchase: boolean;
  heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Stepper current={3} slug={slug} />
      <Card>
        <CardBody className="flex flex-col items-start gap-4">
          <h3
            ref={heading}
            tabIndex={-1}
            className="text-title-sm font-semibold text-text outline-none"
          >
            Order <span className="font-mono">{sent.number}</span> is saved
          </h3>
          <p className="max-w-prose text-body-lg text-text">
            {!sent.link
              ? `${storeName} has your order. Ask ${storeName} for its new link to see it here.`
              : !sent.whatsappUrl
                ? `${storeName} sees your order in DEALER and confirms it there. The order page shows its status.`
                : sent.opened
                  ? `Send the message in WhatsApp so ${storeName} sees your order. ${storeName} confirms it there, and the order page shows its status.`
                  : `WhatsApp did not open. Open it to send the order to ${storeName}. The order page shows its status.`}
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {sent.whatsappUrl ? (
              <a
                href={sent.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ size: "lg" })}
              >
                <WhatsAppMark />
                {sent.opened ? "Open WhatsApp again" : "Open WhatsApp"}
              </a>
            ) : null}
            {sent.link ? (
              <a href={sent.link} className={buttonClasses({ variant: "secondary", size: "lg" })}>
                View order
              </a>
            ) : null}
          </div>
          {ownPurchase ? (
            <Link
              href="/account/purchases"
              className="inline-flex min-h-touch items-center text-body font-medium text-accent underline-offset-4 hover:underline"
            >
              See all your purchases
            </Link>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
