import type { Metadata } from "next";
import { publicOrigin } from "@/lib/site";

const preview = { title: "Order details", description: "Open the link to view this order." };

/**
 * For every order link, valid or not: private to search engines and referrers, and one fixed
 * preview in chat apps, so a preview never says anything about an order.
 */
export function orderLinkMetadata(title: string): Metadata {
  return {
    metadataBase: new URL(publicOrigin),
    title,
    description: preview.description,
    robots: { index: false, follow: false },
    // Never to another site. Our own needs it: a form sent before the scripts load has no origin
    // under "no-referrer", and Next.js refuses it.
    referrer: "same-origin",
    openGraph: {
      type: "website",
      siteName: "DEALER",
      ...preview,
      images: [
        { url: "/order-preview.png", width: 1200, height: 630, alt: "DEALER order details" },
      ],
    },
    twitter: { card: "summary_large_image", ...preview, images: ["/order-preview.png"] },
  };
}
