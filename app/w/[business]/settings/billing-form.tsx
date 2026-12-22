"use client";

import { useState, useTransition } from "react";
import { formatPercentOff } from "@/modules/pricing/rules";
import {
  maxFooterLength,
  maxVatNumberLength,
  type BillingSettings,
} from "@/modules/billing/billing-settings";
import {
  saveBillingSettingsAction,
  type BillingSettingsField,
} from "@/modules/billing/settings-actions";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { useToast } from "@/ui/toast";

type Props = { slug: string; initial: BillingSettings };

/** "18 %" -> "18" for the rate input. */
function percent(rateBp: number) {
  return formatPercentOff(rateBp).replace(/\s*%$/, "");
}

/** What bills are called, VAT and the footer note, saved together. Owners. */
export function BillingForm({ slug, initial }: Props) {
  const [label, setLabel] = useState(initial.invoiceLabel);
  const [vatEnabled, setVatEnabled] = useState(initial.vat.enabled);
  const [vatRate, setVatRate] = useState(percent(initial.vat.rateBp));
  const [vatNumber, setVatNumber] = useState(initial.vat.number ?? "");
  const [footer, setFooter] = useState(initial.footer ?? "");
  const [error, setError] = useState<{ message: string; field?: BillingSettingsField } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const fieldError = (field: BillingSettingsField) =>
    error?.field === field ? error.message : undefined;
  /** Editing a field hides the error that was about it. */
  const edited = (field: BillingSettingsField) => {
    if (error?.field === field) setError(null);
  };

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveBillingSettingsAction(slug, {
        invoiceLabel: label,
        vatEnabled,
        vatRate,
        vatNumber,
        footer,
      }).catch(() => null);
      if (result?.ok) {
        toast({ tone: "success", title: "Billing saved" });
        return;
      }
      const failed = result && !result.ok ? result : null;
      setError({
        message: failed?.error ?? "The billing settings were not saved. Try again.",
        field: failed?.field,
      });
      if (failed?.field) {
        requestAnimationFrame(() => document.getElementById(`billing-${failed.field}`)?.focus());
      }
    });
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field
        id="billing-invoiceLabel"
        label="Document name"
        hint="What your bills are called on screen, on PDFs and in messages."
        className="max-w-xs"
      >
        <Select
          value={label}
          onChange={(event) => setLabel(event.target.value === "invoice" ? "invoice" : "bill")}
        >
          <option value="bill">Bill</option>
          <option value="invoice">Invoice</option>
        </Select>
      </Field>

      <div className="flex flex-col gap-4">
        <Checkbox
          id="billing-vatEnabled"
          label="Add VAT"
          description="VAT is added on top of the order total on every new bill."
          checked={vatEnabled}
          onChange={(event) => setVatEnabled(event.target.checked)}
        />
        {vatEnabled ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="billing-vatRate"
              label="VAT rate (%)"
              hint="Usually 18."
              error={fieldError("vatRate")}
            >
              <Input
                value={vatRate}
                onChange={(event) => {
                  setVatRate(event.target.value);
                  edited("vatRate");
                }}
                inputMode="decimal"
                autoComplete="off"
                maxLength={8}
              />
            </Field>
            <Field
              id="billing-vatNumber"
              label="VAT registration number"
              hint="Printed on every bill."
              error={fieldError("vatNumber")}
            >
              <Input
                value={vatNumber}
                onChange={(event) => {
                  setVatNumber(event.target.value);
                  edited("vatNumber");
                }}
                maxLength={maxVatNumberLength}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          </div>
        ) : null}
      </div>

      <Field
        id="billing-footer"
        label="Note at the end of every bill (optional)"
        hint={`Bank details or terms. ${footer.length} of ${maxFooterLength} characters.`}
        error={
          fieldError("footer") &&
          `${fieldError("footer")} ${footer.length} of ${maxFooterLength} characters.`
        }
      >
        <Textarea
          value={footer}
          onChange={(event) => {
            setFooter(event.target.value);
            edited("footer");
          }}
          rows={4}
          maxLength={maxFooterLength}
        />
      </Field>

      <p className="text-small text-text-secondary">
        Changes apply to new bills only. Bills already issued keep what they were issued with.
      </p>

      {error && !error.field ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
        {/* The page's primary action is "Save details"; this one is secondary (ui.md rule 3). */}
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving" : "Save billing"}
        </Button>
      </div>
    </form>
  );
}
