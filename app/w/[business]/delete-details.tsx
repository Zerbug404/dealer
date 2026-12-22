"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteCustomerDetailsAction } from "@/modules/orders/customer-actions";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { useToast } from "@/ui/toast";

const count = (value: number, noun: string) =>
  `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : "s"}`;

/** Deletes a guest's details from their orders and bills, after confirming. Owners only. */
export function DeleteDetails({
  slug,
  name,
  phone,
  whatsapp,
  orders,
  openOrders,
  focusId,
}: {
  slug: string;
  name: string;
  /** Digits, as stored. */
  phone: string;
  whatsapp: string;
  orders: number;
  /** Pending and confirmed: the business may still need to reach this customer. */
  openOrders: number;
  /** The heading to focus afterwards: this button is gone once the details are. */
  focusId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, startTransition] = useTransition();

  function remove() {
    if (busy) return;
    setError(undefined);
    startTransition(async () => {
      const result = await deleteCustomerDetailsAction(slug, phone, orders).catch(() => null);
      if (!result?.ok) {
        setError(
          result?.error ?? "The details were not deleted. Check your connection and try again.",
        );
        return;
      }
      setOpen(false);
      toast({ tone: "success", title: `Details deleted from ${count(orders, "order")}` });
      router.refresh();
      // After the dialog has handed focus back to its button.
      setTimeout(() => document.getElementById(focusId)?.focus(), 50);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setError(undefined);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label={`Delete details of ${name}`}>
          Delete details
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete customer details?"
        description={`${name}, ${whatsapp}. This cannot be undone.`}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" aria-disabled={busy || undefined}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={remove}
            >
              {busy ? "Deleting" : "Delete details"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-body text-text">
          {openOrders > 0 ? (
            <p className="rounded-md bg-warning-bg px-4 py-3">
              {count(openOrders, "order")} {openOrders === 1 ? "is" : "are"} still open. You will
              have no number or address for {openOrders === 1 ? "it" : "them"}.
            </p>
          ) : null}
          <p>
            The name, WhatsApp number, shop, address and note are removed from{" "}
            {orders === 1 ? "the 1 guest order" : `all ${count(orders, "guest order")}`} with this
            number, and any bills. Items, totals and payments stay.
          </p>
          <p className="text-text-secondary">
            Notes, reasons and payment references your team wrote stay too.
          </p>
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
