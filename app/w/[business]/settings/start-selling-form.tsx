"use client";

import { startSellingAction } from "@/modules/accounts/actions";
import { Button } from "@/ui/button";

import { BusinessTypeField } from "../../business-type-field";
import { StoreLinkField } from "../../store-link-field";
import { FormError } from "../../form-error";
import { useBusinessForm } from "../../use-business-form";

/** Adds a store to a buying-only business, for an owner DEALER invited to sell. */
export function StartSellingForm({ slug, suggestion }: { slug: string; suggestion: string }) {
  const { state, errors, submitting, form } = useBusinessForm(startSellingAction.bind(null, slug));
  return (
    <form {...form} className="flex flex-col gap-5">
      <FormError>{state.formError}</FormError>
      <StoreLinkField
        suggestion={suggestion}
        submitted={state.values?.slug}
        submittedError={state.errors?.slug}
      />
      <BusinessTypeField submitted={state.values?.businessType} error={errors.businessType} />
      <Button type="submit" disabled={submitting} className="sm:self-end">
        {submitting ? "Adding store" : "Add store"}
      </Button>
    </form>
  );
}
