/** Joins class names, skipping empty values. Components avoid conflicting classes by design. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
