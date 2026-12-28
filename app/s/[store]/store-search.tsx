"use client";

import { Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import { storeProductSearch } from "@/modules/storefront/rules";
import { controlClasses } from "@/ui/field";

/**
 * The store's one search, in the bar of every page. It looks through the whole store and
 * opens the product list. A plain GET form without JavaScript.
 */
export function StoreSearch({ slug, className }: { slug: string; className?: string }) {
  const router = useRouter();
  const applied = useSearchParams().get("q") ?? "";
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(applied);
  const [shown, setShown] = useState(applied);
  const [sent, setSent] = useState<string | null>(null);
  // Follows the address (Back, Clear filters), but keeps what was typed since this box's
  // own search.
  if (applied !== shown) {
    setShown(applied);
    if (applied !== sent) setText(applied);
    setSent(null);
  }
  const products = storePath(slug, "/products");
  return (
    <form
      role="search"
      action={products}
      method="get"
      className={cn("relative", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const search = text.trim();
        if (search !== applied) setSent(search);
        router.push(`${products}${storeProductSearch({ search })}`);
        // Puts the phone's keyboard away, so the results are not behind it.
        if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
      }}
    >
      <input
        ref={input}
        type="search"
        name="q"
        aria-label="Search products"
        maxLength={100}
        autoComplete="off"
        // The hint is drawn below: it is longer on wide screens. This keeps "empty" styleable.
        placeholder=" "
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={cn(controlClasses, "peer h-touch pr-10 pl-11")}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-2 left-11 hidden items-center text-body-lg text-text-secondary peer-placeholder-shown:flex sm:text-body"
      >
        <span className="truncate">
          Search this store<span className="hidden xl:inline"> by product, brand or SKU</span>
        </span>
      </span>
      <button
        type="submit"
        aria-label="Search"
        className="absolute top-0 left-0 flex size-touch items-center justify-center rounded-md text-text-secondary hover:text-text focus-visible:-outline-offset-2"
      >
        <Search aria-hidden className="size-5.5" strokeWidth={1.5} />
      </button>
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            input.current?.focus();
          }}
          className="absolute top-0 right-0 flex size-touch items-center justify-center rounded-md text-text-secondary hover:text-text focus-visible:-outline-offset-2"
        >
          <X aria-hidden className="size-5" strokeWidth={1.5} />
        </button>
      ) : null}
    </form>
  );
}
