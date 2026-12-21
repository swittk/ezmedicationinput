import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const options = { locale: "en-GB", datePolicy: { referenceDate: "2026-09-27" } };
const dates = ["2026-09-27T09:30:00+00:00", "2026-09-28T08:00:00+00:00", "2026-10-04T09:30:00+00:00"];
const end = ["2026-11-29T09:30:00+00:00", "2026-12-01T08:00:00+00:00"];

describe("independent calendar occurrence and weekday clock domains", () => {
  it.each([
    ["Take 1 tablet on 28/9 at 08:00 and every Sunday at 09:30 until 30/11", dates],
    ["Take 1 tablet every Sunday at 09:30 until 30/11 and on 28/9 at 08:00", dates],
    ["รับประทาน 1 เม็ด วันที่ 28/9 เวลา 08:00 และวันอาทิตย์ เวลา 09:30 จนถึงวันที่ 30/11", dates],
    ["รับประทาน 1 เม็ด วันอาทิตย์ เวลา 09:30 จนถึงวันที่ 30/11 และวันที่ 28/9 เวลา 08:00", dates],
    ["Take 1 tablet on 1/12 at 08:00 and every Sunday at 09:30 until 30/11", end],
    ["Take 1 tablet every Sunday at 09:30 until 30/11 and on 1/12 at 08:00", end]
  ] as const)("preserves both local positions in %s", (input, expected) => {
    const parsed = parseSig(input, options);
    const query = { from: expected === dates ? "2026-09-27T00:00:00Z" : "2026-11-28T00:00:00Z",
      orderedAt: "2026-09-27T00:00:00Z", timeZone: "UTC", limit: expected.length,
      durationValue: expected === dates ? 14 : 5, durationUnit: FhirPeriodUnit.Day };
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhir.find(row => row.timing?.event?.length)?.timing?.repeat?.boundsPeriod).toBeUndefined();
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      toFhirR5Dosages(structuredClone(parsed.fhir), parsed.course)]) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(expected.length);
    }
  });
  it.each([
    "รับประทาน 1 เม็ด ทุกวันอาทิตย์ เวลา 09:30 จนถึงวันที่ 30/11 และวันที่ 28/9 เวลา 08:00",
    "รับประทาน 1 เม็ด วันที่ 28/9 เวลา 08:00 และทุกวันอาทิตย์ เวลา 09:30 จนถึงวันที่ 30/11"
  ])("keeps the explicitly quantified weekly recurrence off the one-time dose: %s", input => {
    const parsed = parseSig(input, options), once = parsed.fhir.find(row => row.timing?.event?.length);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(once?.timing?.repeat).toEqual({ timeOfDay: ["08:00:00"] });
    const weekly = parsed.fhir.find(row => row.timing?.repeat?.dayOfWeek?.length);
    expect(weekly?.timing?.repeat).toMatchObject({ dayOfWeek: ["sun"], timeOfDay: ["09:30:00"], frequency: 1,
      period: 1, periodUnit: "wk", boundsPeriod: { end: "2026-11-30" } });
    const q = { from: "2026-09-27T00:00:00Z", orderedAt: "2026-09-27T00:00:00Z", timeZone: "UTC",
      limit: 3, durationValue: 14, durationUnit: FhirPeriodUnit.Day };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      toFhirR5Dosages(structuredClone(parsed.fhir), parsed.course)]) {
      expect(nextDueDoses(dosage, q)).toEqual(dates);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(3);
    }
  });
  it.each([
    "Take 1 tablet on 28/9 at 08:00 and every Sunday at 09:10 until 30/11. Take 2 tablets on 29/9 at 08:15 and every Monday at 09:20 until 30/11.",
    "รับประทาน 1 เม็ด ทุกวันอาทิตย์ เวลา 09:10 จนถึงวันที่ 30/11 และวันที่ 28/9 เวลา 08:00. รับประทาน 2 เม็ด ทุกวันจันทร์ เวลา 09:20 จนถึงวันที่ 30/11 และวันที่ 29/9 เวลา 08:15."
  ])("keeps each measured calendar program and its own separately written dose: %s", input => {
    const parsed = parseSig(input, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 1, 2, 2]);
    const q = { from: "2026-09-27T00:00:00Z", orderedAt: "2026-09-27T00:00:00Z", timeZone: "UTC",
      limit: 6, durationValue: 14, durationUnit: FhirPeriodUnit.Day };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      toFhirR5Dosages(structuredClone(parsed.fhir), parsed.course)]) {
      expect(nextDueDoses(dosage, q)).toEqual(["2026-09-27T09:10:00+00:00", "2026-09-28T08:00:00+00:00",
        "2026-09-28T09:20:00+00:00", "2026-09-29T08:15:00+00:00", "2026-10-04T09:10:00+00:00", "2026-10-05T09:20:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(9);
    }
  });
  it.each([
    "If dizzy, take 1 tab on 28/9 at 08:00 and every Sunday at 09:30 until 30/11",
    "Take 1 tab on 28/9 at 08:00 and every Sunday at 09:30 until 30/11 if dizzy",
    "Take 1 tab on 28/9 at 08:00 and every Sunday at 09:30 until 30/11 as needed"
  ])("does not discard an outer qualifier when admitting a calendar pair: %s", input => {
    const parsed = parseSig(input, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const q = { from: "2026-09-27T00:00:00Z", orderedAt: "2026-09-27T00:00:00Z", timeZone: "UTC",
      limit: 5, durationValue: 14, durationUnit: FhirPeriodUnit.Day };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      toFhirR5Dosages(structuredClone(parsed.fhir), parsed.course)]) {
      // No unconditional weekly occurrence follows from an unselected scope.
      expect(nextDueDoses(dosage, q)).not.toContain("2026-09-27T09:30:00+00:00");
    }
  });
  it("does not choose either independent clock on behalf of a true alternative", () => {
    const parsed = parseSig("Take 1 tablet on 28/9 at 08:00 or every Sunday at 09:30 until 30/11", options);
    const query = { from: "2026-09-27T00:00:00Z", orderedAt: "2026-09-27T00:00:00Z",
      timeZone: "UTC", limit: 3, durationValue: 14, durationUnit: FhirPeriodUnit.Day };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });
});
