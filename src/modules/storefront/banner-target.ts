// Where a banner's button leads, as the owner picks it. Slides store a plain link
// (src/modules/accounts/settings.ts); these two read and write it. Client-safe.
import { storePath, storeProductId } from "@/lib/store-path";
import { storeProductSearch } from "./rules";

export type BannerTarget =
  | { kind: "none" }
  | { kind: "products" }
  | { kind: "category"; slug: string }
  | { kind: "product"; id: string }
  | { kind: "address"; link: string };

/** The link to store for a target, empty for none. */
export function bannerTargetLink(store: string, target: BannerTarget): string {
  switch (target.kind) {
    case "none":
      return "";
    case "products":
      return storePath(store, "/products");
    case "category":
      return storePath(store, `/products${storeProductSearch({ category: target.slug })}`);
    case "product":
      return storePath(store, `/products/${target.id}`);
    case "address":
      return target.link;
  }
}

/** What a stored link points to. Anything but a plain page of this store is an address. */
export function readBannerTarget(store: string, link: string): BannerTarget {
  if (!link) return { kind: "none" };
  const list = storePath(store, "/products");
  if (link === list) return { kind: "products" };
  const id = link.startsWith(`${list}/`) ? storeProductId(link) : undefined;
  if (id) return { kind: "product", id };
  if (link.startsWith(`${list}?`)) {
    const slug = new URLSearchParams(link.slice(list.length)).get("category");
    // Only when nothing else is asked for, so no part of a typed address is lost.
    if (slug && bannerTargetLink(store, { kind: "category", slug }) === link) {
      return { kind: "category", slug };
    }
  }
  return { kind: "address", link };
}
