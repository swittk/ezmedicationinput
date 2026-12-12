import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

describe("Thai numeral field boundaries", () => {
  it.each([
    "๘:๓๐:๑๒๓ นาฬิกา",
    "๘:๓๐:๑๒๓นาฬิกา",
    "๘:๓๐:123น.",
    "๘.๓๐:๑๒๓ นาฬิกา",
    "๘:๓๐:๑๒:๐๐:๐๐",
    "๘:๓๐๐:๑๕"
  ])("keeps one tablet and no executable time for %s", tail => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา " + tail)) {
      const course = importCanonicalCourse(order);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("keeps fractional seconds and the scheduled tablet separate", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๕.๒๕๖ นาฬิกา")) {
      const member = importCanonicalCourse(order).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:30:15.256"]);
      expect(nextDueDoses(order, query)).toEqual([
        "2027-01-04T08:30:15.256+00:00", "2027-01-05T08:30:15.256+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  });

  it("preserves a dotted clock with a valid seconds field", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘.๓๐:๑๕ นาฬิกา")) {
      const member = importCanonicalCourse(order).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:30:15"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  });

  it("keeps an explicit decimal tablet amount before malformed time", () => {
    for (const order of orders("รับประทาน ๐.๕ เม็ด เวลา ๘:๓๐:๑๒๓")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });
});
