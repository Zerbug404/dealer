// Builds an export file in the browser from rows of text.
import { csvCell } from "./import-rules";

export type ExportFormat = "xlsx" | "csv";

/** CSV with a byte order mark so Excel reads it as UTF-8. */
export function exportCsv(headers: string[], rows: string[][]): string {
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** An .xlsx workbook. Every cell is text, so nothing is read as a formula or a date. */
export async function exportXlsx(headers: string[], rows: string[][]): Promise<Blob> {
  const bundle = await import("exceljs/dist/exceljs.min.js");
  const ExcelJS = (bundle.default ?? bundle) as typeof import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");
  sheet.addRow(headers).font = { bold: true };
  for (const row of rows) sheet.addRow(row);
  sheet.columns.forEach((column, index) => {
    column.numFmt = "@";
    column.width = Math.min(40, Math.max(10, (headers[index] ?? "").length + 2));
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
