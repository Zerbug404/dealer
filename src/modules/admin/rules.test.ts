import { expect, it } from "vitest";
import { describeAccessChange, type AccessChange } from "./rules";

it.each<[string, AccessChange]>([
  [
    "Became a restricted admin.",
    { change: "added", oldLevel: null, newLevel: "restricted", isFounder: false },
  ],
  [
    "Became a super admin and the founder.",
    { change: "added", oldLevel: null, newLevel: "super", isFounder: true },
  ],
  [
    "Is no longer a super admin.",
    { change: "removed", oldLevel: "super", newLevel: null, isFounder: false },
  ],
  [
    "Their approved authenticator was changed.",
    { change: "authenticator_changed", oldLevel: "super", newLevel: "super", isFounder: true },
  ],
  [
    "Changed from restricted admin to super admin.",
    { change: "changed", oldLevel: "restricted", newLevel: "super", isFounder: false },
  ],
  [
    "Changed from restricted admin to super admin and became the founder.",
    { change: "changed", oldLevel: "restricted", newLevel: "super", isFounder: true },
  ],
  [
    "Became the founder.",
    { change: "changed", oldLevel: "super", newLevel: "super", isFounder: true },
  ],
  [
    "Is no longer the founder.",
    { change: "changed", oldLevel: "super", newLevel: "super", isFounder: false },
  ],
])("says %s", (text, change) => {
  expect(describeAccessChange(change)).toBe(text);
});
