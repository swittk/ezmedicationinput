import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

// A drink or vehicle after a measured Amount and its cadence is advice on that
// administration; it must not displace the dose, the cadence or the timing.
describe("companion advice after a cadence or time", () => {
  it.each([
    ["Take 1 tablet twice daily with a full glass of water", "Take with a full glass of water"],
    ["Take 1 tablet daily with water", "Take with water"],
    ["Take 1 tablet every 12 hours with a full glass of water", "Take with a full glass of water"],
    ["Take 2 tablets every 6 hours with milk", "Take with milk"],
    ["Take 1 tablet once weekly with water", "Take with water"],
    ["Take 1 tablet every 8 hours for 7 days with water", "Take with water"],
    ["Take 1 tablet twice daily for 5 days with a full glass of water", "Take with a full glass of water"]
  ])("keeps the dose and cadence of '%s'", (source, advice) => {
    const result = parseSig(source);
    const repeat = result.fhir[0].timing?.repeat;
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(source.includes("2 tablets") ? 2 : 1);
    expect(repeat?.frequency !== undefined || repeat?.period !== undefined || repeat?.duration !== undefined).toBe(true);
    expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toContain(advice);
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["Take 1 tablet at bedtime with a full glass of water", ["HS"]],
    ["Take 1 tablet in the morning with water", ["MORN"]],
    ["Take 1 tablet for 7 days with water", undefined]
  ])("keeps the timing of '%s'", (source, when) => {
    const result = parseSig(source);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
    expect(result.meta.leftoverText).toBeUndefined();
  });
});
