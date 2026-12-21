import { describe, expect, it } from "vitest";
import {
  checkoutSettingsInput,
  defaultCheckoutSettings,
  effectivePrefix,
  readCheckoutSettings,
} from "./checkout-settings";
import { defaultMessageTemplate } from "./rules";

const input = {
  orderPrefix: "",
  pickup: true,
  delivery: false,
  deliveryFee: "",
  freeDeliveryOver: "",
  messageTemplate: defaultMessageTemplate,
};

describe("reading checkout settings", () => {
  it("fills every default for missing or broken settings", () => {
    expect(readCheckoutSettings(null)).toEqual(defaultCheckoutSettings);
    expect(
      readCheckoutSettings({
        orderPrefix: "toolong!",
        pickup: "yes",
        deliveryFee: -1,
        freeDeliveryOver: 1.5,
        messageTemplate: "No link here",
      }),
    ).toEqual(defaultCheckoutSettings);
  });

  it("never leaves a store with no way to receive an order", () => {
    expect(readCheckoutSettings({ pickup: false, delivery: false }).pickup).toBe(true);
    expect(readCheckoutSettings({ pickup: false, delivery: true })).toMatchObject({
      pickup: false,
      delivery: true,
    });
  });

  it("uses the saved prefix or the default from the name", () => {
    expect(effectivePrefix(defaultCheckoutSettings, "Haction Lanka")).toBe("HA");
    expect(effectivePrefix({ ...defaultCheckoutSettings, orderPrefix: "HLX" }, "Haction")).toBe(
      "HLX",
    );
  });
});

describe("saving checkout settings", () => {
  it("reads rupees as cents and capitalises the prefix", () => {
    const parsed = checkoutSettingsInput.parse({
      ...input,
      orderPrefix: " hl ",
      delivery: true,
      deliveryFee: "350",
      freeDeliveryOver: "Rs 20,000.50",
    });
    expect(parsed).toEqual({
      orderPrefix: "HL",
      pickup: true,
      delivery: true,
      deliveryFee: 350_00,
      freeDeliveryOver: 20_000_50,
      messageTemplate: defaultMessageTemplate,
    });
  });

  it("drops delivery amounts when delivery is off and keeps an empty prefix as the default", () => {
    expect(
      checkoutSettingsInput.parse({ ...input, deliveryFee: "350", freeDeliveryOver: "100" }),
    ).toMatchObject({ orderPrefix: null, deliveryFee: 0, freeDeliveryOver: null });
  });

  it("explains what is wrong", () => {
    const issue = (value: object) =>
      checkoutSettingsInput.safeParse({ ...input, ...value }).error?.issues[0];
    expect(issue({ orderPrefix: "H1" })?.path).toEqual(["orderPrefix"]);
    expect(issue({ pickup: false, delivery: false })?.message).toBe(
      "Offer pickup, delivery or both.",
    );
    expect(issue({ delivery: true, deliveryFee: "abc" })?.path).toEqual(["deliveryFee"]);
    expect(issue({ messageTemplate: "Order {number} total {total}" })?.message).toBe(
      "Add {items} and {link} to the message.",
    );
    expect(issue({ messageTemplate: `${defaultMessageTemplate}\u202e` })?.message).toBe(
      "Remove special characters.",
    );
  });
});
