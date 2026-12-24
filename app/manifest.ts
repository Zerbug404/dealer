import type { MetadataRoute } from "next";

/** The name and icon a phone uses when DEALER is saved to its home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dealer",
    short_name: "Dealer",
    start_url: "/",
    display: "browser",
    icons: [
      { src: "/assets/icons/dealer-192.png", sizes: "192x192", type: "image/png" },
      { src: "/assets/icons/dealer-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/assets/icons/dealer-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
