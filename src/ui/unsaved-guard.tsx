"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "./button";
import { Dialog, DialogClose, DialogContent } from "./dialog";

const leaveEvent = "dealer:leave-page";

/**
 * Ask before code moves the person to another page. False means a form on this page
 * has unsaved changes and is asking about them; it goes to `href` itself if they agree.
 */
export function mayLeavePage(href: string): boolean {
  return window.dispatchEvent(new CustomEvent(leaveEvent, { cancelable: true, detail: href }));
}

/** The address a click opens in this tab, or null when the page stays open. */
function clickedPage(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")) return null;
  if (link.target && link.target !== "_self") return null;
  // Other sites are a full page load, which the browser asks about.
  if (link.origin !== location.origin) return null;
  if (link.pathname === location.pathname) return null;
  return `${link.pathname}${link.search}${link.hash}`;
}

/**
 * Asks before unsaved changes are lost: on links, on Back, and (in the browser's own
 * words) on reload and closing the tab. The app has no hook for Back, so the first
 * change adds a history entry for the same page: Back then lands here, and we can ask.
 */
export function UnsavedGuard({
  unsaved,
  onDiscard,
  formRef,
}: {
  unsaved: boolean;
  onDiscard: () => void;
  /** Takes focus back when what had it is gone, such as an item of a closed menu. */
  formRef: RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<{ to: string | "back" } | null>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const askedFrom = useRef<Element | null>(null);
  const extraEntry = useRef(false);
  const isUnsaved = useRef(unsaved);
  useEffect(() => {
    isUnsaved.current = unsaved;
    if (unsaved && !extraEntry.current) {
      window.history.pushState(null, "");
      extraEntry.current = true;
    }
  }, [unsaved]);

  useEffect(() => {
    const onPop = () => {
      if (!extraEntry.current) return;
      extraEntry.current = false;
      // Saved meanwhile: the extra entry is spent, so go where Back was meant to go.
      if (!isUnsaved.current) return window.history.back();
      askedFrom.current = document.activeElement;
      setLeaving({ to: "back" });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!unsaved) return;
    const ask = (to: string) => {
      askedFrom.current = document.activeElement;
      setLeaving({ to });
    };
    const onClick = (event: MouseEvent) => {
      const to = clickedPage(event);
      if (!to) return;
      event.preventDefault();
      ask(to);
    };
    const onLeave = (event: Event) => {
      event.preventDefault();
      ask((event as CustomEvent<string>).detail);
    };
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    document.addEventListener("click", onClick, true);
    window.addEventListener(leaveEvent, onLeave);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(leaveEvent, onLeave);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [unsaved]);

  function keepEditing() {
    setLeaving(null);
    if (extraEntry.current) return;
    window.history.pushState(null, "");
    extraEntry.current = true;
  }

  function leave() {
    const to = leaving?.to;
    setLeaving(null);
    onDiscard();
    if (to === "back") return window.history.back();
    if (!to) return;
    // Takes the place of the extra entry, so Back from there needs one press.
    extraEntry.current = false;
    router.replace(to);
  }

  return (
    <Dialog open={leaving !== null} onOpenChange={(open) => (open ? null : keepEditing())}>
      <DialogContent
        title="Leave without saving?"
        description="Your changes on this page will be lost."
        onOpenAutoFocus={(event) => {
          // Start on the safe choice.
          event.preventDefault();
          stay.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const from = askedFrom.current;
          const back = from instanceof HTMLElement && from.isConnected && from !== document.body;
          (back ? from : formRef.current)?.focus({ preventScroll: true });
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" ref={stay}>
                Keep editing
              </Button>
            </DialogClose>
            <Button variant="danger" onClick={leave}>
              Leave page
            </Button>
          </>
        }
      />
    </Dialog>
  );
}
