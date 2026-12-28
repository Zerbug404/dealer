"use client";

import { setBusinessStatusAction } from "@/modules/admin/actions";
import type { BusinessStatus } from "@/modules/admin/rules";
import { ReasonDialog } from "../../reason-dialog";

const field = {
  label: "Reason",
  hint: "Up to 500 characters. Kept in the audit log; the business does not see it.",
};

/** Suspends an active business or restores a suspended one, after asking for a reason. */
export function StatusDialog({
  businessId,
  name,
  status,
}: {
  businessId: string;
  name: string;
  status: BusinessStatus;
}) {
  return status === "active" ? (
    <ReasonDialog
      key="suspend"
      businessId={businessId}
      title={`Suspend ${name}?`}
      description="Its store and workspace close at once. Nothing is deleted. Buyers can still open their orders by signing in or entering the order’s WhatsApp number."
      action="Suspend business"
      busyLabel="Suspending"
      danger
      field={field}
      done="Business suspended"
      unchanged="Someone else already suspended it"
      onConfirm={(reason) => setBusinessStatusAction({ businessId, status: "suspended", reason })}
    />
  ) : (
    <ReasonDialog
      key="restore"
      businessId={businessId}
      title={`Restore ${name}?`}
      description="Its workspace opens again with everything as it was, and so does its store if it was open."
      action="Restore business"
      busyLabel="Restoring"
      field={field}
      done="Business restored"
      unchanged="Someone else already restored it"
      onConfirm={(reason) => setBusinessStatusAction({ businessId, status: "active", reason })}
    />
  );
}
