// The admin pages' URLs (client-safe): status tab, search and page
// (docs/specs/M6-launch.md, ticket 4). Anything malformed falls back to the default.
import { z } from "zod";
import { businessStatuses, type BusinessStatus } from "./rules";

export type BusinessTab = BusinessStatus | "all";
export const businessTabs = [...businessStatuses, "all"] as const;
export const maxAdminSearch = 200;

/** The first value when a parameter is repeated. */
const one = (value: unknown) => (Array.isArray(value) ? value[0] : value);
const pageParam = z.preprocess(one, z.coerce.number().int().min(1).max(10_000).catch(1));

const businessListQuery = z.object({
  status: z.preprocess(one, z.enum(businessTabs).catch("active")),
  q: z.preprocess(
    one,
    z
      .string()
      .catch("")
      .transform((text) => text.trim().slice(0, maxAdminSearch)),
  ),
  page: pageParam,
});
export type BusinessListQuery = { tab: BusinessTab; search: string; page: number };

type Params = Record<string, string | string[] | undefined>;

export function parseBusinessListQuery(params: Params): BusinessListQuery {
  const { status, q, page } = businessListQuery.parse(params);
  return { tab: status, search: q, page };
}

export function businessListHref(query: BusinessListQuery): string {
  const params = new URLSearchParams();
  if (query.tab !== "active") params.set("status", query.tab);
  if (query.search) params.set("q", query.search);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `/admin?${text}` : "/admin";
}

export type AuditQuery = { businessId: string | null; page: number };

/** A business id that is not one is kept, so the page answers "not found", not everything. */
export function parseAuditQuery(params: Params): AuditQuery {
  const id = one(params.business);
  return {
    businessId: typeof id === "string" && id !== "" ? id : null,
    page: pageParam.parse(params.page),
  };
}

export function auditHref(query: AuditQuery): string {
  const params = new URLSearchParams();
  if (query.businessId) params.set("business", query.businessId);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `/admin/audit?${text}` : "/admin/audit";
}

export function parseAccessQuery(params: Params): { page: number } {
  return { page: pageParam.parse(params.page) };
}

export function accessHref(page: number): string {
  return page > 1 ? `/admin/access?page=${page}` : "/admin/access";
}
