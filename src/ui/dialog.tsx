"use client";

import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

type ContentProps = {
  title: ReactNode;
  description?: string;
  /** Buttons at the bottom; the primary action goes last. */
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Controls beside the title, outside the heading (a copy button, a status). */
  titleAction?: ReactNode;
  /** Called as the dialog opens; prevent the default to focus something else. */
  onOpenAutoFocus?: (event: Event) => void;
  /** Called as the dialog closes. One without a trigger must say where focus goes. */
  onCloseAutoFocus?: (event: Event) => void;
};

type DialogContentProps = ContentProps & {
  /** Where it sits on phones. "top" keeps results above the on-screen keyboard. */
  phoneEdge?: "top" | "bottom";
};

function CloseButton() {
  return (
    <DialogPrimitive.Close
      aria-label="Close"
      className="flex size-touch shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-muted hover:text-text sm:size-10"
    >
      <X aria-hidden className="size-5" strokeWidth={1.5} />
    </DialogPrimitive.Close>
  );
}

function Header({
  title,
  description,
  titleAction,
}: {
  title: ReactNode;
  description?: string;
  titleAction?: ReactNode;
}) {
  const heading = (
    <DialogPrimitive.Title className="text-title-sm font-semibold text-text">
      {title}
    </DialogPrimitive.Title>
  );
  return (
    <div className="flex min-w-0 flex-col gap-1 pt-2">
      {titleAction ? (
        <div className="flex flex-wrap items-center gap-2">
          {heading}
          {titleAction}
        </div>
      ) : (
        heading
      )}
      {description ? (
        <DialogPrimitive.Description className="text-body text-text-secondary">
          {description}
        </DialogPrimitive.Description>
      ) : null}
    </div>
  );
}

/** Escape closes an open list of suggestions first, and the dialog only after that. */
function closeListFirst(event: KeyboardEvent) {
  if (document.activeElement?.hasAttribute("data-list-open")) event.preventDefault();
}

/** Same layer as the panels, so a question asked from a panel dims that panel too. */
function Overlay() {
  return <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-scrim" />;
}

/** Centred dialog for short decisions and small forms. */
export function DialogContent({
  title,
  description,
  footer,
  children,
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  phoneEdge = "bottom",
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={onOpenAutoFocus}
        onEscapeKeyDown={closeListFirst}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-dvh w-full max-w-lg -translate-x-1/2 -translate-y-1/2 animate-pop-in flex-col rounded-lg border border-border bg-surface shadow-overlay",
          phoneEdge === "top"
            ? "max-sm:top-0 max-sm:translate-y-0 max-sm:rounded-t-none"
            : "max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-safe-bottom",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4">
          <Header title={title} description={description} />
          <CloseButton />
        </div>
        {children ? <div className="overflow-y-auto px-6 pb-4">{children}</div> : null}
        {footer ? (
          <div className="flex flex-col-reverse gap-3 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Panel from the right on desktop, full screen on phones. Used for order details. */
export function SidePanelContent({
  title,
  description,
  footer,
  children,
  className,
  titleAction,
  onOpenAutoFocus,
  onCloseAutoFocus,
}: ContentProps) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        onOpenAutoFocus={onOpenAutoFocus}
        onEscapeKeyDown={closeListFirst}
        onCloseAutoFocus={onCloseAutoFocus}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex w-full animate-slide-in-right flex-col bg-surface pb-safe-bottom shadow-overlay sm:max-w-xl sm:border-l sm:border-border",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
          <Header title={title} description={description} titleAction={titleAction} />
          <CloseButton />
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer ? (
          <div className="flex flex-col-reverse gap-3 border-t border-border px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
            {footer}
          </div>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Navigation panel from the left, for the workspace menu on phones. */
export function NavPanelContent({ title, children }: { title: string; children: ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        className="fixed inset-y-0 left-0 z-50 flex w-sidebar max-w-full animate-slide-in-left flex-col bg-brand-900 pb-safe-bottom shadow-overlay"
      >
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Close
          aria-label="Close menu"
          className="absolute top-5 right-3 flex size-touch items-center justify-center rounded-md text-text-on-brand transition-colors hover:bg-brand-700 focus-visible:outline-text-on-brand"
        >
          <X aria-hidden className="size-5" strokeWidth={1.5} />
        </DialogPrimitive.Close>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
