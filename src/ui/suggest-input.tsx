"use client";

import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { Input } from "./input";

export type Suggestion = { value: string; detail?: string };

type SuggestInputProps = Omit<
  ComponentProps<"input">,
  "value" | "type" | "role" | "ref" | "list" | "autoComplete"
> & {
  /** What to suggest for a text, best first. Called while typing, so it must be quick. */
  suggest: (text: string) => readonly Suggestion[];
  /** Names the list for screen readers, such as "Cities". */
  listLabel: string;
  /** Said when nothing matches. The typed text stays allowed. */
  emptyText: string;
};

/**
 * A text input with a list of suggestions under it. The list only helps: any other text can be
 * typed and sent too. Works as a plain input until the page's scripts are ready.
 */
export function SuggestInput({
  suggest,
  listLabel,
  emptyText,
  className,
  onChange,
  onClick,
  onBlur,
  onKeyDown,
  ...props
}: SuggestInputProps) {
  const listId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /** The text the open list is for, or null while it is closed. */
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(-1);

  const open = text !== null;
  const suggestions = open ? suggest(text) : [];
  const optionId = (index: number) => `${listId}-${index}`;

  function show(value: string) {
    // On a phone the keyboard covers the lower half: move the field up to make room.
    if (!open && window.matchMedia("(pointer: coarse)").matches) {
      wrapper.current?.scrollIntoView({ block: "start" });
    }
    setText(value);
    setActive(-1);
  }

  function choose(value: string) {
    const element = input.current;
    if (!element) return;
    // Set as if typed, so React and the form around it hear the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    setText(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.nativeEvent.isComposing) return;
    // First, because a dialog around the field has already kept itself open for this press.
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setText(null);
      return;
    }
    if (event.defaultPrevented) return;
    if (event.key === "Enter" && suggestions[active]) {
      event.preventDefault();
      choose(suggestions[active].value);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show(event.currentTarget.value);
      if (suggestions.length === 0) return;
      const down = event.key === "ArrowDown";
      const last = suggestions.length - 1;
      const next = down ? (active === last ? 0 : active + 1) : active <= 0 ? last : active - 1;
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
    }
  }

  const status = !open
    ? ""
    : suggestions.length === 0
      ? emptyText
      : `${suggestions.length} ${suggestions.length === 1 ? "suggestion" : "suggestions"}`;

  return (
    <div ref={wrapper} className={cn("relative scroll-mt-28", className)}>
      <Input
        {...props}
        ref={input}
        role="combobox"
        data-list-open={open || undefined}
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls={suggestions.length > 0 ? listId : undefined}
        aria-activedescendant={suggestions[active] ? optionId(active) : undefined}
        autoComplete="off"
        className="pr-10"
        onChange={(event) => {
          show(event.target.value);
          onChange?.(event);
        }}
        onClick={(event) => {
          if (!open) show(event.currentTarget.value);
          onClick?.(event);
        }}
        onBlur={(event) => {
          setText(null);
          onBlur?.(event);
        }}
        onKeyDown={handleKeyDown}
      />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-text-secondary"
        strokeWidth={1.5}
      />
      <p role="status" className="sr-only">
        {status}
      </p>
      {open ? (
        <div
          // Keeps the focus, and so the list, while the mouse is used on it.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 animate-fade-in overflow-y-auto overscroll-contain rounded-md border border-border bg-surface p-1 shadow-overlay"
        >
          {suggestions.length === 0 ? (
            <p aria-hidden className="px-3 py-2 text-body text-text-secondary">
              {emptyText}
            </p>
          ) : (
            <div id={listId} role="listbox" aria-label={listLabel}>
              {suggestions.map(({ value, detail }, index) => (
                <div
                  key={value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  onClick={() => choose(value)}
                  onMouseMove={() => (index === active ? null : setActive(index))}
                  className={cn(
                    "flex min-h-touch cursor-pointer flex-col justify-center rounded-sm px-3 py-1",
                    index === active &&
                      "bg-brand-50 outline-2 -outline-offset-2 outline-brand-600 outline-solid",
                  )}
                >
                  <span className="text-body wrap-anywhere text-text">{value}</span>{" "}
                  {detail ? <span className="text-small text-text-secondary">{detail}</span> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
