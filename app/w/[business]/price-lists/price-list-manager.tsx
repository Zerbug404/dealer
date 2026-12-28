"use client";

import { Ellipsis, Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { formatMoney, takePercentOff } from "@/lib/money";
import {
  createPriceListAction,
  deletePriceListAction,
  updatePriceListAction,
  type PriceListField,
} from "@/modules/pricing/actions";
import {
  maxPriceListLabelLength,
  maxPriceListNameLength,
  type PriceListForm,
} from "@/modules/pricing/input";
import type { PriceListRow as StoredList } from "@/modules/pricing/price-lists";
import { formatPercentOff, parsePercentOff, priceListHue } from "@/modules/pricing/rules";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Dialog, DialogClose, DialogContent } from "@/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { useToast } from "@/ui/toast";

/** A list with how many approved buyers use it. */
export type PriceListRow = StoredList & { buyers: number };

const count = new Intl.NumberFormat("en-US");
const example = 100_000; // Rs 1,000, for the percentage hint.

function ruleSummary(list: PriceListRow) {
  const parts = [
    list.percentOffBp === null
      ? "Entered prices"
      : `${formatPercentOff(list.percentOffBp)} off Retail`,
  ];
  if (list.enteredPrices > 0) {
    const n = list.enteredPrices;
    parts.push(`${count.format(n)} entered ${n === 1 ? "price" : "prices"}`);
  }
  if (list.showRetailStrike) parts.push("Retail crossed out");
  if (list.buyers > 0) {
    parts.push(`${count.format(list.buyers)} ${list.buyers === 1 ? "buyer" : "buyers"}`);
  }
  return parts.join(" · ");
}

function formOf(list: PriceListRow | null): PriceListForm {
  return {
    name: list?.name ?? "",
    label: list?.label ?? "",
    rule: list?.percentOffBp == null ? "entered" : "percent",
    percentOff:
      list?.percentOffBp == null ? "" : formatPercentOff(list.percentOffBp).replace(" %", ""),
    showRetailStrike: list?.showRetailStrike ?? false,
  };
}

function PriceListDialog({
  slug,
  list,
  open,
  onOpenChange,
}: {
  slug: string;
  /** The list to edit, or null to create one. */
  list: PriceListRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<PriceListForm>(() => formOf(list));
  const [error, setError] = useState<{ message: string; field?: PriceListField } | null>(null);
  const [pending, startTransition] = useTransition();
  // Start from the saved values each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(formOf(list));
      setError(null);
    }
  }

  function change(next: Partial<PriceListForm>) {
    setForm((current) => ({ ...current, ...next }));
    setError(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = list
        ? await updatePriceListAction(slug, list.id, form)
        : await createPriceListAction(slug, form);
      if (result.ok) {
        onOpenChange(false);
        toast({ tone: "success", title: list ? "Price list saved" : "Price list added" });
        router.refresh();
      } else {
        setError({ message: result.error, field: result.field });
        if (result.field) document.getElementById(`${formId}-${result.field}`)?.focus();
      }
    });
  }

  const fieldError = (field: PriceListField) =>
    error?.field === field ? error.message : undefined;
  const basisPoints = form.rule === "percent" ? parsePercentOff(form.percentOff) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        title={list ? `Edit ${list.name}` : "New price list"}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameInput.current?.focus();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} disabled={pending}>
              {pending ? "Saving" : list ? "Save price list" : "Add price list"}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Field id={`${formId}-name`} label="Name" error={fieldError("name")}>
            <Input
              ref={nameInput}
              value={form.name}
              maxLength={maxPriceListNameLength}
              autoComplete="off"
              placeholder="For example Reseller"
              onChange={(event) => change({ name: event.target.value })}
            />
          </Field>
          <Field
            id={`${formId}-label`}
            label="Label for buyers"
            hint="Shown next to the price. Leave empty to use the name."
            error={fieldError("label")}
          >
            <Input
              value={form.label}
              maxLength={maxPriceListLabelLength}
              autoComplete="off"
              placeholder="For example Reseller price"
              onChange={(event) => change({ label: event.target.value })}
            />
          </Field>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-body font-medium text-text">Prices in this list</legend>
            {(
              [
                ["entered", "Entered prices", "Set a price per product. Others show Retail."],
                ["percent", "Percentage off Retail", "Entered prices still come first."],
              ] as const
            ).map(([rule, label, description]) => (
              <label key={rule} className="flex min-h-touch cursor-pointer items-start gap-3 py-2">
                <input
                  type="radio"
                  name={`${formId}-rule`}
                  value={rule}
                  checked={form.rule === rule}
                  onChange={() => change({ rule })}
                  aria-labelledby={`${formId}-${rule}-label`}
                  aria-describedby={`${formId}-${rule}-description`}
                  className="mt-0.5 size-5 shrink-0 cursor-pointer accent-brand-600"
                />
                <span className="flex flex-col">
                  <span id={`${formId}-${rule}-label`} className="text-body text-text">
                    {label}
                  </span>
                  <span
                    id={`${formId}-${rule}-description`}
                    className="text-small text-text-secondary"
                  >
                    {description}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {form.rule === "percent" ? (
            <Field
              id={`${formId}-percentOff`}
              label="Percentage off"
              live
              hint={
                basisPoints === null
                  ? "From 0.01 to 99.99."
                  : `A ${formatMoney(example)} product shows at ${formatMoney(takePercentOff(example, basisPoints))}.`
              }
              error={fieldError("percentOff")}
            >
              <Input
                value={form.percentOff}
                inputMode="decimal"
                autoComplete="off"
                placeholder="20"
                onChange={(event) => change({ percentOff: event.target.value })}
              />
            </Field>
          ) : null}
          <Checkbox
            id={`${formId}-strike`}
            label="Show Retail crossed out"
            description="Buyers see the Retail price crossed out next to theirs."
            checked={form.showRetailStrike}
            onChange={(event) => change({ showRetailStrike: event.target.checked })}
            className="py-0"
          />
          {error && !error.field ? (
            <p role="alert" className="text-body text-danger">
              {error.message}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  slug,
  list,
  open,
  onOpenChange,
}: {
  slug: string;
  list: PriceListRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const keepButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deletePriceListAction(slug, list.id);
      if (result.ok) {
        onOpenChange(false);
        toast({ tone: "success", title: "Price list deleted" });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  const n = list.enteredPrices;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        title={`Delete ${list.name}?`}
        description={
          n > 0
            ? `Its ${count.format(n)} entered ${n === 1 ? "price is" : "prices are"} deleted too.`
            : "No products have an entered price in this list."
        }
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keepButton.current?.focus();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" ref={keepButton} disabled={pending}>
                Keep price list
              </Button>
            </DialogClose>
            <Button variant="danger" onClick={remove} disabled={pending}>
              {pending ? "Deleting" : "Delete price list"}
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

function ListRow({ slug, list }: { slug: string; list: PriceListRow }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <li className="flex min-h-16 items-center gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body font-medium break-words text-text">{list.name}</span>
          <span data-accent={priceListHue(list.position)} className="contents">
            <Badge tone="accent">{list.label}</Badge>
          </span>
        </div>
        <span className="text-small text-text-secondary tabular-nums">{ruleSummary(list)}</span>
      </div>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label={`Actions for ${list.name}`}
            className="w-touch px-0 sm:w-10"
          >
            <Ellipsis aria-hidden strokeWidth={1.5} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil aria-hidden strokeWidth={1.5} />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem tone="danger" onSelect={() => setDeleting(true)}>
            <Trash2 aria-hidden strokeWidth={1.5} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PriceListDialog slug={slug} list={list} open={editing} onOpenChange={setEditing} />
      <DeleteDialog slug={slug} list={list} open={deleting} onOpenChange={setDeleting} />
    </li>
  );
}

/** Retail first, then the owner's lists, with create, edit and delete. */
export function PriceListManager({ slug, lists }: { slug: string; lists: PriceListRow[] }) {
  const [creating, setCreating] = useState(false);
  const others = lists.filter((list) => !list.isRetail);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-3xl flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Price lists</h1>
          <p className="text-body text-text-secondary">
            Offer your products at different prices to different kinds of buyer. Guests always see
            Retail. Every list price is for the same unit as the product’s Retail price.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden strokeWidth={1.5} />
          New price list
        </Button>
      </div>
      <PriceListDialog slug={slug} list={null} open={creating} onOpenChange={setCreating} />

      <Card className="max-w-3xl">
        <CardHeader
          title="Your price lists"
          description={
            <span className="tabular-nums">
              {count.format(lists.length)} {lists.length === 1 ? "list" : "lists"}
            </span>
          }
        />
        <CardBody>
          <ul className="flex flex-col divide-y divide-border" aria-label="Price lists">
            <li className="flex min-h-16 items-center gap-2 pb-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body font-medium text-text">Retail</span>
                  <Badge tone="neutral">Standard</Badge>
                </div>
                <span className="text-small text-text-secondary">
                  Each product&apos;s own price. Everyone without trade access sees it.
                </span>
              </div>
            </li>
            {others.map((list) => (
              <ListRow key={list.id} slug={slug} list={list} />
            ))}
          </ul>
          {others.length === 0 ? (
            <EmptyState
              icon={Tags}
              title="No trade price lists yet"
              description="Add one for resellers or wholesale buyers, with its own prices or a percentage off Retail."
              className="border-t border-border pt-8 pb-2"
            />
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
