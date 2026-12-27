"use client";

import { decideStoreAction } from "@/modules/admin/actions";
import { ReasonDialog } from "../../reason-dialog";

type Props = { businessId: string; name: string };

const unchanged = "The store changed in the meantime";
const field = {
  label: "Message to the owner",
  hint: "Up to 500 characters. The owner sees it, and it is kept in the audit log.",
};

/** Opens or declines a store that waits for approval. */
export function ReviewStore({ businessId, name }: Props) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <ReasonDialog
        businessId={businessId}
        title={`Open the store of ${name}?`}
        description="Anyone can then see the store and order from it. The owners get an email."
        action="Open store"
        busyLabel="Opening"
        trigger="primary"
        done="Store opened"
        unchanged={unchanged}
        onConfirm={() => decideStoreAction({ businessId, decision: "open", message: "" })}
      />
      <ReasonDialog
        businessId={businessId}
        title={`Decline the store of ${name}?`}
        description="The store stays closed. The owners get your message by email and can ask again."
        action="Decline"
        busyLabel="Declining"
        danger
        field={field}
        done="Store declined"
        unchanged={unchanged}
        onConfirm={(message) => decideStoreAction({ businessId, decision: "declined", message })}
      />
    </div>
  );
}

/** Closes an open store. Its workspace stays open. */
export function CloseStore({ businessId, name }: Props) {
  return (
    <ReasonDialog
      businessId={businessId}
      title={`Close the store of ${name}?`}
      description="Buyers can no longer see the store or order. The workspace, past orders and bills keep working. The owners get your message by email and can ask to open again."
      action="Close store"
      busyLabel="Closing"
      danger
      field={field}
      done="Store closed"
      unchanged={unchanged}
      onConfirm={(message) => decideStoreAction({ businessId, decision: "closed", message })}
    />
  );
}
