import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const day = { from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: "d" } as const;

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)];
}

it.each([
  ["Take 1 tablet at 07:00 half a tablet at 11:00 and 2 tablets at 15:00 daily", [1, 0.5, 2], 3.5],
  ["กินยา 1 เม็ด เวลา 07:00 ครึ่งเม็ด เวลา 11:00 และ 1 เม็ด เวลา 15:00 ทุกวัน", [1, 0.5, 1], 2.5],
  ["Take 1 tablet at 07:00 0.5 tablet at 11:00 and 2 tablets at 15:00.", [1, 0.5, 2], 3.5],
  ["กินยา 1 เม็ด เวลา 07:00 0.5 เม็ด เวลา 11:00 และ 1 เม็ด เวลา 15:00", [1, 0.5, 1], 2.5],
  ["Take 1 tablet at 07:00 0.5 tablet at 11:00 2 tablets at 15:00 daily.", [1, 0.5, 2], 3.5],
  ["กินยา 1 เม็ด เวลา 07:00 ครึ่งเม็ด เวลา 11:00 1 เม็ด เวลา 15:00 ทุกวัน", [1, 0.5, 1], 2.5],
  ["Take 1 tablet at 07:00 half a tablet at 11:00 daily", [1, 0.5], 1.5],
  ["กินยา 1 เม็ด เวลา 07:00 ครึ่งเม็ด เวลา 11:00 ทุกวัน", [1, 0.5], 1.5],
  ["Take 1 tablet at 07:00, half a tablet at 11:00 and 2 tablets at 15:00 daily", [1, 0.5, 2], 3.5],
  ["กินยา 1 เม็ด เวลา 07:00 และครึ่งเม็ด เวลา 11:00 และ 1 เม็ด เวลา 15:00 ทุกวัน", [1, 0.5, 1], 2.5]
] as const)("keeps separately measured amounts on their own clocks in %s", (source, amounts, total) => {
  const clocks = ["07:00:00", "11:00:00", "15:00:00"];
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts[0].quantity?.value, r.schedule?.recurrence?.clocks]))
      .toEqual(amounts.map((amount, i) => [amount, [clocks[i]]]));
    const due = nextDueDosesDetailed(dosage, { ...day, limit: amounts.length * 2 });
    expect(due.map(d => [d.time, d.administration.amounts[0].quantity?.value])).toEqual(
      ["04", "05"].flatMap(date => amounts.map((v, i) => [`2027-01-${date}T${clocks[i]}+00:00`, v])));
    expect(calculateTotalUnits({ ...day, dosage })).toMatchObject({ totalUnits: total, unit: "tab" });
  }
});

it.each([
  "Take 1 tablet at 07:00 or half a tablet at 11:00 daily",
  "กินยา 1 เม็ด เวลา 07:00 หรือ ครึ่งเม็ด เวลา 11:00 ทุกวัน"
])("does not sum alternative measured positions in %s", source => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts[0].quantity?.value, r.schedule?.recurrence?.clocks]))
      .toEqual([[1, ["07:00:00"]], [0.5, ["11:00:00"]]]);
    expect(() => calculateTotalUnits({ ...day, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
