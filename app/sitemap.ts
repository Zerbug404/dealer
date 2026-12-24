import type { MetadataRoute } from "next";
import { publicOrigin } from "@/lib/site";

/** DEALER's own pages. Stores join when search listing for them is built. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/terms", "/privacy"].map((path) => ({ url: `${publicOrigin}${path}` }));
}
