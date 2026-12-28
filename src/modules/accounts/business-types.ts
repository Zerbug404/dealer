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

/**
 * "Wholesaler · Kandy". Leaves out "Other", which says nothing and is what every business
 * that only buys has, because it is not asked for a type.
 */
export function typeAndCity(type: string, city: string): string {
  const label = type === "other" ? null : businessTypeLabels[type as BusinessType];
  return [label, city].filter(Boolean).join(" · ");
}

/** "Wholesaler in Kandy", or only the city for "Other". */
export function typeInCity(type: BusinessType, city: string): string {
  return type === "other" ? city : `${businessTypeLabels[type]} in ${city}`;
}
