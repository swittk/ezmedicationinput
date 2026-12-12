import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(result.fhir, result.course))];
}

function labels(input: ReturnType<typeof views>[number]) {
  return (["en", "th"] as const).map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
}

function checkWarning(source: string, first: string, second: string) {
  for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain(first + "; do not take 1 tablet " + second);
    expect(en).not.toContain("Take with milk.");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามรับประทาน");
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
}

it("keeps the preparation cadence independent of the prohibited tablet clock", () => {
  checkWarning("Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am",
    "Do not mix 1 sachet twice daily in water", "at 08:00:00.");
});

it("retains the material inside the negative action in both languages", () => {
  checkWarning("Do not mix 1 sachet twice daily with milk or take 1 tablet daily",
    "Do not mix 1 sachet twice daily with milk", "once daily.");
  checkWarning("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง กับนม หรือ รับประทานยา 1 เม็ด วันละครั้ง",
    "with milk twice daily", "once daily.");
});

it("preserves a separate following warning without detaching the mixing medium", () => {
  checkWarning("Do not mix 1 sachet twice daily with milk or take 1 tablet daily. Do not crush the tablets.",
    "Do not mix 1 sachet twice daily with milk", "once daily. Do not crush the tablets.");
});

it("closes the second signed schedule before the full stop following its medium", () => {
  checkWarning("Do not mix 1 sachet twice daily in water or take 1 tablet daily with milk.",
    "Do not mix 1 sachet twice daily in water", "once daily with milk.");
});
