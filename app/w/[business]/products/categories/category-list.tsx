"use client";

import { ArrowDown, ArrowUp, Ellipsis, Pencil, Tags, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import {
  createCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
  renameCategoryAction,
} from "@/modules/catalog/category-actions";
import { Button } from "@/ui/button";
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

type CategoryItem = { id: string; name: string; productCount: number; productsHref: string };

const count = new Intl.NumberFormat("en-US");
const maxName = 80;

function productsLabel(n: number) {
  return `${count.format(n)} ${n === 1 ? "product" : "products"}`;
}

/** Name input and button that add a category at the end of the list. */
export function AddCategoryForm({ slug }: { slug: string }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createCategoryAction(slug, name);
      if (result.ok) {
        setName("");
        toast({ tone: "success", title: "Category added" });
        router.refresh();
      } else {
        setError(result.error);
      }
      input.current?.focus();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <Field id="new-category" label="Name" error={error ?? undefined} className="flex-1">
        <Input
          ref={input}
          value={name}
          maxLength={maxName}
          autoComplete="off"
          placeholder="For example Phone cases"
          onChange={(event) => {
            setName(event.target.value);
            if (error) setError(null);
          }}
        />
      </Field>
      {/* Lines the button up with the input: label line (20 px) plus the field gap (8 px). */}
      <Button type="submit" disabled={pending} className="sm:mt-7">
        {pending ? "Adding" : "Add category"}
      </Button>
    </form>
  );
}

function RenameDialog({
  slug,
  category,
  open,
  onOpenChange,
}: {
  slug: string;
  category: CategoryItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const formId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await renameCategoryAction(slug, category.id, name);
      if (result.ok) {
        onOpenChange(false);
        toast({ tone: "success", title: "Category renamed" });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) {
          setName(category.name);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        title={`Rename ${category.name}`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameInput.current?.select();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} disabled={pending}>
              {pending ? "Saving" : "Save name"}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit}>
          <Field id={`${formId}-name`} label="Name" error={error ?? undefined}>
            <Input
              ref={nameInput}
              value={name}
              maxLength={maxName}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  slug,
  category,
  open,
  onOpenChange,
}: {
  slug: string;
  category: CategoryItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const keepButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deleteCategoryAction(slug, category.id);
      if (result.ok) {
        onOpenChange(false);
        toast({ tone: "success", title: "Category deleted" });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent
        title={`Delete ${category.name}?`}
        description={
          category.productCount > 0
            ? `Its ${productsLabel(category.productCount)} stay and move to No category.`
            : "No products use this category."
        }
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keepButton.current?.focus();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" ref={keepButton} disabled={pending}>
                Keep category
              </Button>
            </DialogClose>
            <Button variant="danger" onClick={remove} disabled={pending}>
              {pending ? "Deleting" : "Delete category"}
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

function CategoryRow({
  slug,
  category,
  first,
  last,
  moving,
  onMove,
}: {
  slug: string;
  category: CategoryItem;
  first: boolean;
  last: boolean;
  moving: boolean;
  onMove: (direction: "up" | "down") => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <li className="flex min-h-16 items-center gap-2 py-2 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-medium break-words text-text">{category.name}</span>
        {category.productCount > 0 ? (
          <Link
            href={category.productsHref}
            className="self-start rounded-sm text-small text-text-secondary tabular-nums underline-offset-2 hover:text-text hover:underline"
          >
            {productsLabel(category.productCount)}
          </Link>
        ) : (
          <span className="text-small text-text-secondary">No products</span>
        )}
      </div>
      <Button
        variant="ghost"
        aria-label={`Move ${category.name} up`}
        className="w-touch px-0 sm:w-10"
        data-move={`${category.id}-up`}
        disabled={first}
        onClick={() => {
          if (!moving) onMove("up");
        }}
      >
        <ArrowUp aria-hidden strokeWidth={1.5} />
      </Button>
      <Button
        variant="ghost"
        aria-label={`Move ${category.name} down`}
        className="w-touch px-0 sm:w-10"
        data-move={`${category.id}-down`}
        disabled={last}
        onClick={() => {
          if (!moving) onMove("down");
        }}
      >
        <ArrowDown aria-hidden strokeWidth={1.5} />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label={`Actions for ${category.name}`}
            className="w-touch px-0 sm:w-10"
          >
            <Ellipsis aria-hidden strokeWidth={1.5} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil aria-hidden strokeWidth={1.5} />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem tone="danger" onSelect={() => setDeleting(true)}>
            <Trash2 aria-hidden strokeWidth={1.5} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameDialog slug={slug} category={category} open={renaming} onOpenChange={setRenaming} />
      <DeleteDialog slug={slug} category={category} open={deleting} onOpenChange={setDeleting} />
    </li>
  );
}

/** The categories in display order, with move, rename and delete. */
export function CategoryList({ slug, categories }: { slug: string; categories: CategoryItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [moving, startMove] = useTransition();
  const refocus = useRef<{ id: string; direction: "up" | "down" } | null>(null);

  // Keep keyboard focus on the moved category's arrow, or its other arrow at the ends.
  useEffect(() => {
    const target = refocus.current;
    if (!target || moving) return;
    const other = target.direction === "up" ? "down" : "up";
    const button =
      document.querySelector<HTMLButtonElement>(
        `[data-move="${target.id}-${target.direction}"]:not(:disabled)`,
      ) ?? document.querySelector<HTMLButtonElement>(`[data-move="${target.id}-${other}"]`);
    button?.focus();
    refocus.current = null;
  }, [moving, categories]);

  function move(id: string, direction: "up" | "down") {
    refocus.current = { id, direction };
    startMove(async () => {
      const result = await moveCategoryAction(slug, id, direction);
      if (!result.ok) toast({ tone: "error", title: result.error });
      router.refresh();
    });
  }

  if (categories.length === 0) {
    return (
      <EmptyState
        icon={Tags}
        title="No categories yet"
        description="Add one above to group your products."
        className="py-8"
      />
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border" aria-label="Categories" aria-busy={moving}>
      {categories.map((category, index) => (
        <CategoryRow
          key={category.id}
          slug={slug}
          category={category}
          first={index === 0}
          last={index === categories.length - 1}
          moving={moving}
          onMove={(direction) => move(category.id, direction)}
        />
      ))}
    </ul>
  );
}
