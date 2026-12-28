"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { UnsavedGuard } from "./unsaved-guard";

type Props = {
  /** Names the form for screen readers. */
  label: string;
  /** The save button, for example "Save storefront". */
  saveLabel: string;
  /** Something differs from what is saved. The bar shows then. */
  unsaved: boolean;
  /** Never saved yet: the bar also shows, so the starting settings can be accepted. */
  first?: boolean;
  pending: boolean;
  /** Something else on the page is being stored: saving and undoing wait for it. */
  busy?: boolean;
  /** Why the last save was refused. */
  error?: string | null;
  onSave: () => void;
  /** Puts every field back to what is saved. */
  onUndo: () => void;
  /** Before leaving without saving, when that should do less than undoing. */
  onDiscard?: () => void;
  /** Something to do before saving, such as looking at a preview. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
};

/**
 * A settings form whose save bar stays on screen while something is not saved yet,
 * and which asks before those changes are lost.
 */
export function SaveForm({
  label,
  saveLabel,
  unsaved,
  first = false,
  pending,
  busy = false,
  error,
  onSave,
  onUndo,
  onDiscard = onUndo,
  action,
  className,
  children,
}: Props) {
  const form = useRef<HTMLFormElement>(null);
  const shown = unsaved || first || pending;
  const wasShown = useRef(shown);

  // The bar's buttons leave with it: keep the keyboard in the form, not at the page top.
  useLayoutEffect(() => {
    if (wasShown.current && !shown && document.activeElement === document.body) {
      form.current?.focus({ preventScroll: true });
    }
    wasShown.current = shown;
  }, [shown]);

  return (
    <form
      ref={form}
      aria-label={label}
      tabIndex={-1}
      className={cn("flex flex-col gap-6 outline-none", className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (shown && !pending && !busy) onSave();
      }}
    >
      {children}
      {/* Always on the page, so a change of its text is read out. */}
      <p role="status" className="sr-only">
        {pending ? "Saving" : unsaved ? "Not saved yet" : ""}
      </p>
      {shown ? (
        <div
          data-save-bar
          className="sticky bottom-0 z-20 flex flex-col gap-3 rounded-lg border border-border-strong bg-surface p-3 shadow-overlay max-lg:bottom-above-bar sm:p-4"
        >
          {error ? (
            <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-body text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-3 sm:flex-1">
              <p className="text-body text-text">
                {unsaved || pending ? (
                  <>
                    <span className="font-medium">Not saved yet.</span>{" "}
                    <span className="text-text-secondary">Buyers see changes after you save.</span>
                  </>
                ) : (
                  <span className="text-text-secondary">
                    These are the starting settings. Change them, or save them as they are.
                  </span>
                )}
              </p>
              {action}
            </div>
            <div className="flex gap-3 max-sm:*:flex-1">
              {unsaved ? (
                <Button variant="secondary" disabled={pending || busy} onClick={onUndo}>
                  Undo changes
                </Button>
              ) : null}
              <Button type="submit" aria-disabled={pending || busy}>
                {pending ? "Saving" : saveLabel}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <UnsavedGuard unsaved={unsaved} onDiscard={onDiscard} formRef={form} />
    </form>
  );
}
