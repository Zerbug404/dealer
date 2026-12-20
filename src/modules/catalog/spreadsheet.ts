// Reads an uploaded .xlsx or .csv file into header and row text, in the browser.
// The file itself never leaves the browser (docs/decisions/0008).
import { maxImportColumns, maxImportFileBytes, maxImportRows, type Sheet } from "./import-rules";

export class SpreadsheetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpreadsheetError";
  }
}

export type SpreadsheetKind = "xlsx" | "csv";

/** The kind of file from its name, or null when it is not supported. */
export function spreadsheetKind(fileName: string): SpreadsheetKind | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv")) return "csv";
  return null;
}

/** Rows with content read; one past the import limit, so the check can say the file is too long. */
const readLimit = maxImportRows + 1;

function hasText(cells: string[]): boolean {
  return cells.some((value) => value.trim() !== "");
}

function finish(headerCells: string[], rows: Sheet["rows"]): Sheet {
  let width = headerCells.length;
  while (width > 0 && headerCells[width - 1]!.trim() === "") width -= 1;
  if (width === 0) throw new SpreadsheetError("The first row has no column names.");
  if (width > maxImportColumns) {
    throw new SpreadsheetError(`Use a file with up to ${maxImportColumns} columns.`);
  }
  const headers = headerCells.slice(0, width).map((header, index) => {
    const text = header.replace(/\s+/g, " ").trim();
    return text || `Column ${index + 1}`;
  });
  let end = rows.length;
  while (end > 0 && rows[end - 1]!.cells.every((value) => value.trim() === "")) end -= 1;
  return {
    headers,
    rows: rows.slice(0, end).map((row) => ({ line: row.line, cells: row.cells.slice(0, width) })),
  };
}

function readCsv(bytes: ArrayBuffer, Papa: typeof import("papaparse")): Sheet {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Excel saves CSV in Windows-1252.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: false });
  const quote = parsed.errors.find((error) => error.type === "Quotes");
  if (quote) {
    throw new SpreadsheetError(
      `A quote mark is not closed near row ${(quote.row ?? 0) + 1}. Fix it in the file and try again.`,
    );
  }
  const [header, ...rest] = parsed.data;
  if (!header) throw new SpreadsheetError("The file is empty.");
  const rows: Sheet["rows"] = [];
  let filled = 0;
  for (const [index, cells] of rest.entries()) {
    const values = cells.map((value) => String(value ?? ""));
    if (hasText(values)) filled += 1;
    if (filled > readLimit) break;
    rows.push({ line: index + 2, cells: values });
  }
  return finish(
    header.map((value) => String(value ?? "")),
    rows,
  );
}

type CellValue = import("exceljs").CellValue;

function isoDate(date: Date): string {
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

/** The text of a cell as a person would type it: numbers plainly, dates as YYYY-MM-DD. */
export function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) return isoDate(value);
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("");
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      const label = "text" in value ? cellText(value.text as CellValue) : "";
      // Use what the person sees; the hidden link target only when the cell shows nothing.
      return label || value.hyperlink;
    }
    if ("result" in value) return cellText((value.result ?? null) as CellValue);
    if ("error" in value) return "";
  }
  return "";
}

async function readXlsx(bytes: ArrayBuffer, ExcelJS: typeof import("exceljs")): Promise<Sheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new SpreadsheetError(
      "This file could not be read. Save it as .xlsx or .csv and try again.",
    );
  }
  const sheet = workbook.worksheets.find((item) => item.actualRowCount > 0);
  if (!sheet) throw new SpreadsheetError("The file is empty.");

  let header: string[] | null = null;
  const rows: Sheet["rows"] = [];
  let filled = 0;
  const width = Math.min(sheet.columnCount, maxImportColumns + 1);
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (filled > readLimit) return;
    const cells: string[] = [];
    for (let column = 1; column <= width; column += 1) {
      cells.push(cellText(row.getCell(column).value));
    }
    if (!header) {
      if (cells.some((value) => value.trim() !== "")) header = cells;
      return;
    }
    if (hasText(cells)) filled += 1;
    if (filled <= readLimit) rows.push({ line: rowNumber, cells });
  });
  if (!header) throw new SpreadsheetError("The file is empty.");
  return finish(header, rows);
}

/** Reads the first sheet that has data. Throws SpreadsheetError with a message for the person. */
export async function readSpreadsheet(file: { name: string; size: number }, bytes: ArrayBuffer) {
  const kind = spreadsheetKind(file.name);
  if (!kind && file.name.toLowerCase().endsWith(".xls")) {
    throw new SpreadsheetError("Open this .xls file in Excel and save it as .xlsx first.");
  }
  if (!kind) throw new SpreadsheetError("Choose an .xlsx or .csv file.");
  if (file.size > maxImportFileBytes || bytes.byteLength > maxImportFileBytes) {
    throw new SpreadsheetError("Choose a file of 10 MB or less.");
  }
  if (kind === "csv") return readCsv(bytes, (await import("papaparse")).default);
  // The prebuilt browser bundle: the package's main entry pulls in Node-only code.
  const ExcelJS = await import("exceljs/dist/exceljs.min.js");
  return readXlsx(bytes, (ExcelJS.default ?? ExcelJS) as typeof import("exceljs"));
}
