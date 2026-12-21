"use client";

import { Download, LoaderCircle } from "lucide-react";
import { useTransition } from "react";
import { exportCsv } from "@/modules/catalog/export-file";
import { exportOrdersAction } from "@/modules/orders/list-actions";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";

type Filters = { status?: string; q?: string; from?: string; to?: string };

/** Downloads the orders matching the current tab and filters as CSV. */
export function ExportOrdersButton({ slug, filters }: { slug: string; filters: Filters }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      onClick={() => {
        if (pending) return;
        startTransition(async () => {
          const result = await exportOrdersAction(slug, filters).catch(() => null);
          if (!result) {
            toast({ tone: "error", title: "The export did not finish. Try again." });
            return;
          }
          if (!result.ok) {
            toast({ tone: "error", title: result.error });
            return;
          }
          const blob = new Blob([exportCsv(result.headers, result.rows)], {
            type: "text/csv;charset=utf-8",
          });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `${slug}-orders.csv`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          const count = result.rows.length;
          toast({
            tone: "success",
            title:
              count === 1 ? "Exported 1 order" : `Exported ${count.toLocaleString("en-US")} orders`,
          });
        });
      }}
    >
      {pending ? (
        <LoaderCircle
          aria-hidden
          strokeWidth={1.5}
          className="animate-spin motion-reduce:animate-none"
        />
      ) : (
        <Download aria-hidden strokeWidth={1.5} />
      )}
      {pending ? "Exporting" : "Export CSV"}
    </Button>
  );
}
