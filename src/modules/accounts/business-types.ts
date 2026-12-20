// Business types, shared by the database schema, the rules and the form (client-safe).

export const businessTypes = [
  "importer",
  "wholesaler",
  "distributor",
  "manufacturer",
  "retailer",
  "other",
] as const;
export type BusinessType = (typeof businessTypes)[number];

export const businessTypeLabels: Record<BusinessType, string> = {
  importer: "Importer",
  wholesaler: "Wholesaler",
  distributor: "Distributor",
  manufacturer: "Manufacturer",
  retailer: "Retailer",
  other: "Other",
};
