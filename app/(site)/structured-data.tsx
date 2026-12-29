import { publicOrigin } from "@/lib/site";
import { site } from "./content";

/**
 * What DEALER is, for search engines: a business platform, not a marketplace or a shop.
 * No company, address, rating or price, because none of those is confirmed yet.
 */
export function structuredData() {
  const url = `${publicOrigin}/`;
  const organization = { "@id": `${url}#organization` };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        ...organization,
        name: "DEALER",
        url,
        logo: `${publicOrigin}/apple-icon.png`,
        slogan: "A better way to deal.",
      },
      {
        "@type": "WebSite",
        "@id": `${url}#website`,
        name: "DEALER",
        // What Google may show when it finds the name too general (its own advice for site names).
        alternateName: ["Dealer.lk", "dealer.lk"],
        url,
        inLanguage: "en",
        publisher: organization,
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${url}#platform`,
        name: "DEALER",
        url,
        description: site.seo.description,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "B2B commerce platform",
        operatingSystem: "Web",
        provider: organization,
      },
    ],
  };
}

export function StructuredData() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(structuredData()).replaceAll("<", "\\u003c"),
      }}
    />
  );
}
