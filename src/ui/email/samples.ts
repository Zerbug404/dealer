// Example emails for the development preview (/dev/emails) and the tests. Only `new-order`,
// `trade-request` and `demo-invitation` match emails DEALER sends today; the others show what the blocks are for, and each
// real one is written in its own module when its feature is built (docs/email.md).
import type { EmailContent } from "./layout";

const reason = "You got this email because you use DEALER.";

export const samples = {
  "new-order": {
    subject: "New order UT-10456 for UniTech Imports",
    preview: "2 items, Rs 27,480. Open it to confirm or decline.",
    heading: "New order for UniTech Imports",
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Order", value: "UT-10456", kind: "code" },
          { label: "Customer", detail: "As they typed it", value: "Nimal Perera" },
          { label: "Items", value: "2" },
        ],
        total: { label: "Total", value: "Rs 27,480" },
      },
      {
        type: "button",
        label: "Open order",
        href: "https://www.dealer.lk/w/unitech/orders?status=all&order=2f1c7a52-93be-4d0e-8a61-0b7d5f3e9c14",
      },
    ],
    reason:
      "You got this email because you are a member of UniTech Imports on DEALER. An owner can turn these emails off in Settings.",
  },
  "trade-request": {
    subject: "New trade request for UniTech Imports",
    preview: "Open it to approve or decline.",
    heading: "New trade request for UniTech Imports",
    blocks: [
      {
        type: "summary",
        rows: [{ label: "Business", detail: "As they named it", value: "Kandy Traders" }],
      },
      { type: "text", text: "They see your retail prices until you approve them." },
      {
        type: "button",
        label: "Open request",
        href: "https://www.dealer.lk/w/unitech/trade-requests",
      },
    ],
    reason:
      "You got this email because you are an owner of UniTech Imports on DEALER. You can turn these emails off in Settings.",
  },
  "demo-invitation": {
    subject: "Your private DEALER demo is ready",
    preview: "Try made-up stores as a seller and as a buyer, until 12 Jan 2027.",
    heading: "Your private demo is ready",
    blocks: [
      {
        type: "text",
        text: "DEALER invited you to try its demo businesses. Run a store as the seller, then order from it as a retail or trade buyer. You work in your own copy, and nothing you do there reaches a real business.",
      },
      {
        type: "summary",
        rows: [
          { label: "Google account", value: "nimal@example.com" },
          { label: "Time left", value: "14 days" },
          { label: "Access ends", value: "12 Jan 2027" },
        ],
      },
      { type: "button", label: "Explore your private demo", href: "https://www.dealer.lk/demo" },
      {
        type: "section",
        title: "How to sign in",
        text: "Open the link and choose Sign in with Google. Use nimal@example.com: the demos open only for this account. Then pick a business and open its dashboard or its storefront.",
      },
    ],
    reason: "You got this email because DEALER gave this address access to its demo.",
    security: "If you did not expect this, ignore this email. Nothing happens unless you sign in.",
  },
  "verification-code": {
    subject: "Your DEALER code",
    preview: "Use this code within 10 minutes.",
    heading: "Confirm it is you",
    blocks: [
      { type: "text", text: "Enter this code on the page you have open." },
      { type: "code", code: "482913", note: "Works once, for 10 minutes." },
    ],
    reason,
    security: "If you did not ask for this code, ignore this email and share it with no one.",
  },
  "security-alert": {
    subject: "Two-step sign-in was turned off",
    preview: "If this was not you, act now.",
    heading: "Two-step sign-in was turned off",
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Account", value: "nimal@example.com" },
          { label: "When", value: "20 Dec 2026, 10:24 AM" },
        ],
      },
      {
        type: "alert",
        tone: "danger",
        title: "Was this not you?",
        text: "Secure your Google account first, then set up two-step sign-in again.",
      },
      {
        type: "button",
        label: "Review security",
        href: "https://www.dealer.lk/account/two-step",
      },
    ],
    reason,
  },
  bill: {
    subject: "Bill INV-00042 from UniTech Imports",
    preview: "LKR 27,480.00 for order UT-10456.",
    heading: "Your bill from UniTech Imports",
    blocks: [
      {
        type: "summary",
        rows: [
          {
            kind: "item",
            label: "Wireless Earbuds Pro",
            detail: "2 at LKR 12,990.00",
            value: "LKR 25,980.00",
          },
          {
            kind: "item",
            label: "USB-C Cable",
            detail: "1 at LKR 1,500.00",
            value: "LKR 1,500.00",
          },
        ],
        total: { label: "Total", value: "LKR 27,480.00" },
      },
      { type: "section", title: "How to pay", text: "Pay UniTech Imports directly." },
      { type: "button", label: "View bill", href: "https://www.dealer.lk/o/example" },
    ],
    reason: "You got this email because you ordered from UniTech Imports.",
  },
  "long-names": {
    subject: "Long names",
    preview: "Names as long as DEALER allows.",
    heading: "New order for Kandy Wholesale Electrical and Household Goods Distributors",
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Order", value: "KANDYWH-1045678", kind: "code" },
          {
            label: "Customer",
            detail: "As they typed it",
            value: "Wickramasinghe Arachchige Don Nimal Priyantha Perera, Wickramasinghe Stores",
          },
        ],
        total: { label: "Total", value: "Rs 1,234,567,890.50" },
      },
    ],
    reason,
  },
  alerts: {
    subject: "Every alert tone",
    preview: "Information, success, warning and danger.",
    heading: "Every alert tone",
    blocks: [
      { type: "alert", tone: "info", title: "Information", text: "Something worth knowing." },
      { type: "alert", tone: "success", title: "Success", text: "Something finished well." },
      { type: "alert", tone: "warning", title: "Warning", text: "Something needs a look soon." },
      { type: "alert", tone: "danger", title: "Danger", text: "Something needs action now." },
    ],
    reason,
  },
} satisfies Record<string, EmailContent>;
