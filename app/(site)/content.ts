import type { Industry } from "./home/industry-icon";
import type { Art } from "./home/product-art";

/*
 * Everything on the public website that is a business decision, not code: words, order,
 * what is switched on, sample figures, links and search text. The components only lay it
 * out. A future admin panel can store this object (draft, preview, publish) without a
 * change to the components. Plans and prices never go here: they need one approved source
 * shared with the app (docs/decisions/0027-public-website.md).
 */

export type SectionId =
  "sell" | "buy" | "manage" | "grow" | "network" | "free" | "questions" | "start";

export const site = {
  /** "pilot": new businesses ask to join. "open": the website offers account creation. */
  access: "pilot" as "pilot" | "open",
  motion: { opening: true, heroPlaysOnce: true },
  seo: {
    title: "Dealer — B2B Commerce Platform",
    /** Link previews show the headline; the picture and the description say the rest. */
    shareTitle: "A better way to deal.",
    description:
      "The B2B commerce platform connecting importers, manufacturers, wholesalers, distributors and retailers. Products, prices, orders and bills in one account.",
  },
  sections: [
    { id: "sell", on: true },
    { id: "buy", on: true },
    { id: "manage", on: true },
    { id: "grow", on: true },
    { id: "network", on: true },
    { id: "free", on: true },
    { id: "questions", on: true },
    { id: "start", on: true },
  ] satisfies { id: SectionId; on: boolean }[],
  nav: [
    { id: "sell", label: "Sell" },
    { id: "buy", label: "Buy" },
    { id: "manage", label: "Manage" },
    { id: "grow", label: "Grow" },
  ] satisfies { id: SectionId; label: string }[],
  parent: {
    label: "A product of",
    name: "HACTION Business Solutions",
    href: "https://haction.lk",
  },
} as const;

/** Buttons that lead a new business in, by access mode. */
export const join = {
  pilot: {
    label: "Request access",
    short: "Request access",
    note: "In private pilot. Buying is always free.",
    subject: "Request access to DEALER",
    how: "Request access with the button on this page and tell us about your business. We reply by email with the next steps. You sign in with Google and bring your products from Excel.",
  },
  open: {
    label: "Create your business account",
    short: "Create account",
    note: "Buying is always free.",
    subject: "",
    how: "Create your account with Google, add your business, and bring your products from Excel.",
  },
} as const;

/**
 * The sample order. Nobody is named: the visitor is the seller, then the buyer. The goods
 * change with the visitor's choice (trades), the total never does.
 */
export const sample = {
  seller: "Your business",
  buyer: "Your customer",
  store: { name: "Your store", link: "your-store" },
  total: 180_000,
  order: "Order 1042",
  bill: "Bill 0218",
} as const;

export type Product = { art: Art; name: string; unit: string; retail: number; trade: number };
export type Trade = {
  id: string;
  name: string;
  products: [Product, Product, Product, Product];
  /** Quantities of the first two products in the sample order. */
  order: [number, number];
  /** Quantities of the other two, bought from two more suppliers. */
  others: [number, number];
};

/** Goods the page can be shown with. The first is what everyone sees at the start. */
export const trades: [Trade, ...Trade[]] = [
  {
    id: "all",
    name: "All kinds",
    products: [
      { art: "rice", name: "Rice", unit: "Bag of 25 kg", retail: 6_900, trade: 6_000 },
      { art: "paint", name: "Wall paint", unit: "Tin of 10 litres", retail: 10_500, trade: 9_000 },
      { art: "shirts", name: "T-shirts", unit: "Pack of 12", retail: 11_400, trade: 9_600 },
      { art: "headphones", name: "Headphones", unit: "Per piece", retail: 5_900, trade: 4_500 },
    ],
    order: [12, 12],
    others: [20, 16],
  },
  {
    id: "food",
    name: "Food and drink",
    products: [
      { art: "rice", name: "Rice", unit: "Bag of 25 kg", retail: 6_900, trade: 6_000 },
      { art: "tea", name: "Tea", unit: "Pack of 1 kg", retail: 2_400, trade: 2_000 },
      { art: "oil", name: "Cooking oil", unit: "Carton of 12", retail: 14_900, trade: 13_200 },
      { art: "biscuits", name: "Biscuits", unit: "Carton of 24", retail: 4_300, trade: 3_600 },
    ],
    order: [20, 30],
    others: [15, 25],
  },
  {
    id: "building",
    name: "Building supplies",
    products: [
      { art: "paint", name: "Wall paint", unit: "Tin of 10 litres", retail: 10_500, trade: 9_000 },
      { art: "cement", name: "Cement", unit: "Bag of 50 kg", retail: 2_500, trade: 2_250 },
      { art: "tiles", name: "Floor tiles", unit: "Box of 10", retail: 8_200, trade: 7_100 },
      { art: "bulbs", name: "LED bulbs", unit: "Pack of 10", retail: 3_900, trade: 3_200 },
    ],
    order: [12, 32],
    others: [40, 30],
  },
  {
    id: "clothing",
    name: "Clothing",
    products: [
      { art: "shirts", name: "T-shirts", unit: "Pack of 12", retail: 11_400, trade: 9_600 },
      { art: "trousers", name: "Work trousers", unit: "Per piece", retail: 3_400, trade: 2_800 },
      { art: "shoes", name: "Canvas shoes", unit: "Per pair", retail: 4_900, trade: 4_100 },
      { art: "bags", name: "Backpacks", unit: "Per piece", retail: 4_600, trade: 3_900 },
    ],
    order: [10, 30],
    others: [36, 24],
  },
  {
    id: "electronics",
    name: "Electronics",
    products: [
      { art: "headphones", name: "Headphones", unit: "Per piece", retail: 5_900, trade: 4_500 },
      {
        art: "chargers",
        name: "Phone chargers",
        unit: "Carton of 20",
        retail: 22_000,
        trade: 18_000,
      },
      { art: "speakers", name: "Speakers", unit: "Per piece", retail: 8_900, trade: 7_400 },
      { art: "keyboards", name: "Keyboards", unit: "Per piece", retail: 4_400, trade: 3_700 },
    ],
    order: [24, 4],
    others: [18, 30],
  },
];

export const hero = {
  title: ["A better", "way to", "deal."],
  statement: ["Built for the business", "behind every business."],
  line: "The B2B commerce platform for importers, manufacturers, wholesalers, distributors and retailers.",
  /** What the shared record holds, in the order it happens. */
  record: ["Ordered", "Confirmed", "Billed"],
} as const;

export const sell = {
  title: "Sell",
  line: "Open your own store. Show each customer the right price.",
  goods: "Show it with",
  points: [
    "Bring your list from Excel",
    "Choose who sees which price",
    "Sell by piece, pack or carton",
  ],
} as const;

export const buy = {
  title: "Buy",
  line: "Every supplier. One place to order.",
  /** The buyer's side of asking for a price, in the app's own words. */
  asking: {
    store: "An importer’s store",
    steps: ["Asked", "Approved", "Ordered"],
    states: [
      { note: "The price everyone sees", action: "Ask for your business price" },
      { note: "The importer reviews your request", action: "Request sent" },
      { note: "Your business price", action: "Send order" },
      { note: "Saved in your purchases", action: "Start again" },
    ],
  },
  purchases: "Your purchases",
  suppliers: [
    { kind: "importers", name: "Importer", status: "Pending", waiting: true },
    { kind: "manufacturers", name: "Manufacturer", status: "Confirmed", waiting: false },
    { kind: "wholesalers", name: "Wholesaler", status: "Completed", waiting: false },
  ] satisfies { kind: Industry; name: string; status: string; waiting: boolean }[],
  points: [
    "Ask each supplier for your price",
    "Send orders by WhatsApp",
    "Keep every order and bill",
  ],
} as const;

export const manage = {
  title: "Manage",
  line: "From new order to paid, all in one place.",
  steps: [
    { name: "Order", text: "It is saved before WhatsApp opens." },
    { name: "Confirm", text: "Change the order first if you need to." },
    { name: "Bill", text: "Made from the order, with its own number." },
    { name: "Paid", text: "Record full or part payments." },
  ],
  points: ["Customers and their balances", "Pickup and delivery", "Owner and staff roles"],
} as const;

export const grow = {
  title: "Grow",
  line: "See what sells. Stock what works.",
  reports: [
    {
      name: "Visits to orders",
      note: "Last 30 days. Sample figures.",
      values: [8640, 5310, 1480, 612],
      labels: ["Store visits", "Product views", "Added to cart", "Orders"],
    },
    {
      /** Without labels, the columns are the goods the visitor chose. */
      name: "Best sellers",
      note: "Sold in the last 30 days. Sample figures.",
      values: [1840, 1260, 720, 415],
      labels: null,
    },
  ],
} as const;

export const network = {
  title: "Behind every business, another business.",
  line: "DEALER connects them, one order at a time.",
  industries: [
    { id: "importers", name: "Importers", text: "Supply dealers, each at their price" },
    { id: "manufacturers", name: "Manufacturers", text: "Sell straight to businesses" },
    { id: "wholesalers", name: "Wholesalers", text: "Take pack and carton orders" },
    { id: "distributors", name: "Distributors", text: "Keep regular customers in order" },
    { id: "retailers", name: "Retailers", text: "Order from every supplier" },
    { id: "buyers", name: "Business buyers", text: "Order for their own company" },
  ] satisfies { id: Industry; name: string; text: string }[],
} as const;

export const free = {
  title: "Buying on DEALER is always free.",
  points: ["Browse stores and order", "Ask for business prices", "Keep your purchases and bills"],
} as const;

export const questions = {
  title: "Questions",
  items: [
    {
      question: "Is DEALER right for my business?",
      answer:
        "If you sell to other businesses or buy from them, yes. It works the same way for any goods and any size of business.",
    },
    { question: "How do I get started?", answer: join[site.access].how },
    {
      question: "Do buyers pay to use DEALER?",
      answer:
        "No. Browsing stores, ordering, asking for business prices, and your own purchases and bills are free.",
    },
    {
      question: "Can someone order without an account?",
      answer: "Yes. A guest gives a name and a WhatsApp number.",
    },
    {
      question: "Who can see my business prices?",
      answer: "Only the buyers you approve, and only the price list you give them.",
    },
    {
      question: "How do orders reach me?",
      answer: "The order is saved in DEALER first. Then the buyer sends it to your WhatsApp.",
    },
    {
      question: "Does DEALER hold my customers’ money?",
      answer: "No. Customers pay you directly, and you record the payment.",
    },
    {
      question: "Can I take my data with me?",
      answer: "Yes. Sellers can export their products, orders and customers.",
    },
  ],
} as const;

export const start = { title: ["Your next order", "starts here."] } as const;

export const footer = {
  groups: {
    product: "Product",
    support: "Support",
    legal: "Legal",
  },
  sample: "Products and figures on this page are examples.",
} as const;
