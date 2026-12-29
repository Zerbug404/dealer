"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import {
  maxSearchLength,
  minSearchLength,
  type SearchGroup,
  type SearchResult,
} from "@/lib/workspace-search";
import { Button } from "@/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/ui/dialog";
import { Input } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { mayLeavePage } from "@/ui/unsaved-guard";

const typingPauseMs = 200;

/** True where "/" is a character someone is typing, or another dialog or menu is open. */
function isBusy(target: EventTarget | null) {
  return (
    (target instanceof HTMLElement &&
      (target.isContentEditable || target.matches("input, textarea, select"))) ||
    document.querySelector("[role=dialog], [role=menu]") !== null
  );
}

type Answer = { text: string; groups: SearchGroup[] } | { text: string; failed: true };

/** Finds products, orders and customers of the business. "/" or Ctrl+K opens it. */
export function WorkspaceSearch({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut =
        event.key === "/" ||
        (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey) && !event.altKey);
      if (!shortcut || event.defaultPrevented) return;
      // Ctrl+K works while typing on the page; neither opens over another dialog.
      if (isBusy(event.key === "/" ? event.target : null)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        aria-keyshortcuts="/ Control+K Meta+K"
        className="flex size-touch items-center justify-center gap-2 rounded-md text-body text-text transition-colors hover:bg-muted lg:h-10 lg:w-80 lg:justify-start lg:border lg:border-border-strong lg:px-3 lg:text-text-secondary"
      >
        <Search aria-hidden className="size-5 shrink-0" strokeWidth={1.5} />
        <span className="sr-only lg:not-sr-only">Search products, orders, customers</span>
        <kbd
          aria-hidden
          className="ml-auto hidden rounded-sm border border-border px-2 font-sans text-caption lg:inline"
        >
          /
        </kbd>
      </DialogTrigger>
      <DialogContent
        title="Search"
        phoneEdge="top"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
        }}
      >
        <SearchPanel slug={slug} input={input} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function SearchPanel({
  slug,
  input,
  onDone,
}: {
  slug: string;
  input: React.RefObject<HTMLInputElement | null>;
  onDone: () => void;
}) {
  const router = useRouter();
  const listId = useId();
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const wanted = text.trim();
  const ready = wanted.length >= minSearchLength;

  useEffect(() => {
    if (!ready) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/w/${encodeURIComponent(slug)}/search?q=${encodeURIComponent(wanted)}`,
          { signal: request.signal },
        );
        if (!response.ok) throw new Error(`Search answered ${response.status}`);
        const { groups } = (await response.json()) as { groups: SearchGroup[] };
        setAnswer({ text: wanted, groups });
      } catch {
        if (request.signal.aborted) return;
        setAnswer({ text: wanted, failed: true });
      }
      setActive(0);
    }, typingPauseMs);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [slug, wanted, ready, attempt]);

  // The last results stay while the next ones load, so the list does not flicker.
  const groups = ready && answer && "groups" in answer ? answer.groups : [];
  const failed = ready && answer !== undefined && "failed" in answer && answer.text === wanted;
  const searching = ready && answer?.text !== wanted;
  const results = groups.flatMap((group) => group.results);
  const optionId = (index: number) => `${listId}-${index}`;

  function choose(result: SearchResult | undefined) {
    if (!result) return;
    onDone();
    if (mayLeavePage(result.href)) router.push(result.href);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      // Never opens a result of the text before this one.
      if (!searching) choose(results[active]);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || results.length === 0) return;
    event.preventDefault();
    const next = (active + step + results.length) % results.length;
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  const status = failed
    ? ""
    : searching
      ? "Searching"
      : ready
        ? results.length === 0
          ? "Nothing found"
          : `${results.length} ${results.length === 1 ? "result" : "results"}`
        : "";

  return (
    <div className="flex flex-col gap-3 pt-1">
      <Input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search products, orders and customers"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={results.length > 0 ? optionId(active) : undefined}
        autoComplete="off"
        placeholder="Products, orders or customers"
        maxLength={maxSearchLength}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <p role="status" className="sr-only">
        {status}
      </p>
      {/* A fixed height, so the dialog does not jump as results come and go. */}
      <div className="h-80 overflow-y-auto sm:h-96">
        <div id={listId} role="listbox" aria-label="Results" aria-busy={searching}>
          {groups.map((group, groupIndex) => {
            const before = groups
              .slice(0, groupIndex)
              .reduce((sum, item) => sum + item.results.length, 0);
            return (
              <div
                key={group.label}
                role="group"
                aria-labelledby={`${listId}-${group.label}`}
                className="pb-3"
              >
                <p
                  id={`${listId}-${group.label}`}
                  className="px-3 py-1 text-small font-medium text-text-secondary"
                >
                  {group.label}
                </p>
                {group.results.map((result, index) => {
                  const position = before + index;
                  const selected = position === active;
                  return (
                    <div
                      key={result.id}
                      id={optionId(position)}
                      role="option"
                      aria-selected={selected}
                      onClick={() => choose(result)}
                      onMouseMove={() => (selected ? null : setActive(position))}
                      className={cn(
                        "flex min-h-touch cursor-pointer flex-col justify-center rounded-sm px-3 py-1",
                        selected && "bg-brand-50",
                      )}
                    >
                      <span
                        className={cn(
                          "truncate text-body text-text",
                          result.titleIsCode && "font-mono",
                        )}
                      >
                        {result.title}
                      </span>
                      {result.code || result.detail ? (
                        <span className="truncate text-small text-text-secondary">
                          {result.code ? <span className="font-mono">{result.code}</span> : null}
                          {result.code && result.detail ? " · " : null}
                          {result.detail}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        {failed ? (
          <div className="flex flex-col items-start gap-3 px-3 py-2">
            <p role="alert" className="text-body text-text-secondary">
              Search did not work. Check your connection, wait a moment and try again.
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                input.current?.focus();
                setAnswer(undefined);
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : results.length > 0 ? null : searching ? (
          <div className="flex flex-col gap-4 px-3 py-2">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex flex-col gap-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-32" />
              </div>
            ))}
          </div>
        ) : (
          <p className="px-3 py-2 text-body text-text-secondary">
            {ready
              ? `Nothing matches "${wanted}". Try part of a name, a SKU, an order number or a phone number.`
              : "Find a product by name or SKU, an order by number, name or phone, or a customer by name."}
          </p>
        )}
      </div>
    </div>
  );
}
