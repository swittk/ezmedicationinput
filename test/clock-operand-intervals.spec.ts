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

describe("clock operands and governed intervals", () => {
  it.each([
    ["รับประทาน 1 เม็ด เวลา 08:00/20นาฬิกา", ["08:00:00", "20:00:00"]],
    ["รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา", ["20:00:00"]],
    ["รับประทาน 1 เม็ด เวลา 08:00/๒๐นาฬิกา", ["08:00:00", "20:00:00"]]
  ] as const)("keeps complete Thai clock operands in %s", (source, clocks) => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 2 * clocks.length, unit: "tab" });
      expect(nextDueDoses(order, query).map(time => time.slice(11, 19))).toEqual(
        clocks.length === 1 ? [clocks[0], clocks[0]] : clocks);
    }
  });

  it.each([
    ["Take 1 tablet at 8 pm to 10 pm", "22:00:00"],
    ["Take 1 tablet at 8 pm to 2 am", "02:00:00"],
    ["รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง ๒๒นาฬิกา", "22:00:00"]
  ] as const)("requires an independent cadence inside %s", (source, end) => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(members[0].schedule?.recurrence?.clockWindow).toEqual({ start: "20:00:00", end, endInclusive: true });
      expect(nextDueDoses(order, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    "Take 1 tablet at 8 pm to 2 tablets at 10 pm",
    "Take 1 tablet at 8 pm, 2 at 10 pm",
    "รับประทาน 1 เม็ด เวลา 20:00 ถึง 2 เม็ด เวลา 22:00",
    "รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง 2 เม็ด เวลา ๒๒นาฬิกา",
    "รับประทาน 1 เม็ด เวลา 20:00 ถึง รับประทาน 2 เม็ด เวลา 22:00",
    "รับประทาน 1 เม็ด เวลา 20 นาฬิกา ถึง 2 เม็ด เวลา 22 นาฬิกา",
    "รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง รับประทาน 2 เม็ด เวลา ๒๒นาฬิกา"
  ])("keeps the separate right Amount and its own Clock in %s", source => {
    for (const order of orders(source)) {
      const due = nextDueDosesDetailed(order, query);
      expect(due.map(row => [row.time.slice(11, 16), row.administration.amounts?.[0].quantity?.value]))
        .toEqual([["20:00", 1], ["22:00", 2]]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });

  it.each([
    ["Do not take 1 tablet at 8 pm to 2 am", 1, "at 8 pm to 2 am"],
    ["ห้ามรับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง ๒๒นาฬิกา", 1, "เวลา ๒๐นาฬิกา ถึง ๒๒นาฬิกา"],
    ["Do not crush or take 1 tablet at 8 pm to 10 pm", 2, "at 8 pm to 10 pm"]
  ] as const)("keeps the entire window on the prohibition in %s", (source, count, qualifier) => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      expect(members[0].schedule?.recurrence?.clockWindow).toBeUndefined();
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(count);
      expect(actions[count - 1].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      for (const action of actions) {
        expect(action.polarity).toBe(AdvicePolarity.Negate);
        const times = action.args.filter(a => a.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(times[0].text).toBe(qualifier);
      }
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });
});
