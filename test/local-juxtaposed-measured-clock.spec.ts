import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2026-11-02T00:00:00+07:00";
const q = { orderedAt: from, from, timeZone: "Asia/Bangkok", durationValue: 28, durationUnit: FhirPeriodUnit.Day };
const doses = (source: string) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
};

it.each([
  ["หยอดตาขวา 1 หยดเวลา 08:00 12:00 20:00 เป็นเวลา 7 วัน", [1], [["08:00:00", "12:00:00", "20:00:00"]], 7, 21],
  ["หยอดตาซ้าย 2 หยดเวลา 07:00 13:00 19:00 และหยอดตาขวา 1 หยดเวลา 08:00 20:00 เป็นเวลา 4 วัน",
    [2, 1], [["07:00:00", "13:00:00", "19:00:00"], ["08:00:00", "20:00:00"]], 4, 32]
] as const)("keeps every juxtaposed authored Clock and original course in %s", (text, amounts, clocks, days, supply) => {
  for (const dosage of doses(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(clocks);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual(amounts.map(() => days));
    expect(calculateTotalUnits({...q, dosage}).totalUnits).toBe(supply);
    const after = days === 4 ? "2026-11-06T00:00:00+07:00" : "2026-11-09T00:00:00+07:00";
    expect(nextDueDosesDetailed(dosage, {...q, from: after, limit: 2})).toEqual([]);
  }
});

it("keeps explicit OR on separately measured juxtaposed authored Clock groups", () => {
  const text = "หยอดตาขวา 1 หยดเวลา 08:00 12:00 20:00 หรือตาซ้าย 1 หยดเวลา 08:00 20:00 เป็นเวลา 7 วัน";
  for (const dosage of doses(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.schedule?.recurrence?.clocks?.length)).toEqual([3, 2]);
    expect(() => nextDueDosesDetailed(dosage, {...q, limit: 2})).toThrowError(expect.objectContaining({code: "alternative-choice-required"}));
    expect(() => calculateTotalUnits({...q, dosage})).toThrowError(expect.objectContaining({code: "alternative-choice-required"}));
  }
});
