"use client";

import { useActionState } from "react";
import { maxTradeRequestMessage } from "@/modules/pricing/rules";
import { requestTradeAccessAction, type TradeRequestState } from "@/modules/pricing/trade-actions";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Textarea } from "@/ui/input";

/** The request for trade prices, sent as the business chosen above it. */
export function TradeRequestForm({
  slug,
  buyerId,
  storeName,
  hasType,
}: {
  slug: string;
  buyerId: string;
  storeName: string;
  /** A business that only buys was never asked for its type. */
  hasType: boolean;
}) {
  const [state, formAction, sending] = useActionState<TradeRequestState, FormData>(
    requestTradeAccessAction,
    {},
  );
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="store" value={slug} />
      <input type="hidden" name="buyer" value={buyerId} />
      <Field
        id="trade-message"
        label="Message (optional)"
        hint={`Tell ${storeName} what you buy and where you sell. Up to ${maxTradeRequestMessage} characters.`}
      >
        <Textarea name="message" maxLength={maxTradeRequestMessage} defaultValue={state.message} />
      </Field>
      <p className="max-w-prose text-body text-text-secondary">
        {storeName} sees your business name, {hasType ? "type, " : ""}city and WhatsApp number, to
        check who asks.
      </p>
      {state.error ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={sending} className="sm:self-start">
        {sending ? "Sending request" : "Ask for trade prices"}
      </Button>
    </form>
  );
}
