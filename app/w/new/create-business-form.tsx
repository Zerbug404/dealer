"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createBusinessAction } from "@/modules/accounts/actions";
import { suggestSlug } from "@/modules/accounts/rules";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";

import { Input } from "@/ui/input";
import { BusinessTypeField } from "../business-type-field";
import { StoreLinkField } from "../store-link-field";
import { FormError } from "../form-error";
import { useBusinessForm } from "../use-business-form";

/** Creates a business with a store, for someone DEALER invited to sell. */
export function CreateBusinessForm({ next }: { next?: string | null }) {
  const { state, errors, submitting, form } = useBusinessForm(createBusinessAction);
  const [name, setName] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);

  // Keep what was typed before the page's scripts were ready.
  useLayoutEffect(() => {
    if (nameInput.current?.value) setName(nameInput.current.value);
  }, []);

  return (
    <form {...form} className="flex flex-col gap-5">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormError>{state.formError}</FormError>

      <Field id="name" label="Business name" error={errors.name}>
        <Input
          ref={nameInput}
          name="name"
          autoComplete="organization"
          maxLength={120}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      <StoreLinkField
        suggestion={suggestSlug(name)}
        submitted={state.values?.slug}
        submittedError={state.errors?.slug}
      />

      <Field
        id="whatsapp"
        label="WhatsApp number"
        hint="Orders from your store open on this number. For example 077 123 4567."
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

      <div className="grid gap-5 sm:grid-cols-2">
        <BusinessTypeField submitted={state.values?.businessType} error={errors.businessType} />
        <Field id="city" label="City" error={errors.city}>
          <Input
            name="city"
            autoComplete="address-level2"
            maxLength={80}
            required
            defaultValue={state.values?.city}
          />
        </Field>
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? "Creating business" : "Create business"}
      </Button>
    </form>
  );
}
