import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("an Action naming the medication keeps its cadence", () => {
  it.each([
    ["Take the medication daily", 1],
    ["Take the medication twice daily", 2],
    ["Take medication twice daily", 2],
    ["Use the medication twice daily", 2],
    ["Take the medication by mouth twice daily", 2]
  ])("keeps the verb and schedule: %s", (source, frequency) => {
    const result = parseSig(source);
    expect(result.items.map(item => item.meta.leftoverText).filter(Boolean)).toEqual([]);
    expect(result.fhir[0].timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(result.fhir[0].doseAndRate).toBeUndefined();
  });
});
