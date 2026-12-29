"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { openDemoAction, restartDemoAction } from "@/modules/demo/actions";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";

const offline = "Nothing was changed. Check your connection and try again.";

/** The two ways into one demo. The first press makes the person's own copy. */
export function OpenDemo({ master, name }: { master: string; name: string }) {
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState<"seller" | "store">();
  const [busy, startTransition] = useTransition();

  function open(view: "seller" | "store") {
    setError(undefined);
    setOpening(view);
    startTransition(async () => {
      try {
        // A copy that opens leaves this page, so an answer is always a problem.
        const result = await openDemoAction({ master, view });
        if (result) setError(result.error);
      } catch (failure) {
        unstable_rethrow(failure);
        setError(offline);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="min-h-touch grow sm:grow-0"
          disabled={busy}
          onClick={() => open("seller")}
        >
          {busy && opening === "seller" ? "Opening" : "Open dashboard"}
          <span className="sr-only"> of {name}</span>
        </Button>
        <Button
          variant="secondary"
          className="min-h-touch grow sm:grow-0"
          disabled={busy}
          onClick={() => open("store")}
        >
          {busy && opening === "store" ? "Opening" : "View storefront"}
          <span className="sr-only"> of {name}</span>
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Asks first: the person's changes in the copy are lost. */
export function StartAgain({ slug, name }: { slug: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, startTransition] = useTransition();

  function restart() {
    setError(undefined);
    startTransition(async () => {
      const result = await restartDemoAction(slug).catch(() => ({
        ok: false as const,
        error: offline,
      }));
      if (result.ok) setOpen(false);
      else setError(result.error);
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
        <Button variant="ghost" className="min-h-touch max-sm:-ml-4 sm:-mr-4">
          Start again<span className="sr-only"> with {name}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Start again with ${name}?`}
        description="Your orders, products and settings in this demo are deleted, and you get a fresh copy. Nothing outside the demo changes."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="danger" disabled={busy} onClick={restart}>
              {busy ? "Starting again" : "Start again"}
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
