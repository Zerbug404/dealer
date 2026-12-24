import type { Industry } from "./home/industry-icon";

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
    title: "DEALER | The B2B commerce platform. A better way to deal.",
    /** Link previews show the headline; the picture and the description say the rest. */
    shareTitle: "DEALER. A better way to deal.",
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
  },
  open: {
    label: "Create your business account",
    short: "Create account",
    note: "Buying is always free.",
    subject: "",
  },
} as const;

/** Sample businesses. Invented names and figures, said so in the footer. */
export const sample = {
  seller: { name: "Halvern Distributors", link: "halvern" },
  buyer: "Orrinfield Stores",
  total: "Rs 1,622,000",
  order: "Order 1042",
  bill: "Bill 0218",
  lines: [
    { quantity: 120, name: "Headphones", amount: "1,068,000" },
    { quantity: 40, name: "Pendant lamp", amount: "554,000" },
  ],
} as const;

export const hero = {
  title: ["A better", "way to", "deal."],
  statement: ["Built for the business", "behind every business."],
  line: "The B2B commerce platform for importers, manufacturers, wholesalers, distributors and retailers.",
  /** What the shared record holds, in the order it happens. */
  record: ["Ordered", "Confirmed", "Billed"],
} as const;

export const sell = {
  title: "Sell",
  line: "One store. The right price for each customer.",
  products: [
    {
      name: "Headphones",
      unit: "Per piece, minimum 20",
      image: "headphones",
      retail: "10,900",
      trade: "8,900",
    },
    {
      name: "Pendant lamp",
      unit: "Per piece",
      image: "lamp",
      retail: "16,500",
      trade: "13,850",
    },
    {
      name: "Wireless speakers",
      unit: "Carton of 6",
      image: "speaker",
      retail: "89,400",
      trade: "74,400",
    },
  ],
  points: [
    "Bring your list from Excel",
    "Choose who sees which price",
    "Sell by piece, pack or carton",
  ],
} as const;

export const buy = {
  title: "Buy",
  line: "Every supplier. One place to order.",
  suppliers: [
    {
      name: "Halvern Distributors",
      status: "Confirmed",
      waiting: false,
      total: "1,622,000",
      items: [
        { image: "headphones", name: "Headphones", quantity: "120 pieces" },
        { image: "lamp", name: "Pendant lamp", quantity: "40 pieces" },
      ],
    },
    {
      name: "Voltrane Imports",
      status: "Waiting for the seller",
      waiting: true,
      total: "684,000",
      items: [
        { image: "arm", name: "Monitor arm", quantity: "24 pieces" },
        { image: "keyboard", name: "Keyboard and mouse", quantity: "40 sets" },
      ],
    },
    {
      name: "Packmere Manufacturing",
      status: "Completed",
      waiting: false,
      total: "48,000",
      items: [{ image: "carton", name: "Shipping carton", quantity: "400 pieces" }],
    },
  ],
  points: ["Ask for your business price", "Send orders by WhatsApp", "Keep every order and bill"],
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
      columns: [
        { value: 8640, label: "Store visits" },
        { value: 5310, label: "Product views" },
        { value: 1480, label: "Added to cart" },
        { value: 612, label: "Orders" },
      ],
    },
    {
      name: "Best sellers",
      note: "Pieces sold, last 30 days. Sample figures.",
      columns: [
        { value: 1840, label: "Headphones", image: "headphones" },
        { value: 1260, label: "Pendant lamps", image: "lamp" },
        { value: 720, label: "Speakers", image: "speaker" },
        { value: 415, label: "Keyboard sets", image: "keyboard" },
      ],
    },
  ],
} as const;

export const network = {
  title: "Behind every business, another business.",
  line: "DEALER connects them, one order at a time.",
  photos: ["Importer", "Distributor", "Retailer"],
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
  sample: "The businesses, products and figures on this page are samples.",
  credits: [
    { by: "Richard Eriksson", href: "https://www.flickr.com/photos/sillygwailo/352556660" },
    { by: "jaymarable", href: "https://www.flickr.com/photos/jaymarable/16669808084" },
    { by: "Patrick Finnegan", href: "https://www.flickr.com/photos/vax-o-matic/2545654709" },
    { by: "EG Focus", href: "https://www.flickr.com/photos/egfocus/6143713246" },
  ],
} as const;
