"use client";

import { createBuyingBusinessAction } from "@/modules/accounts/actions";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";

import { Input } from "@/ui/input";
import { FormError } from "../form-error";
import { useBusinessForm } from "../use-business-form";

/** The short form for a business that only buys (decision 0032). */
export function BuyingBusinessForm({ next }: { next?: string | null }) {
  const { state, errors, submitting, form } = useBusinessForm(createBuyingBusinessAction);
  return (
    <form {...form} className="flex flex-col gap-5">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormError>{state.formError}</FormError>
      <Field id="name" label="Business name" error={errors.name}>
        <Input
          name="name"
          autoComplete="organization"
          maxLength={120}
          required
          defaultValue={state.values?.name}
        />
      </Field>
      <Field
        id="whatsapp"
        label="WhatsApp number"
        hint="Stores you ask for trade prices see this number. For example 077 123 4567."
        error={errors.whatsapp}
      >
        <Input
          name="whatsapp"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          defaultValue={state.values?.whatsapp}
        />
      </Field>
      <Field id="city" label="City" error={errors.city}>
        <Input
          name="city"
          autoComplete="address-level2"
          maxLength={80}
          required
          defaultValue={state.values?.city}
        />
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? "Adding business" : "Add business"}
      </Button>
    </form>
  );
}
