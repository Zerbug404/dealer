// Day ranges for the Overview and Analytics (docs/specs/M5-billing.md): the last 7, 30
// or 90 days including today, counted in the business's time zone, and the period of
// the same length just before. Bounds are computed in SQL so that day edges follow
// the database's time zone rules.
import { sql, type SQL } from "drizzle-orm";
import { isoDate } from "./time";

export const rangeDays = [7, 30, 90] as const;
export type RangeDays = (typeof rangeDays)[number];
export const defaultRangeDays: RangeDays = 30;

export type DayRange = { days: RangeDays; timeZone: string; now?: Date };

/** `?range=7` and so on; anything else is the default. */
export function parseRangeDays(raw: string | string[] | undefined): RangeDays {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return rangeDays.find((days) => String(days) === value) ?? defaultRangeDays;
}

/** SQL bounds: [from, to) is the range, [previousFrom, from) the period before it. */
export function rangeBounds({ days, timeZone, now }: DayRange): {
  from: SQL;
  to: SQL;
  previousFrom: SQL;
} {
  const today = sql`((${now ? now.toISOString() : sql`now()`})::timestamptz at time zone ${timeZone})::date`;
  const edge = (offset: number) =>
    sql`((${today} + ${offset}::int)::timestamp at time zone ${timeZone})`;
  return { from: edge(1 - days), to: edge(1), previousFrom: edge(1 - 2 * days) };
}

/** A count or sum for the range and for the period before it. */
export type PeriodValue = { current: number; previous: number };

/**
 * Whole-number percentage change against the previous period, or null when the
 * previous period has nothing to compare with.
 */
export function percentChange({ current, previous }: PeriodValue): number | null {
  if (previous <= 0) return null;
  // Integer arithmetic (values are cents or counts), rounded half away from zero.
  const diff = Math.abs(current - previous);
  const percent = Math.floor((diff * 200 + previous) / (2 * previous));
  return current < previous ? -percent : percent;
}

/** Every calendar day of the range, oldest first, as "2026-12-22". */
export function rangeDates({ days, timeZone, now }: DayRange): string[] {
  const [year, month, day] = isoDate(now ?? new Date(), timeZone)
    .split("-")
    .map(Number);
  return Array.from({ length: days }, (_, index) =>
    new Date(Date.UTC(year!, month! - 1, day! - (days - 1 - index))).toISOString().slice(0, 10),
  );
}

/** The calendar day of a timestamp column in the time zone, as SQL text "2026-12-22". */
export function localDay(column: SQL | unknown, timeZone: string): SQL<string> {
  return sql<string>`to_char((${column} at time zone ${timeZone})::date, 'YYYY-MM-DD')`;
}
