// Colours for emails. Mail apps need fixed values in the HTML, and emails are sent from any
// server action, where app/globals.css is not at hand; so the values are repeated here and
// email.test.ts keeps the light ones equal to the design tokens. This is the one file
// scripts/check-tokens.mjs lets hold raw colours. Dark values: docs/design/tokens.md.

export const light = {
  bg: "#f7f8fa",
  surface: "#ffffff",
  muted: "#eef0f3",
  border: "#e4e7ec",
  text: "#17212b",
  "text-secondary": "#5b6672",
  "text-on-brand": "#ffffff",
  "brand-900": "#103b32",
  "brand-600": "#087f4f",
  "brand-700": "#06683f",
  "brand-50": "#e8f4ee",
  warning: "#b54708",
  "warning-bg": "#fef3e2",
  danger: "#c0362c",
  "danger-bg": "#fdeceb",
  info: "#1d5fbf",
  "info-bg": "#eaf1fc",
} as const;

export type EmailColour = keyof typeof light;

/** For mail apps that follow the reader's dark setting. Buttons and the header band keep the brand greens. */
export const dark: Record<EmailColour, string> = {
  bg: "#10161c",
  surface: "#1a222b",
  muted: "#26303b",
  border: "#33404d",
  text: "#edf0f3",
  "text-secondary": "#a9b4bf",
  "text-on-brand": "#ffffff",
  "brand-900": "#103b32",
  "brand-600": "#087f4f",
  "brand-700": "#6fd3a5",
  "brand-50": "#17382c",
  warning: "#f6b766",
  "warning-bg": "#3a2a14",
  danger: "#f59a92",
  "danger-bg": "#40211f",
  info: "#93bbf5",
  "info-bg": "#1a2c47",
};
