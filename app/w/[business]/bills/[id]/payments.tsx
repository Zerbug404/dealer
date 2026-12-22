"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { formatBillMoney } from "@/lib/money";
import {
  maxReferenceLength,
  maxVoidReasonLength,
  paymentMethodLabels,
} from "@/modules/billing/payment-input";
import {
  recordPaymentAction,
  voidPaymentAction,
  type PaymentField,
} from "@/modules/billing/payment-actions";
import { paymentMethods, type PaymentMethod } from "@/modules/billing/schema";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";

export type ShownPayment = {
  id: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  reference: string | null;
  recordedBy: string;
  voided: { by: string; reason: string } | null;
};

type Props = {
  slug: string;
  billId: string;
  currency: string;
  balance: number;
  /** Today in the business's time zone, "2026-12-22". */
  today: string;
  /** "20 Dec 2026" for each payment's date. */
  dates: Record<string, string>;
  payments: ShownPayment[];
  /** A void bill takes no payments. */
  open: boolean;
};

/** Rupees for an input, without separators: 470820 -> "4708.20". */
function rupees(cents: number) {
  const rest = cents % 100;
  return rest === 0
    ? String(cents / 100)
    : `${Math.floor(cents / 100)}.${String(rest).padStart(2, "0")}`;
}

function RecordPayment({
  slug,
  billId,
  balance,
  today,
  currency,
}: Pick<Props, "slug" | "billId" | "balance" | "today" | "currency">) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const amountRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(rupees(balance));
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<{ message: string; field?: PaymentField } | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldError = (field: PaymentField) => (error?.field === field ? error.message : undefined);

  const reset = () => {
    setAmount(rupees(balance));
    setMethod("cash");
    setPaidOn(today);
    setReference("");
    setError(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await recordPaymentAction(slug, {
        billId,
        amount,
        method,
        paidOn,
        reference,
      }).catch(() => null);
      if (result?.ok) {
        toast({ tone: "success", title: "Payment recorded" });
        setOpen(false);
        router.refresh();
        return;
      }
      const failed = result && !result.ok ? result : null;
      setError({
        message: failed?.error ?? "The payment was not saved. Try again.",
        field: failed?.field,
      });
      if (failed?.field) {
        requestAnimationFrame(() => document.getElementById(`${formId}-${failed.field}`)?.focus());
      }
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) reset();
        setOpen(next);
      }}
    >
      <Button variant="secondary" onClick={() => (reset(), setOpen(true))}>
        Record payment
      </Button>
      <DialogContent
        title="Record payment"
        description={`Balance ${formatBillMoney(balance, currency)}`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          amountRef.current?.select();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} disabled={pending}>
              {pending ? "Saving" : "Record payment"}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              id={`${formId}-amount`}
              label={`Amount (${currency})`}
              error={fieldError("amount")}
            >
              <Input
                ref={amountRef}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
              />
            </Field>
            <Field id={`${formId}-paidOn`} label="Date paid" error={fieldError("paidOn")}>
              <Input
                type="date"
                value={paidOn}
                max={today}
                onChange={(event) => setPaidOn(event.target.value)}
              />
            </Field>
          </div>
          <Field id={`${formId}-method`} label="Method" error={fieldError("method")}>
            <Select
              value={method}
              onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            >
              {paymentMethods.map((item) => (
                <option key={item} value={item}>
                  {paymentMethodLabels[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id={`${formId}-reference`}
            label="Reference (optional)"
            hint="A receipt, cheque or transfer number."
            error={fieldError("reference")}
          >
            <Input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={maxReferenceLength}
              autoComplete="off"
            />
          </Field>
          {error && !error.field ? (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
              {error.message}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VoidPayment({
  slug,
  payment,
  label,
}: {
  slug: string;
  payment: ShownPayment;
  label: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await voidPaymentAction(slug, { paymentId: payment.id, reason }).catch(
        () => null,
      );
      if (result?.ok) {
        toast({ tone: "success", title: "Payment voided" });
        setOpen(false);
        router.refresh();
        return;
      }
      setError(result && !result.ok ? result.error : "The payment was not saved. Try again.");
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setReason("");
        setError(null);
        setOpen(next);
      }}
    >
      <Button
        variant="ghost"
        className="-mr-3"
        onClick={() => setOpen(true)}
        aria-label={`Void ${label}`}
      >
        Void
      </Button>
      <DialogContent
        title="Void payment"
        description={`${label}. It stays listed, struck through, and no longer counts.`}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Keep payment
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} variant="danger" disabled={pending}>
              {pending ? "Voiding" : "Void payment"}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate>
          <Field id={`${formId}-reason`} label="Why is it void?" error={error ?? undefined}>
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              maxLength={maxVoidReasonLength}
              autoFocus
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The bill's payments, voided ones struck through, with Record payment. */
export function Payments({ slug, billId, currency, balance, today, dates, payments, open }: Props) {
  return (
    <Card className="max-w-4xl print:hidden">
      <CardHeader
        title="Payments"
        description={
          payments.length === 0 ? (
            "No payments recorded yet."
          ) : (
            <>
              Balance{" "}
              <span className="whitespace-nowrap">{formatBillMoney(balance, currency)}</span>
            </>
          )
        }
        action={
          open && balance > 0 ? (
            <RecordPayment
              slug={slug}
              billId={billId}
              balance={balance}
              today={today}
              currency={currency}
            />
          ) : null
        }
      />
      <CardBody className={payments.length > 0 ? "pt-2" : "pt-0"}>
        {payments.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border">
            {payments.map((payment) => {
              const label = `${formatBillMoney(payment.amount, currency)} ${paymentMethodLabels[payment.method].toLowerCase()} on ${dates[payment.paidOn]}`;
              return (
                <li key={payment.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p
                      className={cn(
                        "text-body font-medium text-text tabular-nums",
                        payment.voided && "text-text-secondary line-through",
                      )}
                    >
                      {formatBillMoney(payment.amount, currency)}
                      {payment.voided ? <span className="sr-only"> (void)</span> : null}
                    </p>
                    <p className="text-small text-text-secondary">
                      {[
                        paymentMethodLabels[payment.method],
                        dates[payment.paidOn],
                        payment.reference,
                        `by ${payment.recordedBy}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {payment.voided ? (
                      <p className="text-small text-text-secondary">
                        Voided by {payment.voided.by}: {payment.voided.reason}
                      </p>
                    ) : null}
                  </div>
                  {payment.voided ? null : (
                    <VoidPayment slug={slug} payment={payment} label={label} />
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </CardBody>
    </Card>
  );
}
