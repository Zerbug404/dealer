import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskOnWhatsApp } from "../(auth)/beta/ask-on-whatsapp";
import { buy, footer, join, sample, site, trades } from "./content";
import { orderLines, purchases, total } from "./home/samples";
import { JoinLink, whatsappHref } from "./join-link";
import { structuredData } from "./structured-data";
import { yearInColombo } from "./year";

describe("website content", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("leads to the beta registration during the pilot, never to open sign-up or WhatsApp", () => {
    expect(site.access).toBe("pilot");
    const link = renderToStaticMarkup(createElement(JoinLink));
    expect(link).toContain('href="/beta"');
    expect(link).toContain("Get beta access");
  });

  it("offers WhatsApp for questions only when there is a number", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_WHATSAPP", "");
    expect(whatsappHref()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_CONTACT_WHATSAPP", "+94 00 000 0000");
    expect(whatsappHref()).toBe(
      `https://wa.me/94000000000?text=${encodeURIComponent(join.pilot.message)}`,
    );
  });

  it("shows the WhatsApp button beside a closed registration only when there is a number", () => {
    const button = (href: string | null) =>
      renderToStaticMarkup(createElement(AskOnWhatsApp, { href }));
    expect(button(null)).toBe("");
    expect(button("https://wa.me/94000000000")).toContain('href="https://wa.me/94000000000"');
  });

  it("credits the photos, as their licence asks", () => {
    expect(footer.photos.licenceHref).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(footer.photos.source).toBe("Amazon Berkeley Objects");
  });

  it("has a sample order that adds up to the same total for any goods", () => {
    for (const trade of trades) {
      expect(total(orderLines(trade)), trade.name).toBe(sample.total);
      expect(purchases(trade)).toHaveLength(buy.suppliers.length);
      for (const { name, retail, trade: price } of trade.products)
        expect(price, name).toBeLessThan(retail);
    }
  });

  it("names nobody, so any business can see itself", () => {
    expect([sample.seller, sample.buyer, sample.store.name]).toEqual([
      "Your business",
      "Your customer",
      "Your store",
    ]);
  });

  it("turns the copyright year at midnight in Colombo", () => {
    expect(yearInColombo(new Date("2026-12-31T18:29:59Z"))).toBe("2026");
    expect(yearInColombo(new Date("2026-12-31T18:30:00Z"))).toBe("2027");
  });

  it("describes a platform to search engines, with nothing unconfirmed", () => {
    const facts = JSON.stringify(structuredData());
    expect(facts).toContain("B2B commerce platform");
    expect(facts).not.toMatch(/legalName|address|aggregateRating|offers|marketplace|HACTION/i);
    expect(facts).toContain('"alternateName":["Dealer.lk","dealer.lk"]');
    expect(site.seo.description.length).toBeLessThanOrEqual(160);
    expect(site.seo.title).toMatch(/^Dealer: /);
    expect(site.seo.title.length).toBeLessThanOrEqual(60);
  });
});
