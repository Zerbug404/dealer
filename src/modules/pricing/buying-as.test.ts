import { describe, expect, it } from "vitest";
import { resolveBuyer } from "./buying-as";

// Who an order is for (decision 0033): never guessed when a person has several businesses.

const galle = { id: "galle", name: "Galle Hardware" };
const kandy = { id: "kandy", name: "Kandy Traders" };

describe("resolveBuyer", () => {
  it("is the person themselves without a business, and their only business with one", () => {
    expect(resolveBuyer([], undefined)).toEqual({ buyer: null, mustChoose: false });
    expect(resolveBuyer([], "kandy")).toEqual({ buyer: null, mustChoose: false });
    expect(resolveBuyer([kandy], undefined)).toEqual({ buyer: kandy, mustChoose: false });
    expect(resolveBuyer([kandy], "left-long-ago")).toEqual({ buyer: kandy, mustChoose: false });
  });

  it("is the remembered one of several, and nobody until one is chosen", () => {
    expect(resolveBuyer([galle, kandy], "kandy")).toEqual({ buyer: kandy, mustChoose: false });
    expect(resolveBuyer([galle, kandy], undefined)).toEqual({ buyer: null, mustChoose: true });
    // A business they left, or one that was never theirs, is not a choice.
    expect(resolveBuyer([galle, kandy], "matara")).toEqual({ buyer: null, mustChoose: true });
  });
});
