"use client";

import {
  CircleAlert,
  CircleCheck,
  Download,
  FileSpreadsheet,
  RefreshCw,
  SkipForward,
  PackagePlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  finishImportAction,
  previewImportAction,
  saveImportBatchAction,
  startImportAction,
} from "@/modules/catalog/import-actions";
import {
  checkImport,
  errorReportCsv,
  importBatches,
  importFieldKeys,
  importFields,
  autoMapLists,
  mappingProblems,
  priceListHeader,
  maxImportRows,
  restoreMapping,
  saveMapping,
  type ImportFieldKey,
  type ImportMapping,
  type ImportRowError,
  type SavedImportMapping,
  type Sheet,
} from "@/modules/catalog/import-rules";
import {
  shortUnitCount,
  unitSample,
  withFullUnits,
  type UnitSample,
} from "@/modules/catalog/import-units";
import type { RowOutcome } from "@/modules/catalog/imports";
import type { ImportMode } from "@/modules/catalog/schema";
import { readSpreadsheet, SpreadsheetError } from "@/modules/catalog/spreadsheet";
import { unitName } from "@/modules/catalog/units";
import { orderSizeLines, perUnit } from "@/modules/storefront/price-lines";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Checkbox } from "@/ui/checkbox";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";
import { StatCard } from "@/ui/stat-card";
import type { SavedImages } from "@/modules/catalog/import-save";
import { addPhotosFromLinksAction } from "@/modules/catalog/image-link-actions";
import { addLinkedPhotos, type PhotoSummary } from "@/modules/catalog/linked-photos";
import { UnitOptions } from "../unit-options";
import { PhotoProgress, PhotoResults } from "./photo-links";

/** How this file's units are read (decision 0034). */
type UnitChoice = {
  /** The unit of new products when the file has no unit column. */
  newUnit: string;
  /** Whether to save "pc", "pcs" and "nos" as "piece". */
  fullWords: boolean;
};
type Loaded = { fileName: string; sheet: Sheet };
type Preview = {
  counts: Record<RowOutcome, number>;
  errors: ImportRowError[];
  report: string;
  /** One product read back in full, so a price for a whole pack is noticed. */
  sample: UnitSample | null;
};
type Step =
  | { name: "upload"; error?: string; reading?: boolean }
  | {
      name: "map";
      file: Loaded;
      mapping: ImportMapping;
      mode: ImportMode;
      units: UnitChoice;
      error?: string;
    }
  | {
      name: "checking";
      file: Loaded;
      mapping: ImportMapping;
      mode: ImportMode;
      units: UnitChoice;
      done: number;
      total: number;
    }
  | {
      name: "preview";
      file: Loaded;
      mapping: ImportMapping;
      mode: ImportMode;
      units: UnitChoice;
      preview: Preview;
      error?: string;
    }
  | { name: "importing"; file: Loaded; done: number; total: number }
  | { name: "photos"; file: Loaded; done: number; total: number }
  | { name: "done"; file: Loaded; preview: Preview; photos?: PhotoSummary };

/** The unit new products get when the file does not name one. */
function newUnitOf(mapping: ImportMapping, { newUnit }: UnitChoice): string | undefined {
  return mapping.unit === undefined ? newUnit.trim() || undefined : undefined;
}

/** The checked rows and the batches to send, with the seller's choice of units. */
function readRows(sheet: Sheet, mapping: ImportMapping, units: UnitChoice) {
  const checked = checkImport(sheet, mapping);
  const products = units.fullWords ? withFullUnits(checked.products) : checked.products;
  return { checked, products, batches: importBatches(products) };
}

const count = new Intl.NumberFormat("en-US");
const shownErrors = 50;

function mappingKey(slug: string) {
  return `dealer:import-mapping:${slug}`;
}

function loadSavedMapping(slug: string): SavedImportMapping | null {
  try {
    const text = window.localStorage.getItem(mappingKey(slug));
    const value: unknown = text ? JSON.parse(text) : null;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const saved: SavedImportMapping = {};
    for (const key of importFieldKeys) {
      const header = (value as Record<string, unknown>)[key];
      if (typeof header === "string" && header.length <= 200) saved[key] = header;
    }
    return saved;
  } catch {
    return null;
  }
}

function storeMapping(slug: string, saved: SavedImportMapping) {
  try {
    window.localStorage.setItem(mappingKey(slug), JSON.stringify(saved));
  } catch {
    // Private browsing or full storage: the mapping is just not remembered.
  }
}

function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function templateCsv() {
  const columns: ImportFieldKey[] = [
    "name",
    "sku",
    "option1Name",
    "option1Value",
    "option2Name",
    "option2Value",
    "retailPrice",
    "stockQty",
    "lowStockLevel",
    "barcode",
    "category",
    "brand",
    "unit",
    "packSize",
    "minOrderQty",
    "status",
    "description",
    "tag",
    "groupId",
    "imageUrls",
  ];
  const example = [
    "Classic T-shirt",
    "TSHIRT-BLK-M",
    "Size",
    "M",
    "Colour",
    "Black",
    "1500",
    "40",
    "5",
    "",
    "Clothing",
    "Acme",
    "piece",
    "1",
    "1",
    "active",
    "Soft cotton tee",
    "New",
    "",
    "",
  ];
  const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
  return `\uFEFF${[columns.map((key) => importFields[key].label), example].map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
}

function baseName(fileName: string) {
  return fileName.replace(/\.[^.]+$/, "").slice(0, 80) || "import";
}

function UploadStep({
  step,
  onFile,
}: {
  step: Extract<Step, { name: "upload" }>;
  onFile: (file: File) => void;
}) {
  const inputId = useId();
  return (
    <Card>
      <CardHeader
        title="Choose a file"
        description={`Excel (.xlsx) or CSV, up to 10 MB and ${count.format(maxImportRows)} rows. The first row must have the column names.`}
      />
      <CardBody className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-border-strong bg-bg px-6 py-10 text-center">
          <div className="flex size-12 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            <FileSpreadsheet aria-hidden className="size-6" strokeWidth={1.5} />
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-body font-medium text-text">Nothing is saved until you import.</p>
            <p className="text-small text-text-secondary">
              One row per product, or per variant for sizes and colours.
            </p>
          </div>
          <label
            htmlFor={inputId}
            className={buttonClasses({
              className: cn(
                "cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600",
                step.reading ? "pointer-events-none opacity-50" : null,
              ),
            })}
          >
            {step.reading ? "Reading file" : "Choose file"}
            <input
              id={inputId}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              disabled={step.reading}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onFile(file);
              }}
            />
          </label>
          <p role="alert" className="text-body text-danger empty:hidden">
            {step.error}
          </p>
        </div>
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => download("dealer-products-template.csv", templateCsv())}
        >
          <Download aria-hidden strokeWidth={1.5} />
          Download a template
        </Button>
      </CardBody>
    </Card>
  );
}

function sampleFor(sheet: Sheet, index: number | undefined) {
  if (index === undefined) return "";
  const row = sheet.rows.find((item) => (item.cells[index] ?? "").trim() !== "");
  return row ? (row.cells[index] ?? "").slice(0, 60) : "";
}

function MapStep({
  step,
  listNames,
  onChange,
  onUnits,
  onCheck,
  onRestart,
}: {
  step: Extract<Step, { name: "map" }>;
  listNames: string[];
  onChange: (mapping: ImportMapping, mode: ImportMode) => void;
  onUnits: (units: UnitChoice) => void;
  onCheck: () => void;
  onRestart: () => void;
}) {
  const { sheet, fileName } = step.file;
  const problems = mappingProblems(sheet.headers, step.mapping);
  const rows = sheet.rows.filter((row) => row.cells.some((cell) => cell.trim() !== "")).length;
  return (
    <Card>
      <CardHeader
        title="Match your columns"
        description={
          <span className="tabular-nums">
            {fileName} · {count.format(rows)} {rows === 1 ? "row" : "rows"}. We matched what we
            could; check the rest.
          </span>
        }
      />
      <CardBody className="flex flex-col gap-6">
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-body font-medium text-text">
            What should the import do?
          </legend>
          {(
            [
              [
                "upsert",
                "Add new and update existing",
                "New SKUs become products. Known SKUs are updated.",
              ],
              ["update_only", "Only update existing", "Rows with new SKUs are skipped."],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex cursor-pointer items-start gap-3">
              <input
                type="radio"
                name="import-mode"
                value={value}
                checked={step.mode === value}
                onChange={() => onChange(step.mapping, value)}
                className="size-5 accent-brand-600"
              />
              <span className="flex flex-col">
                <span className="text-body text-text">{label}</span>
                <span className="text-small text-text-secondary">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col divide-y divide-border border-y border-border">
            {importFieldKeys.map((key) => {
              const index = step.mapping[key];
              const selectId = `map-${key}`;
              const sample = sampleFor(sheet, index);
              return (
                <div
                  key={key}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <label htmlFor={selectId} className="text-body text-text sm:w-56 sm:shrink-0">
                    {importFields[key].label}
                    {key === "name" ? (
                      <span className="text-text-secondary"> (required)</span>
                    ) : null}
                  </label>
                  <Select
                    id={selectId}
                    aria-describedby={sample ? `${selectId}-sample` : undefined}
                    className="sm:w-64 sm:shrink-0"
                    value={index === undefined ? "" : String(index)}
                    onChange={(event) => {
                      const next = { ...step.mapping };
                      if (event.target.value === "") delete next[key];
                      else next[key] = Number(event.target.value);
                      onChange(next, step.mode);
                    }}
                  >
                    <option value="">Not in file</option>
                    {sheet.headers.map((header, position) => (
                      <option key={position} value={position}>
                        {header}
                      </option>
                    ))}
                  </Select>
                  <span
                    id={`${selectId}-sample`}
                    className="min-w-0 truncate text-small text-text-secondary"
                  >
                    {sample ? `Example: ${sample}` : null}
                  </span>
                </div>
              );
            })}
            {listNames.map((list) => {
              const mapped = step.mapping.lists;
              const index = mapped && Object.hasOwn(mapped, list) ? mapped[list] : undefined;
              const selectId = `map-list-${listNames.indexOf(list)}`;
              const sample = sampleFor(sheet, index);
              return (
                <div
                  key={list}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <label htmlFor={selectId} className="text-body text-text sm:w-56 sm:shrink-0">
                    {priceListHeader(list)}
                  </label>
                  <Select
                    id={selectId}
                    aria-describedby={
                      sample ? `${selectId}-sample map-lists-hint` : "map-lists-hint"
                    }
                    className="sm:w-64 sm:shrink-0"
                    value={index === undefined ? "" : String(index)}
                    onChange={(event) => {
                      // No prototype, so a list named like an object property is a plain key.
                      const lists: Record<string, number> = Object.assign(
                        Object.create(null),
                        step.mapping.lists,
                      );
                      if (event.target.value === "") delete lists[list];
                      else lists[list] = Number(event.target.value);
                      onChange({ ...step.mapping, lists }, step.mode);
                    }}
                  >
                    <option value="">Not in file</option>
                    {sheet.headers.map((header, position) => (
                      <option key={position} value={position}>
                        {header}
                      </option>
                    ))}
                  </Select>
                  <span
                    id={`${selectId}-sample`}
                    className="min-w-0 truncate text-small text-text-secondary"
                  >
                    {sample ? `Example: ${sample === "-" ? '"-"' : sample}` : null}
                  </span>
                </div>
              );
            })}
          </div>
          {listNames.length > 0 ? (
            <p id="map-lists-hint" className="text-small text-text-secondary">
              {
                'In price list columns, an empty cell keeps the current price and a cell with "-" removes it.'
              }
            </p>
          ) : null}
          <p className="text-small text-text-secondary">
            Every price in the file is for one unit, such as one piece or one box. Stock, pack size
            and minimum order count the same unit.
          </p>
        </div>

        <UnitStep step={step} onUnits={onUnits} />

        {problems.length > 0 || step.error ? (
          <ul role="alert" className="flex flex-col gap-1 text-body text-danger">
            {[...problems, ...(step.error ? [step.error] : [])].map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onRestart}>
            Choose another file
          </Button>
          <Button onClick={onCheck} disabled={problems.length > 0}>
            Check rows
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

/** What one price in the file covers: a unit for new products, or short forms written out. */
function UnitStep({
  step,
  onUnits,
}: {
  step: Extract<Step, { name: "map" }>;
  onUnits: (units: UnitChoice) => void;
}) {
  const { mapping, units, mode } = step;
  const { sheet } = step.file;
  const short = useMemo(
    () => (mapping.unit === undefined ? 0 : shortUnitCount(checkImport(sheet, mapping).products)),
    [sheet, mapping],
  );
  if (mapping.unit === undefined) {
    if (mode === "update_only") return null;
    const unit = units.newUnit.trim() || "piece";
    return (
      <>
        <Field
          id="new-unit"
          label="Unit for new products"
          hint={`Your file has no unit column, so new products will be sold by the ${unitName(unit)}. Saved products keep their unit.`}
          live
        >
          <Input
            list="new-unit-options"
            className="sm:w-64"
            value={units.newUnit}
            maxLength={20}
            onChange={(event) => onUnits({ ...units, newUnit: event.target.value })}
          />
        </Field>
        <UnitOptions id="new-unit-options" />
      </>
    );
  }
  if (short === 0) return null;
  return (
    <Checkbox
      id="full-units"
      label="Save pc, pcs and nos as piece"
      description={`${count.format(short)} ${short === 1 ? "product uses" : "products use"} a short form. Buyers read the unit after the price, as in “Rs 390 / piece”.`}
      checked={units.fullWords}
      onChange={(event) => onUnits({ ...units, fullWords: event.target.checked })}
    />
  );
}

function CheckingStep({ step }: { step: Extract<Step, { name: "checking" | "importing" }> }) {
  const saving = step.name === "importing";
  const verb = saving ? "Saved" : "Checked";
  const percent = step.total === 0 ? 0 : Math.round((step.done / step.total) * 100);
  return (
    <Card>
      <CardHeader
        title="Checking rows"
        description="Comparing your file with your saved products."
      />
      <CardBody className="flex flex-col gap-3">
        <div
          role="progressbar"
          aria-label={saving ? "Importing" : "Checking rows"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${verb} ${count.format(step.done)} of ${count.format(step.total)} rows`}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-brand-600 transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-small text-text-secondary tabular-nums">
          {verb} {count.format(step.done)} of {count.format(step.total)} rows
        </p>
      </CardBody>
    </Card>
  );
}

function PreviewStep({
  step,
  productsHref,
  onBack,
  onImport,
  onRestart,
}: {
  step: Extract<Step, { name: "preview" | "done" }>;
  productsHref: string;
  onBack: () => void;
  onImport: () => void;
  onRestart: () => void;
}) {
  const { counts, errors, report, sample } = step.preview;
  const finished = step.name === "done";
  const unitInFile = step.name === "preview" && step.mapping.unit !== undefined;
  const importable = counts.new + counts.updated;
  const shown = errors.slice(0, shownErrors);
  return (
    <div className="flex flex-col gap-6">
      {finished ? (
        <p role="status" className="text-body text-text">
          Import finished. {count.format(counts.new)} added, {count.format(counts.updated)} updated.
        </p>
      ) : null}
      <ul
        aria-label={finished ? "Import totals" : "Preview totals"}
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5"
      >
        <li>
          <StatCard icon={PackagePlus} label="New" value={count.format(counts.new)} />
        </li>
        <li>
          <StatCard icon={RefreshCw} label="Updated" value={count.format(counts.updated)} />
        </li>
        <li>
          <StatCard icon={CircleCheck} label="No change" value={count.format(counts.unchanged)} />
        </li>
        <li>
          <StatCard
            icon={SkipForward}
            label="Skipped"
            value={count.format(counts.skipped)}
            tone="warning"
          />
        </li>
        <li className="col-span-2 lg:col-span-1">
          <StatCard
            icon={CircleAlert}
            label="Errors"
            value={count.format(counts.error)}
            tone="danger"
          />
        </li>
      </ul>

      {!finished && sample ? (
        <section aria-label="What buyers will read">
          <Card>
            <CardHeader
              title="What buyers will read"
              description={
                unitInFile
                  ? "If this price is for a whole pack or box, change the price or the unit in your file."
                  : "If this price is for a whole pack or box, change the price in your file, or the unit under Change columns."
              }
            />
            <CardBody className="pt-3 sm:pt-3">
              <p className="text-body text-text tabular-nums">
                {sample.name}:{" "}
                <span className="whitespace-nowrap">{formatMoney(sample.price)}</span>{" "}
                {perUnit(sample.unit)}.
                {orderSizeLines(sample, sample.price).map(({ label, amount }) => (
                  <Fragment key={label}>
                    {" "}
                    {label}: <span className="whitespace-nowrap">{amount}</span>.
                  </Fragment>
                ))}
              </p>
            </CardBody>
          </Card>
        </section>
      ) : null}

      <Card>
        <CardHeader
          title={errors.length > 0 ? "Rows to fix" : "No errors"}
          description={
            errors.length > 0
              ? `${finished ? "These rows were not imported." : "These rows will not be imported."} ${errors.length > shownErrors ? `Showing the first ${shownErrors}; the report has all ${count.format(errors.length)}.` : "Fix them in your file, or download the report."}`
              : finished
                ? "Every row was imported."
                : "Every row can be imported. Nothing has been saved yet."
          }
        />
        {errors.length > 0 ? (
          <CardBody className="pt-4 pb-0">
            <Button
              variant="secondary"
              onClick={() => download(`${baseName(step.file.fileName)}-errors.csv`, report)}
            >
              <Download aria-hidden strokeWidth={1.5} />
              Download error report
            </Button>
          </CardBody>
        ) : null}
        {shown.length > 0 ? (
          <CardBody className="px-0 pb-0 sm:px-0">
            <table className="w-full text-left">
              <thead className="border-y border-border bg-bg text-small font-medium text-text-secondary">
                <tr>
                  <th scope="col" className="w-20 px-5 py-3 text-right font-medium">
                    Row
                  </th>
                  <th scope="col" className="px-5 py-3 font-medium">
                    Problem
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((error) => (
                  <tr key={`${error.line}-${error.message}`}>
                    <td className="px-5 py-3 text-right align-top text-body text-text tabular-nums">
                      {error.line}
                    </td>
                    <td className="px-5 py-3 text-body text-text">{error.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        ) : null}
      </Card>

      {step.name === "done" && step.photos ? <PhotoResults summary={step.photos} /> : null}

      {step.name === "preview" && step.error ? (
        <p role="alert" className="text-body text-danger">
          {step.error}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {finished ? (
          <>
            <Button variant="secondary" onClick={onRestart}>
              Import another file
            </Button>
            <Link href={productsHref} className={buttonClasses()}>
              View products
            </Link>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onRestart}>
              Choose another file
            </Button>
            <Button variant="secondary" onClick={onBack}>
              Change columns
            </Button>
            {importable > 0 ? (
              <Button onClick={onImport}>
                Import {count.format(importable)} {importable === 1 ? "row" : "rows"}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Upload, match columns and preview an import. Nothing is saved in these steps. */
export function ImportWizard({ slug, listNames }: { slug: string; listNames: string[] }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "upload" });
  const run = useRef(0);

  async function chooseFile(file: File) {
    setStep({ name: "upload", reading: true });
    try {
      const sheet = await readSpreadsheet(file, await file.arrayBuffer());
      const restored = restoreMapping(sheet.headers, loadSavedMapping(slug));
      const mapping = { ...restored, lists: autoMapLists(sheet.headers, listNames, restored) };
      setStep({
        name: "map",
        file: { fileName: file.name, sheet },
        mapping,
        mode: "upsert",
        units: { newUnit: "piece", fullWords: false },
      });
    } catch (error) {
      setStep({
        name: "upload",
        error:
          error instanceof SpreadsheetError
            ? error.message
            : "This file could not be read. Try saving it again.",
      });
    }
  }

  async function check(current: Extract<Step, { name: "map" }>) {
    const { file, mapping, mode, units } = current;
    storeMapping(slug, saveMapping(file.sheet.headers, mapping));
    const { checked, products: rowsRead, batches } = readRows(file.sheet, mapping, units);
    const newProductUnit = newUnitOf(mapping, units);
    const id = ++run.current;
    const counts: Record<RowOutcome, number> = {
      new: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      error: 0,
    };
    const errors = [...checked.errors];
    const newLines = new Set<number>();
    const total = batches.reduce(
      (sum, batch) => sum + batch.reduce((rows, product) => rows + product.variants.length, 0),
      0,
    );
    let done = 0;
    setStep({ name: "checking", file, mapping, mode, units, done, total });
    for (const products of batches) {
      let result: Awaited<ReturnType<typeof previewImportAction>>;
      try {
        result = await previewImportAction(slug, { mode, newProductUnit, products });
      } catch {
        result = {
          ok: false,
          error: "The check did not finish. Check your connection and try again.",
        };
      }
      if (run.current !== id) return;
      if (!result.ok) {
        setStep({ ...current, error: result.error });
        return;
      }
      for (const row of result.rows) {
        counts[row.outcome] += 1;
        if (row.outcome === "new") newLines.add(row.line);
        if (row.outcome === "error") errors.push({ line: row.line, message: row.message ?? "" });
      }
      done += products.reduce((rows, product) => rows + product.variants.length, 0);
      setStep({ name: "checking", file, mapping, mode, units, done, total });
    }
    counts.error += checked.errors.length;
    errors.sort((a, b) => a.line - b.line);
    setStep({
      name: "preview",
      file,
      mapping,
      mode,
      units,
      preview: {
        counts,
        errors,
        report: errorReportCsv(file.sheet, errors),
        sample: unitSample(rowsRead, newLines, newProductUnit ?? "piece"),
      },
    });
  }

  async function save(current: Extract<Step, { name: "preview" }>) {
    const { file, mapping, mode, units } = current;
    const { checked, batches } = readRows(file.sheet, mapping, units);
    const newProductUnit = newUnitOf(mapping, units);
    const total = batches.reduce(
      (sum, batch) => sum + batch.reduce((rows, product) => rows + product.variants.length, 0),
      0,
    );
    const id = ++run.current;
    const started = await startImportAction(slug, {
      fileName: file.fileName.slice(0, 255),
      mapping: saveMapping(file.sheet.headers, mapping),
      mode,
      totalRows: checked.rowCount,
    }).catch(() => ({ ok: false as const, error: "The import did not start. Try again." }));
    if (run.current !== id) return;
    if (!started.ok) {
      setStep({ ...current, error: started.error });
      return;
    }
    const counts: Record<RowOutcome, number> = {
      new: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      error: 0,
    };
    const errors = [...checked.errors];
    let done = 0;
    let unsent = 0;
    const linked: SavedImages[] = [];
    setStep({ name: "importing", file, done, total });
    for (const products of batches) {
      const rows = products.reduce((sum, product) => sum + product.variants.length, 0);
      let result: Awaited<ReturnType<typeof saveImportBatchAction>>;
      try {
        result = await saveImportBatchAction(slug, started.jobId, {
          mode,
          newProductUnit,
          products,
        });
      } catch {
        result = { ok: false, error: "This part of the import was not saved." };
      }
      if (run.current !== id) return;
      if (result.ok) {
        linked.push(...result.images);
        for (const row of result.rows) {
          counts[row.outcome] += 1;
          if (row.outcome === "error") errors.push({ line: row.line, message: row.message ?? "" });
        }
      } else {
        // Keep going: the rest can still save, and running the file again finishes these rows.
        unsent += rows;
        for (const product of products) {
          for (const variant of product.variants) {
            counts.error += 1;
            errors.push({
              line: variant.line,
              message: `${result.error} Import the file again to retry.`,
            });
          }
        }
      }
      done += rows;
      setStep({ name: "importing", file, done, total });
    }
    await finishImportAction(slug, started.jobId, checked.errors.length + unsent).catch(() => null);
    if (run.current !== id) return;
    let photos: PhotoSummary | undefined;
    if (linked.length > 0) {
      photos = await addLinkedPhotos(
        (batch) => addPhotosFromLinksAction(slug, batch),
        linked,
        (photoDone, photoTotal) => {
          if (run.current === id) {
            setStep({ name: "photos", file, done: photoDone, total: photoTotal });
          }
        },
        () => run.current !== id,
      );
      if (run.current !== id) return;
    }
    counts.error += checked.errors.length;
    errors.sort((a, b) => a.line - b.line);
    router.refresh();
    setStep({
      name: "done",
      file,
      preview: { counts, errors, report: errorReportCsv(file.sheet, errors), sample: null },
      photos,
    });
  }

  function restart() {
    run.current += 1;
    setStep({ name: "upload" });
  }

  return (
    <>
      <ol aria-label="Import steps" className="flex flex-wrap gap-x-6 gap-y-2 text-small">
        {(
          [
            ["upload", "1. Choose file"],
            ["map", "2. Match columns"],
            ["preview", "3. Preview"],
            ["done", "4. Import"],
          ] as const
        ).map(([name, label]) => {
          const current =
            step.name === name ||
            (name === "preview" && step.name === "checking") ||
            (name === "done" && (step.name === "importing" || step.name === "photos"));
          return (
            <li
              key={name}
              aria-current={current ? "step" : undefined}
              className={current ? "font-semibold text-brand-600" : "text-text-secondary"}
            >
              {label}
            </li>
          );
        })}
      </ol>
      {step.name === "upload" ? <UploadStep step={step} onFile={chooseFile} /> : null}
      {step.name === "map" ? (
        <MapStep
          step={step}
          listNames={listNames}
          onChange={(mapping, mode) => setStep({ ...step, mapping, mode, error: undefined })}
          onUnits={(units) => setStep({ ...step, units })}
          onCheck={() => void check(step)}
          onRestart={restart}
        />
      ) : null}
      {step.name === "checking" || step.name === "importing" ? <CheckingStep step={step} /> : null}
      {step.name === "photos" ? <PhotoProgress done={step.done} total={step.total} /> : null}
      {step.name === "preview" || step.name === "done" ? (
        <PreviewStep
          step={step}
          productsHref={`/w/${slug}/products`}
          onBack={() => {
            if (step.name === "preview") {
              const { file, mapping, mode, units } = step;
              setStep({ name: "map", file, mapping, mode, units });
            }
          }}
          onImport={() => {
            if (step.name === "preview") void save(step);
          }}
          onRestart={restart}
        />
      ) : null}
    </>
  );
}
