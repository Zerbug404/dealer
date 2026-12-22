// What is waiting on a business, for the notification bell and the Overview
// (docs/specs/M6-launch.md, ticket 5). Pure: the counts come from the modules.

export type WaitingCounts = {
  pendingOrders: number;
  /** Owners only; 0 for staff, who cannot answer them. */
  tradeRequests: number;
  unpaidBills: number;
  partPaidBills: number;
};

export type WaitingItem = { count: number; label: string; href: string };

const format = new Intl.NumberFormat("en-US");

/** One line per kind that has something waiting, each linking to the list that shows it. */
export function waitingItems(base: string, counts: WaitingCounts): WaitingItem[] {
  const item = (count: number, one: string, many: string, path: string): WaitingItem => ({
    count,
    label: `${format.format(count)} ${count === 1 ? one : many}`,
    href: `${base}${path}`,
  });
  return [
    item(counts.pendingOrders, "pending order", "pending orders", "/orders"),
    item(counts.tradeRequests, "trade request", "trade requests", "/trade-requests"),
    item(counts.unpaidBills, "unpaid bill", "unpaid bills", "/bills"),
    item(counts.partPaidBills, "part paid bill", "part paid bills", "/bills?status=part_paid"),
  ].filter(({ count }) => count > 0);
}
