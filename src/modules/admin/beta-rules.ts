// The beta registration (decision 0044): what people send, what admins filter by, and the
// words of the page. Client-safe. Everything about the beta is in the beta-* files here,
// app/(auth)/beta and app/admin/registrations, so it can be taken out in one go.
import { z } from "zod";
import { isDay } from "@/lib/time";
import { businessTypes, type BusinessType } from "@/modules/accounts/business-types";
import { buyingBusinessInput, hiddenMessage, visible } from "@/modules/accounts/rules";

/** The words of the page until an admin writes others. */
export const betaPageDefaults = {
  heading: "Get beta access",
  intro:
    "Tell us about your business. The beta is by invitation. Demo access is free. Selling is a paid plan, and we agree the price with you first.",
  thanks: "We will write to you on WhatsApp with the next steps.",
} as const;
export type BetaPageText = Record<keyof typeof betaPageDefaults, string>;
export type BetaPage = BetaPageText & { isOpen: boolean };

export const betaTextLimits = { heading: 80, intro: 300, thanks: 300 } as const;

export const betaWants = ["sell", "buy", "both"] as const;
export type BetaWants = (typeof betaWants)[number];
export const betaWantsLabels: Record<BetaWants, string> = {
  sell: "Sell",
  buy: "Buy",
  both: "Sell and buy",
};

/** `approved`: DEALER said yes. `invited`: they know how to start. `onboarded`: they use it. */
export const betaStatuses = [
  "new",
  "contacted",
  "approved",
  "invited",
  "onboarded",
  "declined",
] as const;
export type BetaStatus = (typeof betaStatuses)[number];
export const betaStatusLabels: Record<BetaStatus, string> = {
  new: "New",
  contacted: "Contacted",
  approved: "Approved",
  invited: "Invited",
  onboarded: "Onboarded",
  declined: "Declined",
};

/** What the form sends: the rules for adding a business, the person, and what they want. */
export const betaRegistrationInput = z.object({
  person: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Use 80 characters or fewer.")
    .refine(visible, hiddenMessage),
  /** The Google account they will sign in with. Only typed, so nothing trusts that it is theirs. */
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter your Google email.")
    .max(254, "Use 254 characters or fewer.")
    .pipe(z.email("Enter an email address like name@gmail.com.")),
  ...buyingBusinessInput.shape,
  wants: z.enum(betaWants, "Choose what you want to do."),
  businessType: z
    .enum(["", ...businessTypes], "Choose a business type.")
    .transform((type) => type || null),
});
export const betaFields = [
  "person",
  "email",
  "name",
  "whatsapp",
  "city",
  "wants",
  "businessType",
] as const satisfies (keyof z.input<typeof betaRegistrationInput>)[];
export type BetaField = (typeof betaFields)[number];

const text = (key: keyof typeof betaTextLimits) =>
  z
    .string()
    .trim()
    .max(betaTextLimits[key], `Use ${betaTextLimits[key]} characters or fewer.`)
    .refine(visible, hiddenMessage)
    // The standard words are not saved, so changing them in the code still changes the page.
    .transform((value) => (value === "" || value === betaPageDefaults[key] ? null : value));
export const betaPageTextInput = z.object({
  heading: text("heading"),
  intro: text("intro"),
  thanks: text("thanks"),
});

// The list's address ----------------------------------------------------------------

export type BetaTab = BetaStatus | "all";
export const betaTabs = ["all", ...betaStatuses] as const;
export type BetaFilters = {
  search: string;
  city: string;
  type: BusinessType | null;
  wants: Exclude<BetaWants, "both"> | null;
  /** Days in Sri Lanka, inclusive. */
  from: string | null;
  to: string | null;
};
export type BetaListQuery = BetaFilters & { tab: BetaTab; page: number };

const one = (value: unknown) => (Array.isArray(value) ? value[0] : value);
const line = (max: number) =>
  z.preprocess(
    one,
    z
      .string()
      .catch("")
      // Control characters are never part of a search, and Postgres refuses NUL.
      .transform((value) =>
        value
          .replace(/\p{Cc}/gu, "")
          .trim()
          .slice(0, max),
      ),
  );
const day = z.preprocess(one, z.string().refine(isDay).nullable().catch(null));
const listQuery = z.object({
  status: z.preprocess(one, z.enum(betaTabs).catch("all")),
  q: line(100),
  city: line(80),
  type: z.preprocess(one, z.enum(businessTypes).nullable().catch(null)),
  wants: z.preprocess(one, z.enum(["sell", "buy"]).nullable().catch(null)),
  from: day,
  to: day,
  page: z.preprocess(one, z.coerce.number().int().min(1).max(10_000).catch(1)),
});

export function parseBetaListQuery(params: Record<string, unknown>): BetaListQuery {
  const { status, q, ...rest } = listQuery.parse(params);
  const query = { tab: status, search: q, ...rest };
  // Dates given the wrong way round still mean the days between them.
  if (query.from && query.to && query.from > query.to) {
    [query.from, query.to] = [query.to, query.from];
  }
  return query;
}

/** The address parameters of a query, without the defaults. */
export function betaListParams(query: BetaListQuery): Record<string, string> {
  const { tab, search, city, type, wants, from, to, page } = query;
  return Object.fromEntries(
    Object.entries({
      status: tab === "all" ? "" : tab,
      q: search,
      city,
      type,
      wants,
      from,
      to,
      page: page > 1 ? String(page) : "",
    }).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
}

export function betaListHref(query: BetaListQuery): string {
  const params = new URLSearchParams(betaListParams(query)).toString();
  return params ? `/admin/registrations?${params}` : "/admin/registrations";
}

export function hasBetaFilters({ search, city, type, wants, from, to }: BetaFilters): boolean {
  return Boolean(search || city || type || wants || from || to);
}
