import { describe, expect, it } from "vitest";

import { parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits, toFhirR5Dosages, FhirPeriodUnit } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
};

function q622901Views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}

describe("FULL6288888445 restricted event and advice ownership", () => {
  it("I10 preserves one breakfast choice per day through the bedtime-only dose increase", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at bedtime for 7 days, " +
      "then increase only the bedtime dose to 2 tablets for 7 days";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const choices = course.stages.map(stage => stage.administrations.filter(member => member.choice));
      expect(choices[1].map(m => m.choice)).toEqual(choices[0].map(m => m.choice));
      for (const [index, stage] of course.stages.entries()) {
        expect(stage.administrations).toHaveLength(3);
        expect(choices[index].map(m => m.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
        expect(choices[index].map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
        expect(new Set(choices[index].map(m => m.choice!.groupId)).size).toBe(1);
        expect(new Set(choices[index].map(m => m.choice!.branchId)).size).toBe(2);
        const bedtime = stage.administrations.find(m => !m.choice)!;
        expect(bedtime.schedule?.recurrence?.anchors).toEqual(["HS"]);
        for (const member of stage.administrations) {
          expect(member.amounts[0].quantity).toMatchObject({
            value: member === bedtime && index === 1 ? 2 : 1, unit: "tab"
          });
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
        }
      }
      for (const [index, member] of choices[0].entries()) {
        const choice = member.choice!, options = { ...query, limit: 30, eventClock: { CM: "08:00", HS: "22:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(item => [item.time, item.administration.amounts[0].quantity?.value]))
          .toEqual(Array.from({ length: 14 }, (_, i) => {
            const day = "2027-01-" + String(i + 1).padStart(2, "0") + "T";
            return [[day + (index ? "09:00" : "07:30") + ":00+00:00", 1], [day + "22:00:00+00:00", i < 7 ? 1 : 2]];
          }).flat());
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 35, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});
