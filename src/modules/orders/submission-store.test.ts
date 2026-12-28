import { describe, expect, it } from "vitest";
import { linesToCheck, parseSubmission, type Submission } from "./submission-store";

const now = Date.UTC(2026, 11, 24, 12);
const line = (digit: string, quantity: number) => ({
  variantId: `${digit.repeat(8)}-0000-4000-8000-000000000000`,
  quantity,
});
const submission: Submission = {
  id: "11111111-1111-4111-8111-111111111111",
  at: now - 1000,
  cart: [line("a", 5), line("b", 1)],
  sent: [line("a", 6)],
};
const parse = (change: object = {}) =>
  parseSubmission(JSON.stringify({ ...submission, ...change }), now);

describe("parseSubmission", () => {
  it("reads back what was stored, for 24 hours", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(parse()).toEqual(submission);
    expect(parse({ at: now - day + 1 })).not.toBeNull();
    expect(parse({ at: now - day })).toBeNull();
    // Made in the future: the clock was changed, so its age is not known.
    expect(parse({ at: now + 1 })).toBeNull();
  });

  it("keeps the unit of what was sent, and drops one that is malformed", () => {
    const sent = [{ ...line("a", 6), unit: "box" }, line("b", 1)];
    expect(parse({ sent })?.sent).toEqual(sent);
    for (const unit of ["", "x".repeat(21), 5, null]) {
      expect(parse({ sent: [{ ...line("a", 6), unit }] })?.sent).toEqual([line("a", 6)]);
    }
    expect(parse({ sent: [null, line("a", 6)] })?.sent).toEqual([line("a", 6)]);
  });

  it("drops anything malformed", () => {
    for (const raw of [null, "", "{", "null", "[]", '"x"']) {
      expect(parseSubmission(raw, now)).toBeNull();
    }
    for (const change of [{ id: "1" }, { id: 1 }, { at: "1" }, { sent: [] }, { sent: null }]) {
      expect(parse(change)).toBeNull();
    }
  });
});

describe("linesToCheck", () => {
  it("asks about what was sent unless the cart changed since", () => {
    expect(linesToCheck(submission, submission.cart)).toEqual(submission.sent);
    expect(linesToCheck(submission, [])).toEqual(submission.sent);
    expect(linesToCheck(submission, [line("a", 6)])).toEqual([line("a", 6)]);
  });
});
