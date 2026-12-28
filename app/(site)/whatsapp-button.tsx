"use client";

import { useRef, useState, type ComponentType, type MouseEvent } from "react";
import { contactWhatsApp } from "@/lib/site";
import { whatsappChatLink } from "@/modules/storefront/rules";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import type { AccessPanel } from "./access-panel";
import { accessMessage } from "./access-request";
import { join, site } from "./content";

type Panel = ComponentType<Parameters<typeof AccessPanel>[0]>;

// The form, its rules and the town list are only fetched by those who want them.
const loadPanel = () => import("./access-panel").then((module) => module.AccessPanel as Panel);
const preload = () => void loadPanel().catch(() => undefined);

type WhatsAppButtonProps = {
  className?: string;
  short?: boolean;
  /** Runs first, such as closing the menu the button is in. */
  onOpen?: () => void;
};

/**
 * The way in for people without an email app: a short form, then WhatsApp with their details
 * in one message. Absent until there is a number.
 */
export function WhatsAppButton({ className, short, onOpen }: WhatsAppButtonProps) {
  const number = contactWhatsApp();
  const fallback = number && whatsappChatLink(number, accessMessage());
  const [Panel, setPanel] = useState<Panel | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const returnTo = useRef<HTMLElement | null>(null);
  if (site.access !== "pilot" || !fallback) return null;

  async function show(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    onOpen?.();
    // Closing a menu gives the focus back to the button that opened it, which stays on screen.
    const focused = document.activeElement;
    returnTo.current =
      focused instanceof HTMLElement && focused !== document.body ? focused : button;
    setLoading(true);
    try {
      const loaded = await loadPanel();
      setPanel(() => loaded);
      setOpen(true);
    } catch {
      // The form could not be fetched: WhatsApp with the same questions still works.
      window.location.assign(fallback!);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-busy={loading || undefined}
        className={className}
        onClick={show}
        onPointerEnter={preload}
        onFocus={preload}
      >
        {short ? (
          "WhatsApp"
        ) : (
          <>
            <WhatsAppMark />
            {join.pilot.whatsapp}
          </>
        )}
      </button>
      {Panel ? (
        <Panel
          number={number!}
          open={open}
          onOpenChange={setOpen}
          onClosed={() => returnTo.current?.focus()}
        />
      ) : null}
    </>
  );
}
