// The workspace search (docs/specs/M6-launch.md, ticket 6): what the browser sends and
// gets back. Client-safe.

export const minSearchLength = 2;
export const maxSearchLength = 100;
/** Results per group. */
export const searchLimit = 5;

export type SearchResult = {
  id: string;
  title: string;
  /** The title is a code (an order number), not a name. */
  titleIsCode?: true;
  /** A code shown before the detail (a SKU). */
  code?: string;
  detail: string;
  href: string;
};
export type SearchGroup = { label: string; results: SearchResult[] };

/** The text to look for, or null when it is too short to be useful. */
export function readSearchText(input: string | null): string | null {
  // Control characters never match anything, and Postgres refuses the null character.
  const text = (input ?? "")
    .replace(/\p{Cc}/gu, " ")
    .trim()
    .slice(0, maxSearchLength);
  return text.length >= minSearchLength ? text : null;
}
