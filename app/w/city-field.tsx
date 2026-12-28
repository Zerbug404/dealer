"use client";

import { findTowns } from "@/modules/accounts/towns";
import { Field } from "@/ui/field";
import { SuggestInput } from "@/ui/suggest-input";

const suggestTowns = (text: string) =>
  findTowns(text).map(({ name, district }) => ({ value: name, detail: `${district} district` }));

type CityFieldProps = { defaultValue?: string; error?: string; required?: boolean };

/** The city of a business: a searchable list of Sri Lankan towns, or any other place typed. */
export function CityField({ defaultValue, error, required }: CityFieldProps) {
  return (
    <Field id="city" label="City" hint="Not in the list? Type the name." error={error}>
      <SuggestInput
        name="city"
        maxLength={80}
        required={required}
        defaultValue={defaultValue}
        suggest={suggestTowns}
        listLabel="Cities"
        emptyText="Not in the list. You can keep what you typed."
      />
    </Field>
  );
}
