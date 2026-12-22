import { expect, it } from "vitest";
import { readSearchText } from "./workspace-search";

it("reads 2 to 100 characters of text, without control characters", () => {
  expect(readSearchText(" lamp ")).toBe("lamp");
  expect(readSearchText("la\u0000mp")).toBe("la mp");
  expect(readSearchText("12")).toBe("12");
  expect(readSearchText("x".repeat(500))).toHaveLength(100);
  for (const short of [null, "", " a ", "\u0000\u0000\u0000"]) {
    expect(readSearchText(short)).toBeNull();
  }
});
