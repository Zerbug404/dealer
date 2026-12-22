import { describe, expect, it } from "vitest";
import { analyticsEventKinds } from "./schema";
import { funnelSteps, stepRate } from "./rules";

describe("funnelSteps", () => {
  it("covers every event kind once, in order", () => {
    expect(funnelSteps.map((step) => step.kind)).toEqual([...analyticsEventKinds]);
  });
});

describe("stepRate", () => {
  it("rounds half up and has no rate after an empty step", () => {
    expect(stepRate(1, 8)).toBe(13);
    expect(stepRate(1, 3)).toBe(33);
    expect(stepRate(2, 3)).toBe(67);
    expect(stepRate(12, 4)).toBe(300);
    expect(stepRate(0, 5)).toBe(0);
    expect(stepRate(3, 0)).toBeNull();
  });
});
