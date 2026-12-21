import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string, options?: Parameters<typeof parseSig>[1]) {
  const p = options ? parseSig(source, options) : parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day };


describe("Local clocks on measured administrations", () => {
  it.each([
    "รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒๓ นาฬิกา และ 2 เม็ด เวลา 21:00",
    "รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒๓นาฬิกา และ 2 เม็ด เวลา 21:00",
    "รับประทาน 1 เม็ด เวลา 08:30:123 นาฬิกา และ 2 เม็ด เวลา 21:00",
    "Take 1 tablet at 08:30:123 and 2 tablets at 21:00",
    "Take 1 tablet at 08:30:60 and 2 tablets at 21:00",
    "Take 1 tablet at 08:88 and 2 tablets at 21:00"
  ])("keeps the second clock local in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([undefined, ["21:00:00"]]);
      expect(members.map(m => m.syntax?.site)).toEqual([undefined, undefined]);
      expect(nextDueDosesDetailed(order, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-04T21:00:00+00:00", 2], ["2027-01-05T21:00:00+00:00", 2]]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    ["Take 1 tablet at 08:30:60 and 2 tablets at 21:00", "at 08:30:60"],
    ["รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒๓ นาฬิกา และ 2 เม็ด เวลา 21:00", "เวลา ๘:๓๐:๑๒๓ นาฬิกา"]
  ])("keeps the complete unknown clock text only on its original dose: %s", (source, unresolved) => {
    for (const order of orders(source)) {
      const course = importCanonicalCourse(order), [first, second] = course.stages[0].administrations;
      expect(course.instruction).toBe(source);
      expect(first.syntax?.additionalInstructions?.map(note => note.text)).toEqual([unresolved]);
      expect(second.syntax?.additionalInstructions?.map(note => note.text) ?? []).not.toContain(unresolved);
    }
  });

  it("keeps a valid earlier clock with the first tablet", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา 08:00 และ 2 เม็ด เวลา ๘:๓๐:๑๒๓ นาฬิกา")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], undefined]);
      expect(nextDueDosesDetailed(order, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-04T08:00:00+00:00", 1], ["2027-01-05T08:00:00+00:00", 1]]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps both alternatives and their own clock evidence", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒๓ นาฬิกา หรือ 1 เม็ด เวลา 20:00")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([undefined, ["20:00:00"]]);
      expect(() => nextDueDoses(order, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });

  it("executes both actual clocks including fractional seconds", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒.๑ นาฬิกา และ 2 เม็ด เวลา 21:00")) {
      expect(nextDueDosesDetailed(order, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-04T08:30:12.100+00:00", 1], ["2027-01-04T21:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });

  it("keeps an explicitly registered site covering the full nominal", () => {
    const coding = { system: "urn:example:site", code: "Room", display: "room" };
    const siteCodeMap = { "๘:๓๐:๑๒๓ นาฬิกา": { coding } };
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๒๓ นาฬิกา และ 2 เม็ด เวลา 21:00", { siteCodeMap })) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members[0].syntax?.site?.coding).toMatchObject(coding);
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    }
  });
});
