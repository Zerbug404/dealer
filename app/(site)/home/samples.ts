import type { Product, Trade } from "../content";

export type Line = { product: Product; quantity: number; amount: number };

const line = (product: Product, quantity: number): Line => ({
  product,
  quantity,
  amount: product.trade * quantity,
});

/** The lines of the order the page follows from Buy to Manage. */
export const orderLines = ({ products, order }: Trade): Line[] => [
  line(products[0], order[0]),
  line(products[1], order[1]),
];

/** What the visitor bought from each of the three suppliers in Buy. */
export const purchases = (trade: Trade): Line[][] => [
  orderLines(trade),
  [line(trade.products[2], trade.others[0])],
  [line(trade.products[3], trade.others[1])],
];

export const total = (lines: Line[]) => lines.reduce((sum, { amount }) => sum + amount, 0);

/** Whole rupees, as the app shows them: 180,000. */
export const rupees = (amount: number) => amount.toLocaleString("en-US");
