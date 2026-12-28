import { describe, expect, it } from "vitest";
import { tidyCode } from "./code-digits";

describe("tidyCode", () => {
  it("keeps only the digits of what was pasted", () => {
    expect(tidyCode("123 456", 7)).toEqual({ code: "123456", caret: 6 });
    expect(tidyCode("Your code: 123-456.", 19)).toEqual({ code: "123456", caret: 6 });
  });

  it("ignores letters without moving the caret past a digit", () => {
    expect(tidyCode("12a34", 3)).toEqual({ code: "1234", caret: 2 });
  });

  it("ignores more digits typed at the end of a full code", () => {
    expect(tidyCode("1234567", 7)).toEqual({ code: "123456", caret: 6 });
  });

  it("replaces the digit after the caret when one is typed inside a full code", () => {
    // 123456 with the caret before the 3, then 9.
    expect(tidyCode("1293456", 3)).toEqual({ code: "129456", caret: 3 });
  });

  it("lets a pasted code replace the one already there", () => {
    expect(tidyCode("123456999999", 6)).toEqual({ code: "123456", caret: 6 });
  });

  it("makes room for a digit inside a part of a code", () => {
    expect(tidyCode("1923", 2)).toEqual({ code: "1923", caret: 2 });
  });
});
