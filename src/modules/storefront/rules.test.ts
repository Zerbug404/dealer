import { describe, expect, it } from "vitest";
import { productCountLabel, storeGreeting, whatsappChatLink } from "./rules";

describe("whatsappChatLink", () => {
  it("links to the number's digits with the message encoded", () => {
    expect(whatsappChatLink("+94771234567", "Hello A & B?")).toBe(
      "https://wa.me/94771234567?text=Hello%20A%20%26%20B%3F",
    );
  });

  it("returns null when there is no usable number", () => {
    expect(whatsappChatLink("", "Hi")).toBeNull();
    expect(whatsappChatLink("+1234", "Hi")).toBeNull();
    expect(whatsappChatLink("+1234567890123456", "Hi")).toBeNull();
  });
});

describe("storeGreeting", () => {
  it("names the store", () => {
    expect(storeGreeting("Unitech")).toBe("Hello Unitech, I found your store on DEALER.");
  });
});

describe("productCountLabel", () => {
  it("groups thousands and uses the singular for one", () => {
    expect(productCountLabel(0)).toBe("0 products");
    expect(productCountLabel(1)).toBe("1 product");
    expect(productCountLabel(1580)).toBe("1,580 products");
  });
});
