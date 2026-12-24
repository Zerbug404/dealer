import type { Metadata } from "next";
import type { ReactNode } from "react";
import { site, type SectionId } from "./content";
import { BuySection } from "./home/buy";
import { FreeSection, NetworkSection, QuestionsSection, StartSection } from "./home/closing";
import { GrowSection } from "./home/grow";
import { Hero } from "./home/hero";
import { ManageSection } from "./home/manage";
import { Opening } from "./home/opening";
import { SellSection } from "./home/sell";
import { SiteMotion } from "./home/site-motion";
import { StructuredData } from "./structured-data";

const { title, shareTitle, description } = site.seo;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "DEALER", url: "/", title: shareTitle, description },
  twitter: { card: "summary_large_image", title: shareTitle, description },
};

const sections: Record<SectionId, () => ReactNode> = {
  sell: SellSection,
  buy: BuySection,
  manage: ManageSection,
  grow: GrowSection,
  network: NetworkSection,
  free: FreeSection,
  questions: QuestionsSection,
  start: StartSection,
};

export default function Home() {
  return (
    <main id="content" tabIndex={-1}>
      <StructuredData />
      <Hero />
      {site.sections
        .filter(({ on }) => on)
        .map(({ id }) => {
          const Section = sections[id];
          return <Section key={id} />;
        })}
      <SiteMotion />
      {site.motion.opening ? <Opening /> : null}
    </main>
  );
}
