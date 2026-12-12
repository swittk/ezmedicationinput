import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

describe("Thai numerals in clock fields", () => {
  it.each([
    "รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๕ นาฬิกา",
    "รับประทาน 1 เม็ด เวลา ๘:๓๐:๑๕นาฬิกา"
  ])("keeps all three fields out of the scheduled amount in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:30:15"]);
      expect(nextDueDoses(order, query).map(time => time.slice(11, 19))).toEqual(["08:30:15", "08:30:15"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it("preserves one interval across adjoining suffixes and connector", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐นาฬิกาถึง๑๐:๓๐นาฬิกา")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.clockWindow)
        .toEqual({ start: "08:30:00", end: "10:30:00", endInclusive: true });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it("preserves both actual amounts across two scripts", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐ นาฬิกา และ ๒ เม็ด เวลา ๒๐:๓๐ นาฬิกา")) {
      expect(nextDueDosesDetailed(order, query).map(row =>
        [row.time.slice(11, 16), row.administration.amounts?.[0].quantity?.value]))
        .toEqual([["08:30", 1], ["20:30", 2]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });

  it("rejects invalid seconds without creating another amount", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา ๘:๓๐:๖๐ นาฬิกา")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.map(amount => amount.quantity?.value)).toEqual([1]);
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it("preserves a genuine dotted liquid amount", () => {
    for (const order of orders("รับประทาน ๘.๓๐ มิลลิลิตร ทุก ๖ ชั่วโมง")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 8.3, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    }
  });

  it("keeps the prohibited interval on its own negative action", () => {
    for (const order of orders("ห้ามรับประทาน ๑ เม็ด เวลา ๘:๓๐นาฬิกาถึง๑๐:๓๐นาฬิกา")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time)?.text)
        .toBe("เวลา ๘:๓๐นาฬิกาถึง๑๐:๓๐นาฬิกา");
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });
});
