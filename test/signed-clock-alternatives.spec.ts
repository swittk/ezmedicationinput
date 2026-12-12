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

function prohibition(source: string) {
  for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain("Do not mix 1 sachet");
    expect(en).toContain("twice daily");
    expect(en).toContain("do not take 1 tablet");

    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามรับประทาน 1 เม็ด");
    for (const label of [en, th]) {
      expect(label).toMatch(/8 am|0?8:00/i);
      expect(label).toMatch(/8 pm|20:00/i);
      expect(label).toMatch(/ or |หรือ/);
    }
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
}

it("keeps both clocks within the second prohibition after a measured preparation", () => {
  prohibition("Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm.");
});

it("keeps the Thai alternative clocks within the prohibited administration", () => {
  prohibition("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00");
});

it("retains executable alternatives outside a prohibition", () => {
  for (const source of [
    "Mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm.",
    "ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00"
  ]) for (const input of views(parseSig(source))) {
    const [en] = labels(input);
    expect(en).toMatch(/8:00 am|08:00/);
    expect(en).toMatch(/8:00 pm|20:00/);
    expect(en).not.toMatch(/do not take/i);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => nextDueDoses(input, week)).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
