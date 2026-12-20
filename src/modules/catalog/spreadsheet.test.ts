import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { cellText, readSpreadsheet, SpreadsheetError, spreadsheetKind } from "./spreadsheet";

function bytes(text: string): ArrayBuffer {
  const data = new TextEncoder().encode(text);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

async function xlsx(build: (sheet: ExcelJS.Worksheet, book: ExcelJS.Workbook) => void) {
  const book = new ExcelJS.Workbook();
  build(book.addWorksheet("Products"), book);
  const buffer = await book.xlsx.writeBuffer();
  return buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer).buffer;
}

function read(name: string, data: ArrayBuffer) {
  return readSpreadsheet({ name, size: data.byteLength }, data);
}

describe("spreadsheetKind", () => {
  it("accepts .xlsx and .csv only", () => {
    expect(spreadsheetKind("Stock List.XLSX")).toBe("xlsx");
    expect(spreadsheetKind("a.csv")).toBe("csv");
    expect(spreadsheetKind("a.xls")).toBeNull();
    expect(spreadsheetKind("a.numbers")).toBeNull();
  });
});

describe("readSpreadsheet", () => {
  it("reads a CSV with a byte order mark, quotes and blank lines", async () => {
    const sheet = await read(
      "products.csv",
      bytes('\uFEFFName,SKU,Price\r\n"Cable, 1 m",C-1,"1,190.50"\r\n\r\nMug,M-1,900\r\n'),
    );
    expect(sheet.headers).toEqual(["Name", "SKU", "Price"]);
    expect(sheet.rows).toEqual([
      { line: 2, cells: ["Cable, 1 m", "C-1", "1,190.50"] },
      { line: 3, cells: [""] },
      { line: 4, cells: ["Mug", "M-1", "900"] },
    ]);
  });

  it("reads a CSV saved in Windows-1252", async () => {
    const data = new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0x43, 0x61, 0x66, 0xe9, 0x0a]);
    const sheet = await read("old.csv", data.buffer);
    expect(sheet.rows[0]!.cells).toEqual(["Café"]);
  });

  it("reads the first sheet with data from an .xlsx, as text", async () => {
    const data = await xlsx((sheet, book) => {
      book.worksheets.unshift(book.addWorksheet("Empty"));
      sheet.addRow([]);
      sheet.addRow(["Name", "SKU", "Price", "Stock", "Link", "Added", "Note"]);
      sheet.addRow([
        "Cable",
        { richText: [{ text: "CAB-" }, { text: "1" }] },
        1190.5,
        { formula: "10*12", result: 120 },
        { text: "https://cdn.example.com/a.jpg", hyperlink: "https://cdn.example.com/a.jpg" },
        new Date(Date.UTC(2026, 11, 20)),
        true,
      ]);
      sheet.addRow([]);
      sheet.addRow(["Mug", 1001, 900]);
    });
    const sheet = await read("products.xlsx", data);
    expect(sheet.headers).toEqual(["Name", "SKU", "Price", "Stock", "Link", "Added", "Note"]);
    expect(sheet.rows).toEqual([
      {
        line: 3,
        cells: [
          "Cable",
          "CAB-1",
          "1190.5",
          "120",
          "https://cdn.example.com/a.jpg",
          "2026-12-20",
          "TRUE",
        ],
      },
      { line: 5, cells: ["Mug", "1001", "900", "", "", "", ""] },
    ]);
  });

  it("names blank headers and drops empty trailing columns", async () => {
    const sheet = await read("a.csv", bytes("Name,,SKU,,\nA,x,B,,\n"));
    expect(sheet.headers).toEqual(["Name", "Column 2", "SKU"]);
    expect(sheet.rows[0]!.cells).toEqual(["A", "x", "B"]);
  });

  it("explains files it cannot read", async () => {
    await expect(read("a.xls", bytes("x"))).rejects.toThrow(
      "Open this .xls file in Excel and save it as .xlsx first.",
    );
    await expect(read("a.pdf", bytes("x"))).rejects.toThrow("Choose an .xlsx or .csv file.");
    await expect(read("a.xlsx", bytes("not a zip"))).rejects.toThrow(SpreadsheetError);
    await expect(read("a.csv", bytes(""))).rejects.toThrow(SpreadsheetError);
    await expect(read("a.csv", bytes(",,\n1,2\n"))).rejects.toThrow(
      "The first row has no column names.",
    );
    const wide = Array.from({ length: 101 }, (_, index) => `C${index}`).join(",");
    await expect(read("a.csv", bytes(`${wide}\n`))).rejects.toThrow(
      "Use a file with up to 100 columns.",
    );
    await expect(
      readSpreadsheet({ name: "big.csv", size: 11 * 1024 * 1024 }, bytes("Name\n")),
    ).rejects.toThrow("Choose a file of 10 MB or less.");
  });

  it("does not count blank rows towards the row limit", async () => {
    const lines = [
      "Name",
      ...Array.from({ length: 4000 }, () => ""),
      ...Array.from({ length: 3000 }, (_, index) => `P${index}`),
    ];
    const sheet = await read("gaps.csv", bytes(lines.join("\n")));
    expect(sheet.rows.filter((row) => row.cells.some(Boolean))).toHaveLength(3000);
  });

  it("explains a quote mark that is never closed", async () => {
    await expect(read("a.csv", bytes('Name\n"Cable\nMug\n'))).rejects.toThrow(
      /A quote mark is not closed/,
    );
  });

  it("prefers the link text a person sees over a hidden link target", () => {
    expect(
      cellText({ text: "https://good.example/a.jpg", hyperlink: "https://other.example/b.jpg" }),
    ).toBe("https://good.example/a.jpg");
    expect(cellText({ text: "", hyperlink: "https://good.example/a.jpg" })).toBe(
      "https://good.example/a.jpg",
    );
  });

  it("stops reading shortly after the row limit", async () => {
    const lines = ["Name", ...Array.from({ length: 6000 }, (_, index) => `P${index}`)].join("\n");
    const sheet = await read("long.csv", bytes(lines));
    expect(sheet.rows).toHaveLength(5001);
  });
});

describe("cellText", () => {
  it("turns error cells and empty values into empty text", () => {
    expect(cellText(null)).toBe("");
    expect(cellText({ error: "#N/A" } as ExcelJS.CellErrorValue)).toBe("");
    expect(cellText(Number.NaN)).toBe("");
  });
});
