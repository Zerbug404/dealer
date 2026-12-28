"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { CreateBusinessField, CreateBusinessState } from "@/modules/accounts/actions";

const fieldOrder: CreateBusinessField[] = ["name", "slug", "whatsapp", "businessType", "city"];

/**
 * What the forms that make a business share: the action, errors that go away once their
 * field changes, and focus on the first wrong field so its error is read out.
 */
export function useBusinessForm(
  action: (previous: CreateBusinessState, formData: FormData) => Promise<CreateBusinessState>,
) {
  const [state, formAction, submitting] = useActionState<CreateBusinessState, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);
  const [changed, setChanged] = useState<{ after: CreateBusinessState; fields: string[] }>({
    after: state,
    fields: [],
  });
  const changedFields = changed.after === state ? changed.fields : [];
  const errors = Object.fromEntries(
    Object.entries(state.errors ?? {}).filter(([field]) => !changedFields.includes(field)),
  ) as NonNullable<CreateBusinessState["errors"]>;

  useEffect(() => {
    const first = fieldOrder.find((field) => state.errors?.[field]);
    if (first) ref.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
  }, [state]);

  const onChange = (event: FormEvent<HTMLFormElement>) => {
    const target = event.target as EventTarget;
    const field = target instanceof HTMLElement ? (target.getAttribute("name") ?? "") : "";
    setChanged((previous) => ({
      after: state,
      fields: [...(previous.after === state ? previous.fields : []), field],
    }));
  };
  return {
    state,
    errors,
    submitting,
    form: { ref, action: formAction, onChange, noValidate: true },
  };
}
