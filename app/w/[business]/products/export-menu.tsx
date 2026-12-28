"use client";

import { ChevronDown, Download, LoaderCircle } from "lucide-react";
import { useTransition } from "react";
import { exportProductsAction } from "@/modules/catalog/export-actions";
import { exportCsv, exportXlsx, type ExportFormat } from "@/modules/catalog/export-file";
import { Button } from "@/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { useToast } from "@/ui/toast";

const failed = "The export did not finish. Try again.";
const count = new Intl.NumberFormat("en-US");

function save(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function plural(value: number, one: string, many: string) {
  return `${count.format(value)} ${value === 1 ? one : many}`;
}

/** Downloads the products matching the current filters as Excel or CSV. */
export function ExportMenu({
  slug,
  filters,
  filtered,
  timeZone,
}: {
  slug: string;
  filters: Record<string, string>;
  filtered: boolean;
  timeZone: string;
}) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  function run(format: ExportFormat) {
    if (pending) return;
    startTransition(async () => {
      try {
        let headers: string[] = [];
        const rows: string[][] = [];
        let products = 0;
        let closedPhotoLinks = false;
        let offset: number | null = 0;
        while (offset !== null) {
          const page = await exportProductsAction(slug, filters, offset);
          if (!page.ok) {
            toast({ tone: "error", title: page.error });
            return;
          }
          // Price list columns come from the lists at each call, so a list added,
          // renamed or deleted mid-export would shift cells under the wrong header.
          if (offset > 0 && page.headers.join("\u0000") !== headers.join("\u0000")) {
            toast({
              tone: "error",
              title: "Your price lists changed during the export. Export again.",
            });
            return;
          }
          headers = page.headers;
          if (page.totals) products = page.totals.products;
          rows.push(...page.rows);
          closedPhotoLinks ||= page.closedPhotoLinks;
          offset = page.nextOffset;
        }
        const date = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
        const name = `${slug}-products-${date}`;
        if (format === "csv") {
          const text = exportCsv(headers, rows);
          save(`${name}.csv`, new Blob([text], { type: "text/csv;charset=utf-8" }));
        } else {
          save(`${name}.xlsx`, await exportXlsx(headers, rows));
        }
        const title =
          products === rows.length
            ? `Exported ${plural(products, "product", "products")}`
            : `Exported ${plural(products, "product", "products")} (${plural(rows.length, "row", "rows")})`;
        toast({
          tone: "success",
          title,
          description: closedPhotoLinks
            ? "Photo links open only while a product is active and your store is open."
            : undefined,
        });
      } catch {
        toast({ tone: "error", title: failed });
      }
    });
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          aria-disabled={pending || undefined}
          aria-busy={pending || undefined}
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
          {pending ? "Exporting" : "Export"}
          <ChevronDown aria-hidden strokeWidth={1.5} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {filtered ? <DropdownMenuLabel>Filtered products</DropdownMenuLabel> : null}
        <DropdownMenuItem disabled={pending} onSelect={() => run("xlsx")}>
          Excel (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem disabled={pending} onSelect={() => run("csv")}>
          CSV (.csv)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
