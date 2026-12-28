import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accessMessage } from "./access-request";
import { buy, footer, join, sample, site, trades } from "./content";
import { orderLines, purchases, total } from "./home/samples";
import { joinHref } from "./join-link";
import { structuredData } from "./structured-data";
import { WhatsAppButton } from "./whatsapp-button";
import { yearInColombo } from "./year";

describe("website content", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("asks for access by email during the pilot, and never offers open sign-up", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "hello@example.com");
    expect(site.access).toBe("pilot");
    expect(joinHref()).toBe("mailto:hello@example.com?subject=Request%20access%20to%20DEALER");
  });

  it("goes to sign in when there is nobody to write to", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "");
    expect(joinHref()).toBe("/sign-in");
  });

  it("offers WhatsApp only when there is a number", () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_WHATSAPP", "");
    expect(renderToStaticMarkup(createElement(WhatsAppButton))).toBe("");
    vi.stubEnv("NEXT_PUBLIC_CONTACT_WHATSAPP", "+94 00 000 0000");
    const button = renderToStaticMarkup(createElement(WhatsAppButton));
    expect(button).toContain(join.pilot.whatsapp);
  });

  it("puts the visitor's details in one message, or leaves them to fill in", () => {
    const details = {
      person: "Nimal",
      business: "Example Traders",
      city: "Kandy",
      phone: "+94 77 123 4567",
    };
    expect(accessMessage(details)).toBe(
      "Hello DEALER team,\n\nI would like to request access for my business.\n\n" +
        "*Name:* Nimal\n*Business name:* Example Traders\n*City:* Kandy\n" +
        "*Phone number:* +94 77 123 4567\n\nThank you.",
    );
    expect(accessMessage()).toContain("*City:* \n*Phone number:* \n");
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
    expect(site.seo.description.length).toBeLessThanOrEqual(160);
    expect(site.seo.title).toMatch(/^Dealer /);
    expect(site.seo.title.length).toBeLessThanOrEqual(60);
  });
});
