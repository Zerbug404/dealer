"use client";

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { deleteProductAction } from "@/modules/catalog/actions";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { useToast } from "@/ui/toast";

type RowActionsProps = { slug: string; productId: string; name: string; editHref: string };

/** The menu at the end of a product row: edit, or delete after a confirmation. */
export function RowActions({ slug, productId, name, editHref }: RowActionsProps) {
  const router = useRouter();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const keepButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deleteProductAction(slug, productId);
      if (result.ok) {
        setConfirming(false);
        toast({ tone: "success", title: "Product deleted" });
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label={`Actions for ${name}`}
            className="w-touch px-0 sm:w-10"
          >
            <Ellipsis aria-hidden strokeWidth={1.5} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem asChild>
            <Link href={editHref} scroll={false}>
              <Pencil aria-hidden strokeWidth={1.5} />
              Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem tone="danger" onSelect={() => setConfirming(true)}>
            <Trash2 aria-hidden strokeWidth={1.5} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          title={`Delete ${name}?`}
          onOpenAutoFocus={(event) => {
            // Start on the safe choice.
            event.preventDefault();
            keepButton.current?.focus();
          }}
          description="The product and all its variants are removed. This cannot be undone."
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" ref={keepButton}>
                  Keep product
                </Button>
              </DialogClose>
              <Button variant="danger" onClick={remove} disabled={pending}>
                {pending ? "Deleting" : "Delete product"}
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
    </>
  );
}
