import type { MetadataRoute } from "next";
import { publicOrigin } from "@/lib/site";

/** Private pages carry a noindex tag, which a crawler must be able to read, or redirect to sign in. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${publicOrigin}/sitemap.xml`,
  };
}
