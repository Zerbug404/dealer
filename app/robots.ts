import type { MetadataRoute } from "next";
import { publicOrigin } from "@/lib/site";

/** Private pages are kept out of search by their own noindex tag, which a crawler must be able to read. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${publicOrigin}/sitemap.xml`,
  };
}
