import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buy, grow, manage, sample, sell, site } from "./content";
import { joinHref } from "./join-link";

const cents = (amount: string) => Number(amount.replace(/[^0-9]/g, ""));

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

  it("has sample figures that add up", () => {
    const total = sample.lines.reduce((sum, line) => sum + cents(line.amount), 0);
    expect(total).toBe(cents(sample.total));
    for (const line of sample.lines) {
      const product = sell.products.find(({ name }) => line.name.startsWith(name));
      expect(line.quantity * cents(product?.trade ?? "")).toBe(cents(line.amount));
    }
    expect(buy.suppliers[0].total).toBe(sample.total.replace("Rs ", ""));
    expect(manage.steps).toHaveLength(4);
  });

  it("has every picture it names", () => {
    const images = [
      ...sell.products.map(({ image }) => image),
      ...buy.suppliers.flatMap(({ items }) => items.map(({ image }) => image)),
      ...grow.reports.flatMap(({ columns }) =>
        columns.flatMap((column) => ("image" in column ? [column.image] : [])),
      ),
    ];
    for (const image of images)
      expect(existsSync(`public/assets/website/${image}.webp`), image).toBe(true);
  });
});
