"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";

/** Replaces an order's link, after confirming. */
export function ReplaceLink({
  working,
  busy,
  onReplace,
}: {
  /** Another change to the order is being saved. */
  working: boolean;
  busy: boolean;
  /** Calls `done` with an error to show here, or null to close. */
  onReplace: (done: (error: string | null) => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy || (next && working)) return;
        setError(null);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" aria-disabled={working || undefined}>
          Replace link
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Replace this order’s link?"
        description="The old link stops working at once. Buyers with an account can still find the order in Purchases."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" aria-disabled={busy || undefined}>
                Keep link
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              aria-disabled={working || undefined}
              aria-busy={busy || undefined}
              onClick={() => {
                if (working) return;
                setError(null);
                onReplace((problem) => (problem ? setError(problem) : setOpen(false)));
              }}
            >
              {busy ? "Replacing" : "Replace link"}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
