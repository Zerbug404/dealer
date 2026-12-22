"use client";

import { Download, LoaderCircle } from "lucide-react";
import { useTransition } from "react";
import { exportCsv } from "@/modules/catalog/export-file";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";

type ExportResult =
  { ok: true; headers: string[]; rows: string[][] } | { ok: false; error: string };

/** Downloads rows from a server action as a CSV file. */
export function ExportButton({
  label,
  fileName,
  noun,
  load,
}: {
  label: string;
  fileName: string;
  /** What one row is, for the confirmation: "order", "customer". */
  noun: string;
  load: () => Promise<ExportResult>;
}) {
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
          const result = await load().catch(() => null);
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
          link.download = fileName;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          const count = result.rows.length;
          toast({
            tone: "success",
            title: `Exported ${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`,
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
      {pending ? "Exporting" : label}
    </Button>
  );
}
