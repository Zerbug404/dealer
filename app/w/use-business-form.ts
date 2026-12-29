"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { CreateBusinessField } from "@/modules/accounts/actions";

const businessFields: CreateBusinessField[] = ["name", "slug", "whatsapp", "businessType", "city"];

/** What an action answers: the first problem of each field, by its name. */
type FormState = { errors?: Partial<Record<string, string>> };

/**
 * What the forms about a business share: the action, errors that go away once their
 * field changes, and focus on the first wrong field so its error is read out.
 */
export function useBusinessForm<State extends FormState>(
  action: (previous: State, formData: FormData) => Promise<State>,
  /** The ids of the fields, from top to bottom. */
  fieldOrder: readonly string[] = businessFields,
) {
  const [state, formAction, submitting] = useActionState<State, FormData>(
    action as (previous: Awaited<State>, formData: FormData) => Promise<State>,
    {} as Awaited<State>,
  );
  const ref = useRef<HTMLFormElement>(null);
  const [changed, setChanged] = useState<{ after: FormState; fields: string[] }>({
    after: state,
    fields: [],
  });
  const changedFields = changed.after === state ? changed.fields : [];
  const errors = Object.fromEntries(
    Object.entries(state.errors ?? {}).filter(([field]) => !changedFields.includes(field)),
  ) as NonNullable<State["errors"]>;

  useEffect(() => {
    const first = fieldOrder.find((field) => state.errors?.[field]);
    if (first) ref.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
  }, [state, fieldOrder]);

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
