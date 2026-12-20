import { describe, expect, it } from "vitest";
import {
  autoMap,
  checkImport,
  csvCell,
  errorReportCsv,
  mappingProblems,
  maxImportRows,
  parseImageUrls,
  restoreMapping,
  saveMapping,
  type Sheet,
} from "./import-rules";

function sheet(headers: string[], ...rows: string[][]): Sheet {
  return { headers, rows: rows.map((cells, index) => ({ line: index + 2, cells })) };
}

const headers = [
  "Product Name",
  "SKU",
  "Option 1 name",
  "Option 1 value",
  "Price (Rs)",
  "Qty",
  "Category",
  "Brand",
  "Status",
  "Image URL",
];

describe("column mapping", () => {
  it("matches common header names regardless of case and spacing", () => {
    expect(autoMap(headers)).toEqual({
      name: 0,
      sku: 1,
      option1Name: 2,
      option1Value: 3,
      retailPrice: 4,
      stockQty: 5,
      category: 6,
      brand: 7,
      status: 8,
      imageUrls: 9,
    });
    expect(autoMap(["Item Code", "Item", "MRP", "UOM", "MOQ"])).toEqual({
      sku: 0,
      name: 1,
      retailPrice: 2,
      unit: 3,
      minOrderQty: 4,
    });
  });

  it("uses each column once and the first matching column for a field", () => {
    expect(autoMap(["Name", "Product", "Price", "Retail price"])).toEqual({
      name: 0,
      retailPrice: 2,
    });
  });

  it("restores a saved mapping by header text, then matches the rest", () => {
    const file = ["Description 1", "Code", "Selling", "Brand"];
    const saved = saveMapping(file, { name: 0, sku: 1, retailPrice: 2 });
    expect(saved).toEqual({ name: "Description 1", sku: "Code", retailPrice: "Selling" });
    expect(restoreMapping(["code", "Selling", "description 1", "Brand"], saved)).toEqual({
      sku: 0,
      retailPrice: 1,
      name: 2,
      brand: 3,
    });
    expect(restoreMapping(["Name"], { name: "Gone" })).toEqual({ name: 0 });
  });

  it("explains mappings that cannot work", () => {
    expect(mappingProblems(["A"], {})).toEqual(["Choose the column with the product name."]);
    expect(mappingProblems(["A"], { sku: 0 })).toEqual([
      "Choose the column with the product name.",
    ]);
    expect(mappingProblems(["A", "B"], { name: 0, sku: 0, option1Name: 1 })).toEqual([
      "Product name and SKU use the same column.",
      "Choose both the name and the value columns for option 1.",
    ]);
    expect(mappingProblems(["A"], { name: 4 })).toEqual([
      "Product name points at a column that is not in the file.",
    ]);
  });
});

describe("checkImport", () => {
  const mapping = autoMap(headers);

  it("reads simple products and parses money, numbers and status", () => {
    const result = checkImport(
      sheet(
        headers,
        ["USB-C cable", "cab-1", "", "", "Rs 1,190.50", "1,200", "Cables", "Anker", "yes", ""],
        ["Power bank", "PWB-1", "", "", "5790", "", "", "", "hidden", ""],
      ),
      mapping,
    );
    expect(result.errors).toEqual([]);
    expect(result.rowCount).toBe(2);
    expect(result.validRowCount).toBe(2);
    expect(result.products).toEqual([
      {
        line: 2,
        name: "USB-C cable",
        optionNames: [],
        fields: { category: "Cables", brand: "Anker", status: "active" },
        imageUrls: [],
        variants: [
          {
            line: 2,
            sku: "cab-1",
            skuGenerated: false,
            options: {},
            retailPrice: 119_050,
            stockQty: 1200,
          },
        ],
      },
      expect.objectContaining({
        name: "Power bank",
        fields: { status: "hidden" },
        variants: [expect.objectContaining({ sku: "PWB-1", retailPrice: 579_000 })],
      }),
    ]);
  });

  it("leaves empty cells out so updates keep stored values", () => {
    const result = checkImport(
      sheet(headers, ["Cable", "C-1", "", "", "", "", "", "", "", ""]),
      mapping,
    );
    expect(result.products[0]!.fields).toEqual({});
    expect(result.products[0]!.variants[0]).toEqual({
      line: 2,
      sku: "C-1",
      skuGenerated: false,
      options: {},
    });
  });

  it("groups rows with options by product name into variants", () => {
    const result = checkImport(
      sheet(
        headers,
        ["T-shirt", "TS-S", "Size", "S", "1500", "", "Clothing", "", "", ""],
        ["Mug", "MUG", "", "", "900", "", "", "", "", ""],
        ["t-shirt", "TS-M", "size", "M", "1650", "", "", "Acme", "", ""],
      ),
      mapping,
    );
    expect(result.errors).toEqual([]);
    expect(result.products.map((product) => product.name)).toEqual(["T-shirt", "Mug"]);
    const shirt = result.products[0]!;
    expect(shirt.optionNames).toEqual(["Size"]);
    expect(shirt.fields).toEqual({ category: "Clothing", brand: "Acme" });
    expect(shirt.variants.map((variant) => variant.options)).toEqual([
      { Size: "S" },
      { Size: "M" },
    ]);
  });

  it("groups by Group ID when it is mapped", () => {
    const columns = ["Group", "Name", "Option 1 name", "Option 1 value", "Price"];
    const result = checkImport(
      sheet(
        columns,
        ["G1", "Tee red", "Colour", "Red", "100"],
        ["G1", "Tee blue", "Colour", "Blue", "100"],
        ["G2", "Polo", "Colour", "Red", "100"],
      ),
      autoMap(columns),
    );
    expect(result.errors).toEqual([]);
    expect(result.products.map((product) => product.variants.length)).toEqual([2, 1]);
    // Generated SKUs use the product's name, from its first row.
    expect(result.products[0]!.variants.map((variant) => variant.sku)).toEqual([
      "TEE-RED-RED",
      "TEE-RED-BLUE",
    ]);
  });

  it("keeps rows without options as separate products", () => {
    const result = checkImport(
      sheet(
        headers,
        ["Cable", "A-1", "", "", "1", "", "", "", "", ""],
        ["Cable", "B-1", "", "", "1", "", "", "", "", ""],
      ),
      mapping,
    );
    expect(result.products).toHaveLength(2);
  });

  it("generates the same SKU for the same name and options every time", () => {
    const file = sheet(
      headers,
      ["Classic T-shirt", "", "Size", "L", "1500", "", "", "", "", ""],
      ["Phone case", "", "", "", "500", "", "", "", "", ""],
    );
    const first = checkImport(file, mapping);
    const second = checkImport(file, mapping);
    expect(
      first.products.flatMap((product) => product.variants.map((variant) => variant.sku)),
    ).toEqual(["CLASSIC-T-SHIRT-L", "PHONE-CASE"]);
    expect(first.products[0]!.variants[0]!.skuGenerated).toBe(true);
    expect(second).toEqual(first);
  });

  it("reports duplicate SKUs on the later rows, ignoring case", () => {
    const result = checkImport(
      sheet(
        headers,
        ["Cable", "CAB-1", "", "", "1", "", "", "", "", ""],
        ["Cable 2", "cab-1", "", "", "1", "", "", "", "", ""],
        ["Phone case", "", "", "", "1", "", "", "", "", ""],
        ["Phone case", "", "", "", "1", "", "", "", "", ""],
      ),
      mapping,
    );
    expect(result.errors).toEqual([
      { line: 3, message: "SKU cab-1 is already used on row 2." },
      { line: 5, message: "Row 4 makes the same SKU (PHONE-CASE). Add a SKU to this row." },
    ]);
    expect(result.validRowCount).toBe(2);
  });

  it("explains every problem in a row", () => {
    const result = checkImport(
      sheet(headers, [
        "",
        "X",
        "",
        "Red",
        "12.345",
        "-3",
        "",
        "",
        "maybe",
        "http://example.com/a.jpg",
      ]),
      mapping,
    );
    expect(result.errors).toEqual([
      {
        line: 2,
        message: [
          "Enter a product name.",
          "Add the name of option 1, such as Size.",
          "Enter the Retail price as a number, such as 1250.50.",
          "Stock must be a whole number of 0 or more.",
          "Status must be active or hidden.",
          "Image links must be full https:// web addresses, one per image.",
        ].join(" "),
      },
    ]);
    expect(result.products).toEqual([]);
  });

  it("refuses mixed options, repeated combinations and too many images in one product", () => {
    const columns = [...headers.slice(0, 4), "Option 2 name", "Option 2 value", "Image URL"];
    const map = autoMap(columns);
    const images = Array.from({ length: 5 }, (_, index) => `https://cdn.example.com/${index}.jpg`);
    const result = checkImport(
      sheet(
        columns,
        ["Tee", "T1", "Size", "S", "", "", images.join(", ")],
        ["Tee", "T2", "Colour", "Red", "", "", ""],
        ["Tee", "T3", "Size", "s", "", "", ""],
        [
          "Tee",
          "T4",
          "Size",
          "M",
          "",
          "",
          images.map((url) => url.replace(".jpg", ".png")).join(" "),
        ],
        ["Tee", "T5", "Size", "L", "Size", "XL", ""],
      ),
      map,
    );
    expect(result.errors).toEqual([
      { line: 3, message: "Use the same options as row 2 (Size)." },
      { line: 4, message: "Row 2 already has these option values for Tee." },
      { line: 5, message: "A product can have up to 8 images." },
      { line: 6, message: "Options 1 and 2 have the same name." },
    ]);
    expect(result.products[0]!.variants.map((variant) => variant.sku)).toEqual(["T1"]);
    expect(result.products[0]!.imageUrls).toHaveLength(5);
  });

  it("refuses option names that clash with object internals", () => {
    const result = checkImport(
      sheet(headers, ["Tee", "T1", "__proto__", "S", "", "", "", "", "", ""]),
      mapping,
    );
    expect(result.errors).toEqual([{ line: 2, message: "Use another name for option 1." }]);
  });

  it("skips blank rows and stops after the row limit", () => {
    const rows = Array.from({ length: maxImportRows + 2 }, (_, index) => [
      `P${index}`,
      `S${index}`,
    ]);
    const result = checkImport(
      sheet(["Name", "SKU"], ["", " "], ...rows),
      autoMap(["Name", "SKU"]),
    );
    expect(result.rowCount).toBe(maxImportRows + 1);
    expect(result.validRowCount).toBe(maxImportRows);
    expect(result.errors).toEqual([
      {
        line: maxImportRows + 3,
        message: `Import up to ${maxImportRows} rows at a time. This row and the rows after it were not checked.`,
      },
    ]);
  });

  it("checks 5,000 rows quickly", () => {
    const rows = Array.from({ length: maxImportRows }, (_, index) => [
      `Product ${Math.floor(index / 4)}`,
      "",
      "Size",
      ["S", "M", "L", "XL"][index % 4]!,
      "1,250.50",
    ]);
    const started = performance.now();
    const result = checkImport(sheet(headers.slice(0, 5), ...rows), autoMap(headers.slice(0, 5)));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(maxImportRows / 4);
  });
});

describe("parseImageUrls", () => {
  it("keeps https links, removes repeats and reports the rest", () => {
    expect(
      parseImageUrls(
        "https://a.example/1.jpg, https://a.example/1.jpg https://b.example/2.png ftp://x",
      ),
    ).toEqual({
      urls: ["https://a.example/1.jpg", "https://b.example/2.png"],
      invalid: ["ftp://x"],
    });
    expect(parseImageUrls("https://user:pw@a.example/1.jpg").invalid).toHaveLength(1);
  });

  it("refuses internal hosts, other ports and very long cells", () => {
    for (const url of [
      "https://127.0.0.1/a.jpg",
      "https://2130706433/a.jpg",
      "https://[::1]/a.jpg",
      "https://169.254.169.254/latest",
      "https://localhost/a.jpg",
      "https://intranet/a.jpg",
      "https://printer.local/a.jpg",
      "https://cdn.example.com:8443/a.jpg",
      `https://cdn.example.com/${"é".repeat(500)}`,
    ]) {
      expect(parseImageUrls(url), url).toMatchObject({ urls: [] });
    }
    expect(parseImageUrls(`https://a.example/1.jpg ${"x".repeat(20_000)}`).urls).toEqual([]);
  });

  it("stops one link past the image limit", () => {
    const many = Array.from({ length: 50 }, (_, index) => `https://a.example/${index}.jpg`);
    expect(parseImageUrls(many.join(" ")).urls).toHaveLength(9);
  });
});

describe("error report", () => {
  it("lists only rows with problems, with the row number and messages", () => {
    const file = sheet(["Name", "SKU"], ["Cable", "A"], ["=HYPERLINK(1)", "B, C"], ["Mug", "-5"]);
    const csv = errorReportCsv(file, [
      { line: 3, message: "First." },
      { line: 4, message: "Second." },
    ]);
    expect(csv).toBe(
      '\uFEFF"Name","SKU","Row","Error"\r\n"\'=HYPERLINK(1)","B, C","3","First."\r\n"Mug","-5","4","Second."\r\n',
    );
  });

  it("makes formula-looking cells inert and quotes when needed", () => {
    expect(csvCell("+1")).toBe(`"'+1"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell("-1+2")).toBe(`"'-1+2"`);
    expect(csvCell("  =1+1")).toBe(`"'  =1+1"`);
    expect(csvCell("\uFF1D1+1")).toBe(`"'\uFF1D1+1"`);
    expect(csvCell("a;=1+1")).toBe(`"a;=1+1"`);
    expect(csvCell("-12.5")).toBe(`"-12.5"`);
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell("Line\nbreak")).toBe('"Line\nbreak"');
  });
});
