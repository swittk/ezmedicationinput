import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("PR #16 0.3.2 clock-qualified meal choice", () => {
  it("keeps clock-qualified generic meal choice at frequency 1", () => {
    const choice = parseSig("Take 1 tablet daily at 08:00 with or after meals");
    expect(choice.items.map(item => item.fhir.timing?.repeat)).toEqual([
      { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] },
      { frequency: 1, period: 1, periodUnit: "d", when: ["C"] },
      { frequency: 1, period: 1, periodUnit: "d", when: ["PC"] }
    ]);

    const breakfast = parseSig("Take 1 tablet daily at 08:00 with or after breakfast");
    expect(breakfast.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([1, 1, 1]);

    const control = parseSig("Take 1 tablet daily at 08:00 with meals");
    expect(control.items.map(item => item.fhir.timing?.repeat)).toEqual([
      { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] }
    ]);
  });
});
