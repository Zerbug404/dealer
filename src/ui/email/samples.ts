// Example emails for the development preview (/dev/emails) and the tests. Only `new-order`
// matches an email DEALER sends today; the others show what the blocks are for, and each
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
          { label: "Order", value: "UT-10456" },
          { label: "Customer", detail: "As they typed it", value: "Nimal Perera" },
          { label: "Items", value: "2" },
        ],
        total: { label: "Total", value: "Rs 27,480" },
      },
      { type: "button", label: "Open order", href: "https://www.dealer.lk/w/unitech/orders" },
    ],
    reason: "You got this email because you are a member of UniTech Imports on DEALER.",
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
          { label: "Wireless Earbuds Pro", detail: "2 at LKR 12,990.00", value: "LKR 25,980.00" },
          { label: "USB-C Cable", detail: "1 at LKR 1,500.00", value: "LKR 1,500.00" },
        ],
        total: { label: "Total", value: "LKR 27,480.00" },
      },
      { type: "section", title: "How to pay", text: "Pay UniTech Imports directly." },
      { type: "button", label: "View bill", href: "https://www.dealer.lk/o/example" },
    ],
    reason: "You got this email because you ordered from UniTech Imports.",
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
