import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "Take 1 tablet every Monday Wednesday and Friday 30 minutes before or 1 hour after breakfast for 2 weeks";
const changed = ", then increase only the after-breakfast dose to 2 tablets every Tuesday for 2 weeks";
const next = ", then take 3 tablets at the same times for 2 weeks.";
const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 60,
  durationValue: 42, durationUnit: FhirPeriodUnit.Day, eventClock: { [EventTiming.Breakfast]: "08:00" } };

it.each([
  [next, 30, 16, 18, 10], [", then take 3 tablets at 12:45 for 2 weeks.", 54, 52, 26, 22]
] as const)("keeps the changed weekday on its own breakfast branch: %s", (tail, beforeUnits, afterUnits, nBefore, nAfter) => {
  const p = parseSig(first + changed + tail), initial = p.meta.canonical.course!.stages[0];
  expect(p.meta.leftoverText).toBeUndefined();
  for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(v));
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow();
    for (const [anchor, total, count] of [
      [EventTiming["Before Breakfast"], beforeUnits, nBefore], [EventTiming["After Breakfast"], afterUnits, nAfter]
    ] as const) {
      const choice = initial.administrations.find(a => (a.schedule?.recurrence?.anchors?.indexOf(anchor) ?? -1) >= 0)!.choice!;
      const selection = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const entries = nextDueDosesDetailed(dosage, selection);
      expect(entries).toHaveLength(count);
      expect(calculateTotalUnits({ dosage, ...selection }).totalUnits).toBe(total);
      const changedPhase = entries.filter(v => v.time >= "2027-01-18" && v.time < "2027-02-01");
      expect(changedPhase.map(v => [v.time.slice(8,16), v.administration.amounts?.[0].quantity?.value])).toEqual(
        anchor === EventTiming["After Breakfast"] ? [["19T09:00",2],["26T09:00",2]] :
          ["18","20","22","25","27","29"].map(d => [d + "T07:30",1]));
    }
  }
});
