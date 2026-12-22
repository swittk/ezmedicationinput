import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 30, durationValue: 15, durationUnit: FhirPeriodUnit.Day };
const eye = "หยอดตาซ้าย 2 หยด เวลา 07:20 และ 19:40";
const left = "1290031003";
it.each([
  [eye + " 6 วัน", ["07:20", "19:40"]],
  ["หยอดตาซ้าย 2 หยด เวลา 07:20 6 วัน", ["07:20"]],
  [eye + " นาน 6 วัน", ["07:20", "19:40"]],
  ["Instill 2 drops into the left eye at 07:20 and 19:40 for 6 days", ["07:20", "19:40"]]
] as const)("keeps each civil point and the independently authored stop date: %s", (text, clocks) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.coding?.[0]?.code).toBe(left);
    expect(rows[0].amounts?.[0]?.quantity.value).toBe(2);
    const r = rows[0].schedule?.recurrence;
    expect(r?.clocks).toEqual(clocks.map(c => c + ":00"));
    expect(r?.courseLength?.value).toBe(6);
    const due = nextDueDosesDetailed(input, query);
    const slots: string[] = [];
    for (let day = 1; day <= 6; day++)
      for (const t of clocks) slots.push("2027-01-0" + day + "T" + t + ":00+00:00");
    expect(due.map(o => o.time)).toEqual(slots);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(2 * slots.length);
  }
});

it("keeps separate bounded doses on their respective eyes", () => {
  const p = parseSig(eye + " 6 วัน; หยอดตาขวา 1 หยด เวลา 09:10 3 วัน");
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const due = nextDueDosesDetailed(input, query);
    expect(due.filter(o => o.administration.target?.coding?.[0]?.code === left)
      .map(o => o.administration.amounts?.[0]?.quantity.value)).toEqual(Array(12).fill(2));
    const right = due.filter(o => o.administration.target?.coding?.[0]?.code !== left);
    expect(right).toHaveLength(3);
    expect(right.every(o => o.administration.target?.text === "right eye" && o.administration.amounts?.[0]?.quantity.value === 1)).toBe(true);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(27);
  }
});
