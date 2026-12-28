import { expect, it } from "vitest";
import { productInput } from "./validation";

it("refuses a unit with hidden characters, because orders and bills keep it", () => {
  const unit = (value: string) => productInput.shape.unit.safeParse(value).success;
  expect(unit("piece")).toBe(true);
  expect(unit("පෙට්ටිය")).toBe(true);
  expect(unit("box\u202e")).toBe(false);
  expect(unit("bo\u0000x")).toBe(false);
});
