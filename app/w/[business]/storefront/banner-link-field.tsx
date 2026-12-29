"use client";

import { useEffect, useState } from "react";
import { minSearchLength, type SearchGroup } from "@/lib/workspace-search";
import { maxBannerLabelLength, maxBannerLinkLength } from "@/modules/accounts/settings";
import {
  bannerTargetLink,
  readBannerTarget,
  type BannerTarget,
} from "@/modules/storefront/banner-target";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";

/** What a banner can lead to in this store. */
export type BannerTargets = {
  /** Categories buyers can open now. */
  categories: { slug: string; name: string }[];
  /** The names of products that stored banners lead to, by id. */
  products: Record<string, { name: string; hidden: boolean }>;
};

export type BannerKind = BannerTarget["kind"];
const kindLabels: Record<BannerKind, string> = {
  none: "Nothing",
  products: "All products",
  category: "A category",
  product: "A product",
  address: "A web address",
};

type Props = {
  slug: string;
  /** The slide's place in the list, for ids. */
  index: number;
  link: string;
  label: string;
  /** The kind picked here, which may not have a category, product or address yet. */
  picked: BannerKind | undefined;
  onPicked: (kind: BannerKind | undefined) => void;
  targets: BannerTargets;
  errors: { link?: string; label?: string };
  onChange: (change: { link?: string; label?: string }) => void;
  /** The person left a field, so its problems may show. */
  onChecked: () => void;
};

/** Where a banner leads and what its button says. */
export function BannerLinkField({
  slug,
  index,
  link,
  label,
  picked,
  onPicked,
  targets,
  errors,
  onChange,
  onChecked,
}: Props) {
  const target = readBannerTarget(slug, link);
  const [products, setProducts] = useState(targets.products);
  const kind = picked ?? target.kind;
  const id = `banner-link-${index}`;

  function pickKind(next: BannerKind) {
    const ready = next === "none" || next === "products";
    onPicked(ready ? undefined : next);
    onChange({
      link: ready ? bannerTargetLink(slug, { kind: next }) : "",
      label: next === "none" ? "" : label || "Shop now",
    });
  }

  return (
    <div className="grid items-start gap-x-4 gap-y-3 sm:grid-cols-3">
      <Field id={`banner-kind-${index}`} label="Opens">
        <Select value={kind} onChange={(event) => pickKind(event.target.value as BannerKind)}>
          {(Object.keys(kindLabels) as BannerKind[])
            .filter((option) => option !== "category" || kind === option || targets.categories[0])
            .map((option) => (
              <option key={option} value={option}>
                {kindLabels[option]}
              </option>
            ))}
        </Select>
      </Field>
      {kind === "category" ? (
        <Field id={id} label="Category" error={errors.link}>
          <Select
            value={target.kind === "category" ? target.slug : ""}
            onChange={(event) =>
              onChange({
                link: bannerTargetLink(slug, { kind: "category", slug: event.target.value }),
              })
            }
            onBlur={onChecked}
          >
            {target.kind !== "category" ? (
              <option value="" disabled>
                Choose a category
              </option>
            ) : targets.categories.some((category) => category.slug === target.slug) ? null : (
              <option value={target.slug}>{target.slug} (not in your store now)</option>
            )}
            {targets.categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : kind === "product" ? (
        <ProductPicker
          slug={slug}
          id={id}
          chosen={target.kind === "product" ? productText(products[target.id]) : null}
          error={errors.link}
          onChoose={(product) => {
            // Stays a product while another is looked for.
            onPicked("product");
            if (!product) return onChange({ link: "" });
            setProducts((current) => ({
              ...current,
              [product.id]: { name: product.title, hidden: false },
            }));
            onChange({ link: bannerTargetLink(slug, { kind: "product", id: product.id }) });
          }}
        />
      ) : kind === "address" ? (
        <Field
          id={id}
          label="Web address"
          hint="Starts with https://, or a page of your store."
          error={errors.link}
        >
          <Input
            // Text, not type="url": a store path like /acme/about is allowed.
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={link}
            maxLength={maxBannerLinkLength}
            onChange={(event) => {
              // Stays an address while typing passes through a page of the store.
              onPicked("address");
              onChange({ link: event.target.value });
            }}
            onBlur={onChecked}
          />
        </Field>
      ) : null}
      {kind === "none" ? null : (
        <Field
          id={`banner-label-${index}`}
          label="Button text"
          hint="On the picture on computers, under it on phones."
          error={errors.label}
        >
          <Input
            value={label}
            maxLength={maxBannerLabelLength}
            onChange={(event) => onChange({ label: event.target.value })}
            onBlur={onChecked}
          />
        </Field>
      )}
    </div>
  );
}

function productText(product: BannerTargets["products"][string] | undefined): string {
  if (!product) return "This product is no longer in your store";
  return product.hidden ? `${product.name} (hidden from buyers)` : product.name;
}

type Found = { id: string; title: string; code?: string };

/** Finds one product by name or SKU with the workspace search. */
function ProductPicker({
  slug,
  id,
  chosen,
  error,
  onChoose,
}: {
  slug: string;
  id: string;
  /** The chosen product's name. */
  chosen: string | null;
  error?: string;
  onChoose: (product: Found | null) => void;
}) {
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<{ text: string; found: Found[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const wanted = text.trim();
  const ready = chosen === null && wanted.length >= minSearchLength;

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
        const products = groups.find((group) => group.label === "Products")?.results ?? [];
        // Buyers can't open a hidden product.
        setAnswer({ text: wanted, found: products.filter((item) => item.detail !== "Hidden") });
      } catch {
        if (!request.signal.aborted) setAnswer({ text: wanted, found: null });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [slug, wanted, ready, attempt]);

  if (chosen !== null) {
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-body font-medium text-text">Product</span>
        <div className="flex min-h-touch items-center gap-2 sm:min-h-10">
          <span className="min-w-0 flex-1 text-body break-words text-text">{chosen}</span>
          <Button
            variant="secondary"
            aria-label="Change product"
            onClick={() => {
              setText("");
              setAnswer(null);
              onChoose(null);
              requestAnimationFrame(() => document.getElementById(id)?.focus());
            }}
          >
            Change
          </Button>
        </div>
      </div>
    );
  }
  function again() {
    setAnswer(null);
    setAttempt((count) => count + 1);
  }
  const current = ready && answer?.text === wanted ? answer : null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Field id={id} label="Product" hint="Type a name or SKU." error={error}>
        <Input
          type="search"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Enter looks for the product; it must not save the page.
            if (event.key !== "Enter") return;
            event.preventDefault();
            again();
          }}
        />
      </Field>
      <p role="status" className={current?.found?.length ? "sr-only" : "text-small text-text"}>
        {!current
          ? ready
            ? "Searching"
            : ""
          : current.found === null
            ? "The search did not work."
            : current.found.length === 0
              ? "No active product found."
              : `${current.found.length} found`}
      </p>
      {current?.found === null ? (
        <Button variant="secondary" className="self-start" onClick={again}>
          Try again
        </Button>
      ) : null}
      {current?.found?.length ? (
        <ul aria-label="Products found" className="rounded-md border border-border p-1">
          {current.found.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => {
                  onChoose(product);
                  requestAnimationFrame(() =>
                    document.getElementById(id.replace("link", "label"))?.focus(),
                  );
                }}
                className="flex min-h-touch w-full flex-col justify-center rounded-sm px-3 py-1 text-left hover:bg-muted"
              >
                <span className="text-body wrap-anywhere text-text">{product.title}</span>
                {product.code ? (
                  <span className="font-mono text-small text-text-secondary">{product.code}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
