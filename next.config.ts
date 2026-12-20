import type { NextConfig } from "next";

// Business logos in the Supabase `logos` bucket (see src/lib/storage.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const logoPattern = supabaseUrl ? [new URL("/storage/v1/object/public/logos/**", supabaseUrl)] : [];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Logos may be up to 2 MB (the browser usually shrinks them first); the default is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  partialPrefetching: true,
  images: {
    // Google profile pictures (only these URLs are stored, see migration 0002) and logos.
    remotePatterns: [new URL("https://lh3.googleusercontent.com/**"), ...logoPattern],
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
