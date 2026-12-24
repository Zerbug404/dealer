"use client";

import { useActionState, useEffect, useRef } from "react";
import { checkOrderNumberAction } from "@/modules/orders/order-access-actions";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";

/** Opens the full order for someone who knows its WhatsApp number. */
export function NumberCheck({ token }: { token: string }) {
  const [state, check, checking] = useActionState(checkOrderNumberAction.bind(null, token), {
    error: null,
    typed: "",
  });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.error) input.current?.focus();
  }, [state]);
  return (
    <form action={check} className="flex w-full flex-col gap-4">
      <Field id="order-number-check" label="WhatsApp number" error={state.error ?? undefined}>
        <Input
          ref={input}
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="077 123 4567"
          maxLength={30}
          required
          defaultValue={state.typed}
          className="sm:h-touch"
        />
      </Field>
      <Button
        type="submit"
        size="lg"
        aria-busy={checking || undefined}
        aria-disabled={checking || undefined}
        onClick={(event) => (checking ? event.preventDefault() : undefined)}
        className="w-full sm:w-auto sm:self-start"
      >
        {checking ? "Checking" : "Show details"}
      </Button>
    </form>
  );
}
