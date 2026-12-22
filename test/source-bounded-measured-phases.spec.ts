import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 30, durationValue: 15, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" } };
const first = "กิน 2 เม็ดเช้า 1 เม็ดเย็น 5 วัน";
it.each([
  [first, [2, 1], 5, 0, 0],
  [first + " จากนั้นกิน 1 เม็ดก่อนนอน 8 วัน", [2, 1], 5, 1, 8],
  [first + "; จากนั้น กิน 1 เม็ดก่อนนอน 8 วัน", [2, 1], 5, 1, 8],
  ["กิน 3 เม็ดเช้า 2 เม็ดเย็น 4 วัน แล้วกิน 2 เม็ดก่อนนอน 6 วัน", [3, 2], 4, 2, 6],
  ["Take 2 tablets in the morning and 1 tablet in the evening for 5 days; then take 1 tablet at bedtime for 8 days", [2, 1], 5, 1, 8],
] as const)("keeps each measured position and its finite phase: %s", (source, doses, days, next, laterDays) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const totals = (doses[0] + doses[1]) * days + next * laterDays;
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const { stages } = importCanonicalCourse(input);
    const rows = stages.map(s => s.administrations.map(a => [a.amounts?.[0]?.quantity.value,
      a.schedule?.recurrence?.anchors, a.schedule?.recurrence?.courseLength?.value]));
    const expected: (readonly [number, EventTiming[], number])[][] = [[[doses[0], [EventTiming.Morning], days], [doses[1], [EventTiming.Evening], days]]];
    if (next) expected.push([[next, [EventTiming["Before Sleep"]], laterDays]]);
    expect(rows).toEqual(expected);
    const due = nextDueDosesDetailed(input, query).map(o => [o.time, o.administration.amounts?.[0]?.quantity.value]);
    const slots: [string, number][] = [];
    for (let i = 1; i <= days + laterDays; i++) {
      const start = "2027-01-" + (i < 10 ? "0" : "") + i + "T";
      if (i <= days) slots.push([start + "08:00:00+00:00", doses[0]], [start + "20:00:00+00:00", doses[1]]);
      else slots.push([start + "22:00:00+00:00", next]);
    }
    expect(due).toEqual(slots);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(totals);
  }
});
