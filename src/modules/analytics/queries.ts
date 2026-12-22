// Read functions over analytics_events (docs/specs/M5-billing.md). Events hold no
// personal data; members of the business read their own through withBusiness.
import { and, eq, sql } from "drizzle-orm";
import { rangeBounds, type DayRange, type PeriodValue } from "@/lib/ranges";
import { withBusiness } from "@/lib/tenancy";
import { analyticsEvents, type AnalyticsEventKind } from "./schema";

/** How many events of one kind fell in the range and in the period before it. */
export function countEvents(
  businessId: string,
  userId: string,
  kind: AnalyticsEventKind,
  range: DayRange,
): Promise<PeriodValue> {
  const { from, to, previousFrom } = rangeBounds(range);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        current: sql<number>`count(*) filter (where ${analyticsEvents.occurredAt} >= ${from})::int`,
        previous: sql<number>`count(*) filter (where ${analyticsEvents.occurredAt} < ${from})::int`,
      })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.businessId, businessId),
          eq(analyticsEvents.kind, kind),
          sql`${analyticsEvents.occurredAt} >= ${previousFrom} and ${analyticsEvents.occurredAt} < ${to}`,
        ),
      );
    return { current: Number(row?.current ?? 0), previous: Number(row?.previous ?? 0) };
  });
}
