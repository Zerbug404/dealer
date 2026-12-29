import type { NextConfig } from "next";
import { assertIsolated } from "./src/lib/supabase-projects.mjs";

// A build or dev server set up for the wrong database stops here, before it serves anything.
assertIsolated();

// Business logos and store banners in Supabase Storage (see src/lib/storage.ts). Product
// photos come from DEALER itself, at /images (decision 0041).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const logoPattern = supabaseUrl ? [new URL("/storage/v1/object/public/logos/**", supabaseUrl)] : [];
const bannerPattern = supabaseUrl
  ? [new URL("/storage/v1/object/public/store-banners/**", supabaseUrl)]
  : [];

const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Logos and product photos may be up to 2 MB (the browser usually shrinks them first); the default is 1 MB.
  // Store banners take up to 3 MB of optimised image (banner-actions.ts); multipart
  // adds a little. Stay under Vercel's 4.5 MB request limit.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  partialPrefetching: true,
  // Bill PDFs (src/modules/billing/pdf) render on the server with embedded Geist and
  // colours read from the design tokens.
  serverExternalPackages: ["@react-pdf/renderer"],
  outputFileTracingIncludes: {
    "/w/[business]/bills/[id]/pdf": ["./assets/fonts/**", "./app/globals.css"],
    "/o/[token]/bill/pdf": ["./assets/fonts/**", "./app/globals.css"],
  },
  images: {
    // 31 days, so each resized copy is made once, not daily (Vercel's free plan allows 5,000 a
    // month). Only safe with src/lib/photo-cache.ts, which clears the copies of removed photos.
    minimumCacheTTL: 60 * 60 * 24 * 31,
    // Google profile pictures (only these URLs are stored, see migration 0002), logos and banners.
    remotePatterns: [
      new URL("https://lh3.googleusercontent.com/**"),
      ...logoPattern,
      ...bannerPattern,
    ],
  },
  // Every response: no other site may show our pages in a frame, and browsers must not
  // guess file types. Where two rules set the same header, the later one wins.
  // Order links carry a secret token: never indexed, never sent to another site as a referrer,
  // for every response under /o/ (page, data and errors), not only the HTML.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Private pages, also when the answer is only an empty frame on its way to sign-in.
      ...["/w/:path*", "/admin/:path*", "/account/:path*", "/invite/:path*"].map((source) => ({
        source,
        headers: noindex,
      })),
      // The plain sign-in page may be listed, never one that says where the person was going.
      ...["next", "error"].map((key) => ({
        source: "/sign-in",
        has: [{ type: "query" as const, key }],
        headers: noindex,
      })),
      {
        source: "/o/:token*",
        headers: [...noindex, { key: "Referrer-Policy", value: "same-origin" }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
