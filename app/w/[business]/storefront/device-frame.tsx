"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const page =
  '<!doctype html><html lang="en"><head><title>Store preview</title></head><body></body></html>';

/**
 * Draws children as a screen of the given size, scaled down to the room there is. They
 * live in a frame of their own, so phone and computer layouts follow this screen and not
 * the seller's. The frame is an empty page of ours, not an address: stores refuse to be
 * framed. Nothing in it can be pressed; it only scrolls.
 */
export function DeviceFrame({
  title,
  width,
  height,
  children,
}: {
  title: string;
  /** The screen, in CSS pixels. */
  width: number;
  height: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry?.contentRect.width ?? 0));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  function onLoad(frame: HTMLIFrameElement) {
    const inside = frame.contentDocument;
    if (!inside) return;
    for (const sheet of document.querySelectorAll('link[rel="stylesheet"], style')) {
      inside.head.append(inside.importNode(sheet, true));
    }
    // The fonts are variables on these two.
    inside.documentElement.className = document.documentElement.className;
    inside.body.className = document.body.className;
    // Keys pressed in the frame stay in it; Escape must still close a dialog around it.
    inside.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    setBody(inside.body);
  }

  const scale = Math.min(1, room / width);
  return (
    <div
      ref={box}
      className="w-full overflow-hidden rounded-lg border border-border-strong bg-bg has-focus:outline-2 has-focus:outline-offset-2 has-focus:outline-brand-600"
      style={{ height: height * scale }}
    >
      {/* Not in the server's HTML: it would load before React listens for it. */}
      {room > 0 ? (
        <iframe
          title={title}
          tabIndex={0}
          srcDoc={page}
          onLoad={(event) => onLoad(event.currentTarget)}
          className="origin-top-left outline-none"
          style={{ width, height, transform: `scale(${scale})` }}
        />
      ) : null}
      {body && room > 0
        ? createPortal(
            <div inert className="flex min-h-full flex-col">
              {children}
            </div>,
            body,
          )
        : null}
    </div>
  );
}
