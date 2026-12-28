import { Td, Th } from "@/ui/table";

/** What a customer ordered from this business, ready to show. */
export type CustomerFigures = {
  orders: string;
  /** Confirmed and completed orders. */
  total: string;
  /** Null when they never ordered. */
  lastOrderAt: string | null;
};

// The same three columns on every Customers tab.

export function FigureHeads() {
  return (
    <>
      <Th numeric>Orders</Th>
      <Th numeric>Confirmed total</Th>
      <Th>Last order</Th>
    </>
  );
}

export function FigureCells({ figures }: { figures: CustomerFigures }) {
  return (
    <>
      <Td numeric>{figures.orders}</Td>
      <Td numeric className="font-medium whitespace-nowrap">
        {figures.total}
      </Td>
      <Td className="whitespace-nowrap text-text-secondary">
        {figures.lastOrderAt ?? "No orders yet"}
      </Td>
    </>
  );
}

/** The same figures on phones and tablets. */
export function FigureLines({ figures }: { figures: CustomerFigures }) {
  if (!figures.lastOrderAt) return <p className="text-small text-text-secondary">No orders yet</p>;
  return (
    <dl className="flex flex-wrap justify-between gap-x-4 gap-y-2 text-small whitespace-nowrap text-text-secondary sm:justify-start sm:gap-x-12">
      <div>
        <dt>Orders</dt>
        <dd className="text-body text-text tabular-nums">{figures.orders}</dd>
      </div>
      <div>
        <dt>Confirmed total</dt>
        <dd className="text-body font-medium text-text tabular-nums">{figures.total}</dd>
      </div>
      <div>
        <dt>Last order</dt>
        <dd className="text-body text-text">{figures.lastOrderAt}</dd>
      </div>
    </dl>
  );
}
