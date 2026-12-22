import { expect, it } from "vitest";
import { waitingItems } from "./needs-action";

const none = { pendingOrders: 0, tradeRequests: 0, unpaidBills: 0, partPaidBills: 0 };

it("lists only what is waiting, each with the page that shows it", () => {
  expect(waitingItems("/w/haction", none)).toEqual([]);
  expect(
    waitingItems("/w/haction", { ...none, pendingOrders: 1, unpaidBills: 1200, partPaidBills: 1 }),
  ).toEqual([
    { count: 1, label: "1 pending order", href: "/w/haction/orders" },
    { count: 1200, label: "1,200 unpaid bills", href: "/w/haction/bills" },
    { count: 1, label: "1 part paid bill", href: "/w/haction/bills?status=part_paid" },
  ]);
  expect(waitingItems("/w/haction", { ...none, tradeRequests: 2 })[0]).toMatchObject({
    label: "2 trade requests",
    href: "/w/haction/trade-requests",
  });
});
