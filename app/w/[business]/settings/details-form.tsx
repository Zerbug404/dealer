"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  updateBusinessDetailsAction,
  type DetailsField,
  type DetailsState,
} from "@/modules/accounts/actions";
import { businessTypeLabels, businessTypes } from "@/modules/accounts/business-types";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { CityField } from "../../city-field";

const fieldOrder: DetailsField[] = [
  "name",
  "legalName",
  "businessType",
  "city",
  "whatsapp",
  "address",
  "description",
];

type DetailsFormProps = {
  slug: string;
  initial: Record<DetailsField, string>;
  /** False for a business that only buys: details that only a store or a bill shows stay out. */
  sells: boolean;
  /** Another form on the page has the primary button. */
  quiet?: boolean;
  /** A demo keeps its WhatsApp number. The database refuses another one. */
  demo?: boolean;
};

export function DetailsForm({ slug, initial, sells, quiet, demo }: DetailsFormProps) {
  const [state, formAction, saving] = useActionState<DetailsState, FormData>(
    updateBusinessDetailsAction.bind(null, slug),
    {},
  );
  const formRef = useRef<HTMLFormElement>(null);
  // Fields changed since the last save no longer show that save's error or "Saved".
  const [changed, setChanged] = useState<{ after: DetailsState; fields: string[] }>({
    after: state,
    fields: [],
  });
  const changedFields = changed.after === state ? changed.fields : [];
  const error = (field: DetailsField) =>
    changedFields.includes(field) ? undefined : state.errors?.[field];
  const value = (field: DetailsField) => state.values?.[field] ?? initial[field];

  useEffect(() => {
    const first = fieldOrder.find((field) => state.errors?.[field]);
    if (first) formRef.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      className="flex flex-col gap-5"
      onChange={(event) => {
        const target = event.target as EventTarget;
        const field = target instanceof HTMLElement ? (target.getAttribute("name") ?? "") : "";
        setChanged((previous) => ({
          after: state,
          fields: [...(previous.after === state ? previous.fields : []), field],
        }));
      }}
    >
      {state.formError ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {state.formError}
        </p>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="name" label="Business name" error={error("name")}>
          <Input
            name="name"
            maxLength={120}
            defaultValue={value("name")}
            autoComplete="organization"
          />
        </Field>
        {sells ? (
          <>
            <Field
              id="legalName"
              label="Legal name (optional)"
              hint="Shown on bills, for example Perera Traders (Pvt) Ltd."
              error={error("legalName")}
            >
              <Input name="legalName" maxLength={160} defaultValue={value("legalName")} />
            </Field>
            <Field id="businessType" label="Business type" error={error("businessType")}>
              <Select name="businessType" defaultValue={value("businessType")}>
                {businessTypes.map((type) => (
                  <option key={type} value={type}>
                    {businessTypeLabels[type]}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : (
          <input type="hidden" name="businessType" value={initial.businessType} />
        )}
        <CityField defaultValue={value("city")} error={error("city")} />
        <Field
          id="whatsapp"
          label="WhatsApp number"
          hint={
            demo
              ? "A demo keeps its made-up number, so it can never reach anyone."
              : sells
                ? "Orders from your store open on this number."
                : undefined
          }
          error={error("whatsapp")}
        >
          <Input
            name="whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            readOnly={demo}
            className={demo ? "bg-bg text-text-secondary" : undefined}
            defaultValue={value("whatsapp")}
          />
        </Field>
      </div>

      {sells ? (
        <>
          <Field id="address" label="Address (optional)" error={error("address")}>
            <Textarea name="address" rows={2} maxLength={300} defaultValue={value("address")} />
          </Field>
          <Field
            id="description"
            label="About the business (optional)"
            hint="A few lines for your store page. Up to 500 characters."
            error={error("description")}
          >
            <Textarea name="description" maxLength={500} defaultValue={value("description")} />
          </Field>
        </>
      ) : null}

      <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
        {state.saved && changedFields.length === 0 ? (
          <p role="status" className="text-small text-text-secondary">
            Details saved.
          </p>
        ) : null}
        <Button type="submit" variant={quiet ? "secondary" : "primary"} disabled={saving}>
          {saving ? "Saving" : "Save details"}
        </Button>
      </div>
    </form>
  );
}
