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

describe("compact registered clock suffixes", () => {
  it.each([
    "รับประทาน 1 เม็ด เวลา 20นาฬิกาถึง22นาฬิกา",
    "รับประทาน 1 เม็ด เวลา ๒๐นาฬิกาถึง๒๒นาฬิกา",
    "รับประทาน 1 เม็ด เวลา 20นาฬิกา-22นาฬิกา"
  ])("keeps one whole interval in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clockWindow)
        .toEqual({ start: "20:00:00", end: "22:00:00", endInclusive: true });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it.each([
    "ห้ามรับประทาน 1 เม็ด เวลา ๒๐นาฬิกาถึง๒๒นาฬิกา",
    "ห้ามรับประทาน 1 เม็ด เวลา 20นาฬิกาถึง22นาฬิกา"
  ])("retains the complete negative Time in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time)?.text)
        .toBe(source.slice(source.indexOf("เวลา")));
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });

  it("keeps the second amount between two independently timed administrations", () => {
    for (const order of orders("รับประทาน 1 เม็ด เวลา 20นาฬิกาถึง2เม็ด เวลา 22นาฬิกา")) {
      expect(nextDueDosesDetailed(order, query).map(row =>
        [row.time.slice(11, 16), row.administration.amounts?.[0].quantity?.value]))
        .toEqual([["20:00", 1], ["22:00", 2]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });
});
