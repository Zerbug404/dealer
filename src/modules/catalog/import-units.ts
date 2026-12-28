// What one price covers in an imported file (client-safe; decision 0034). A price in a file is
// always for one unit. These help the seller see and correct that before anything is saved.
import type { ImportProduct } from "./import-rules";
import { suggestedUnit } from "./units";

/** Products in the file whose unit is a short form of piece, such as "pcs". */
export function shortUnitCount(products: ImportProduct[]): number {
  return products.filter(({ fields }) => fields.unit && suggestedUnit(fields.unit)).length;
}

/** The products with short forms written out: "pcs" becomes "piece". Other units stay. */
export function withFullUnits(products: ImportProduct[]): ImportProduct[] {
  return products.map((product) => {
    const unit = product.fields.unit && suggestedUnit(product.fields.unit);
    return unit ? { ...product, fields: { ...product.fields, unit } } : product;
  });
}

export type UnitSample = {
  name: string;
  price: number;
  unit: string;
  packSize: number;
  minOrderQty: number;
};

/**
 * One product from the file to read back to the seller, or null. Only a product whose unit, pack
 * and minimum are certain: a new one (every row is in `newLines`), or one whose rows give all
 * three. For any other, the saved product decides and the file does not say.
 */
export function unitSample(
  products: ImportProduct[],
  newLines: ReadonlySet<number>,
  newUnit: string,
): UnitSample | null {
  for (const { name, fields, variants } of products) {
    const price = variants[0]?.retailPrice;
    if (price === undefined) continue;
    const { unit, packSize, minOrderQty } = fields;
    const complete = unit !== undefined && packSize !== undefined && minOrderQty !== undefined;
    if (!complete && !variants.every((variant) => newLines.has(variant.line))) continue;
    return {
      name,
      price,
      unit: unit ?? newUnit,
      packSize: packSize ?? 1,
      minOrderQty: minOrderQty ?? 1,
    };
  }
  return null;
}
