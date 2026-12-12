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

function expectProhibition(source: string, amount: string) {
  for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en.toLowerCase()).toContain("do not mix");
    expect(en).toContain("do not take " + amount + " once daily");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามรับประทาน");
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
}

it("keeps both prohibitions across an internal preparation recurrence", () => {
  expectProhibition("Do not mix 1 sachet twice daily in water or take 1 tablet daily", "1 tablet");
  expectProhibition("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด วันละครั้ง", "1 tablet");
});

it("retains the matching explicit route inside the prohibited recipient", () => {
  expectProhibition("Do not mix 1 sachet twice daily in water or take 5 mL orally daily", "5 mL");
  expectProhibition("Do not mix 1 sachet twice daily in 30 mL water or take 5 mL orally once daily", "5 mL");
});

it("retains both independently timed choices without automatically scheduling the tablet", () => {
  for (const source of [
    "Mix 1 sachet twice daily in water or take 1 tablet daily",
    "ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด วันละครั้ง",
    "Mix 1 sachet in water twice daily or take 1 tablet daily"
  ]) for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain("in water twice daily or Take 1 tablet orally once daily");
    expect(th).toContain("ในน้ำวันละ 2 ครั้ง");
    expect(th).toContain("1 เม็ด วันละครั้ง");
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => nextDueDoses(input, week)).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("preserves an affirmative independently timed dose following a separate prohibition", () => {
  for (const input of views(parseSig("Do not mix 1 sachet twice daily in water and take 1 tablet daily"))) {
    expect(labels(input)[0]).toContain("Do not mix 1 sachet twice daily in water. Take 1 tablet orally once daily.");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
    expect(nextDueDoses(input, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});

it("does not borrow a preparation cadence when the administration time is omitted", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in water or take 1 tablet"))) {
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the signed preparation and the untimed second prohibition without adding a daily dose", () => {
  for (const input of views(parseSig("Do not mix 1 sachet twice daily in water or take 1 tablet"))) {
    expect(labels(input)[0]).toContain("Do not mix 1 sachet twice daily in water; do not take 1 tablet.");
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
});
