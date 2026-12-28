"use client";

import { useState, useTransition } from "react";
import {
  saveCheckoutSettingsAction,
  type CheckoutSettingsResult,
} from "@/modules/orders/checkout-actions";
import type { CheckoutSettings } from "@/modules/orders/checkout-settings";
import {
  checkoutMessage,
  cleanTemplate,
  defaultMessageTemplate,
  formatOrderNumber,
  isValidTemplate,
  maxTemplateLength,
  messageParts,
} from "@/modules/orders/rules";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { SaveForm } from "@/ui/save-form";
import { Badge } from "@/ui/badge";
import { useToast } from "@/ui/toast";
import { MessagePreview } from "./message-preview";

type Props = {
  slug: string;
  storeName: string;
  defaultPrefix: string;
  initial: CheckoutSettings;
  /** The owner has saved this page before. */
  everSaved: boolean;
};

/** The required message parts, with the names owners read. */
const partNames: Record<(typeof messageParts)[number], string> = {
  "{number}": "Order number",
  "{items}": "Products",
  "{total}": "Total",
  "{link}": "Order link",
};

/** "a", "a and b", "a, b and c". */
function listWords(words: string[]): string {
  return words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** What the owner typed or chose. */
type Values = {
  prefix: string;
  pickup: boolean;
  delivery: boolean;
  fee: string;
  freeOver: string;
  template: string;
};

type FieldName = NonNullable<Extract<CheckoutSettingsResult, { ok: false }>["field"]>;

/** Rupees for an input, without "Rs" or thousands separators: 35000 -> "350". */
function rupees(cents: number | null): string {
  if (cents === null) return "";
  const rest = cents % 100;
  return rest === 0
    ? String(cents / 100)
    : `${Math.floor(cents / 100)}.${String(rest).padStart(2, "0")}`;
}

/** Order numbers, delivery and the WhatsApp message, saved together. */
export function CheckoutForm({ slug, storeName, defaultPrefix, initial, everSaved }: Props) {
  const [first, setFirst] = useState(!everSaved);
  // What buyers get now: the last values the server accepted.
  const [saved, setSaved] = useState<Values>(() => ({
    prefix: initial.orderPrefix ?? "",
    pickup: initial.pickup,
    delivery: initial.delivery,
    fee: rupees(initial.delivery ? initial.deliveryFee : null),
    freeOver: rupees(initial.freeDeliveryOver),
    template: initial.messageTemplate,
  }));
  const [values, setValues] = useState(saved);
  const set = (change: Partial<Values>) => setValues((current) => ({ ...current, ...change }));
  const { prefix, pickup, delivery, fee, freeOver, template } = values;
  const unsaved = (Object.keys(values) as (keyof Values)[]).some(
    (field) => values[field] !== saved[field],
  );
  const [error, setError] = useState<{ message: string; field?: FieldName } | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  const shownPrefix = /^[A-Za-z]{2,6}$/.test(prefix.trim())
    ? prefix.trim().toUpperCase()
    : defaultPrefix;
  const prefixProblem =
    prefix.trim() !== "" && !/^[A-Za-z]{2,6}$/.test(prefix.trim())
      ? "Use 2 to 6 letters, for example HL."
      : undefined;
  const example = {
    store: storeName,
    number: formatOrderNumber(shownPrefix, 42),
    items: "3 products",
    total: 12_990_00,
    link: "https://www.dealer.lk/o/…",
  };
  const missing = messageParts.filter((part) => !template.includes(part));
  const templateOk = isValidTemplate(cleanTemplate(template));
  const fieldError = (field: FieldName) => (error?.field === field ? error.message : undefined);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveCheckoutSettingsAction(slug, {
        orderPrefix: prefix,
        pickup,
        delivery,
        deliveryFee: fee,
        freeDeliveryOver: freeOver,
        messageTemplate: template,
      }).catch(() => null);
      if (result?.ok) {
        setSaved(values);
        setFirst(false);
        toast({ tone: "success", title: "Checkout saved" });
        return;
      }
      const failed = result && !result.ok ? result : null;
      setError({
        message: failed?.error ?? "The checkout settings were not saved. Try again.",
        field: failed?.field,
      });
      if (failed?.field) {
        requestAnimationFrame(() => document.getElementById(`checkout-${failed.field}`)?.focus());
      }
    });
  }

  return (
    <SaveForm
      label="Checkout settings"
      saveLabel="Save checkout"
      unsaved={unsaved}
      first={first}
      pending={pending}
      error={error && !error.field ? error.message : null}
      onSave={save}
      onUndo={() => {
        setValues(saved);
        setError(null);
      }}
      className="max-w-3xl"
    >
      <Card>
        <CardHeader
          title="Order numbers"
          description="Two to six letters in front of every order number."
        />
        <CardBody>
          <Field
            id="checkout-orderPrefix"
            label="Prefix"
            hint={`Orders are numbered ${formatOrderNumber(shownPrefix, 1)}, ${formatOrderNumber(shownPrefix, 2)} and so on. Leave it empty to use ${defaultPrefix}.`}
            error={prefixProblem ?? fieldError("orderPrefix")}
            className="max-w-xs"
            live
          >
            <Input
              value={prefix}
              onChange={(event) => set({ prefix: event.target.value })}
              placeholder={defaultPrefix}
              maxLength={6}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="uppercase"
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Pickup and delivery" description="How buyers can receive their order." />
        <CardBody className="flex flex-col gap-2">
          <fieldset aria-describedby={fieldError("pickup") ? "checkout-pickup-error" : undefined}>
            <legend className="sr-only">Ways to receive an order</legend>
            <Checkbox
              id="checkout-pickup"
              label="Pickup"
              description="Buyers collect the order from you."
              checked={pickup}
              aria-invalid={fieldError("pickup") ? true : undefined}
              onChange={(event) => set({ pickup: event.target.checked })}
            />
            <Checkbox
              id="checkout-delivery"
              label="Delivery"
              description="Buyers give an address and you deliver."
              checked={delivery}
              aria-invalid={fieldError("pickup") ? true : undefined}
              onChange={(event) => set({ delivery: event.target.checked })}
            />
            {fieldError("pickup") ? (
              <p id="checkout-pickup-error" role="alert" className="text-small text-danger">
                {fieldError("pickup")}
              </p>
            ) : null}
          </fieldset>
          {delivery ? (
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <Field
                id="checkout-deliveryFee"
                label="Delivery fee (Rs)"
                hint="Optional. Added to every delivery order."
                error={fieldError("deliveryFee")}
              >
                <Input
                  value={fee}
                  onChange={(event) => set({ fee: event.target.value })}
                  inputMode="decimal"
                  placeholder="0"
                  autoComplete="off"
                />
              </Field>
              <Field
                id="checkout-freeDeliveryOver"
                label="Free delivery from (Rs)"
                hint="Optional. Orders of this amount or more are delivered free."
                error={fieldError("freeDeliveryOver")}
              >
                <Input
                  value={freeOver}
                  onChange={(event) => set({ freeOver: event.target.value })}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Order message"
          description="The WhatsApp message a buyer sends you when they place an order."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-body text-text-secondary">Every message includes</p>
            <ul className="flex flex-wrap gap-2">
              {messageParts.map((part) => {
                const absent = missing.includes(part);
                return (
                  <li key={part}>
                    <Badge tone={absent ? "danger" : "neutral"}>
                      {partNames[part]} <span className="font-mono">{part}</span>
                      {absent ? <span className="sr-only"> (missing)</span> : null}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </div>
          <Field
            id="checkout-messageTemplate"
            label="Message"
            hint={`{store} adds your store name. ${template.length} of ${maxTemplateLength} characters.`}
            error={fieldError("messageTemplate")}
          >
            <Textarea
              value={template}
              onChange={(event) => set({ template: event.target.value })}
              rows={4}
              maxLength={maxTemplateLength}
            />
          </Field>
          <div className="flex flex-col gap-1 rounded-md bg-muted px-4 py-3">
            {templateOk ? (
              <>
                <p className="text-small font-medium text-text-secondary">
                  Preview with an example order
                </p>
                <MessagePreview text={checkoutMessage(cleanTemplate(template), example)} />
              </>
            ) : (
              <>
                <p className="text-small font-medium text-text-secondary">
                  Add {listWords(missing)} to see your message. Until then buyers send
                </p>
                <MessagePreview text={checkoutMessage(cleanTemplate(saved.template), example)} />
              </>
            )}
          </div>
          {template !== defaultMessageTemplate ? (
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => set({ template: defaultMessageTemplate })}
              >
                Use the default message
              </Button>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </SaveForm>
  );
}
