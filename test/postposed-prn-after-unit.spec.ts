import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  ["กิน 2 มล. เมื่อคลื่นไส้", "คลื่นไส้", 0],
  ["ห้ามตวง 5 มล. ด้วยกระบอกฉีดยา. กิน 2 มล. เมื่อคลื่นไส้", "คลื่นไส้", 0],
  ["Take 2 mL. when nauseated", "nauseated", 0],
  ["กิน 2 มล. เมื่อคลื่นไส้ ไม่เกิน 2 ครั้ง", "คลื่นไส้", 4],
  ["Take 2 mL. when nauseated up to 2 doses", "nauseated", 4],
  ["กิน 2 มล. เมื่อคลื่นไส้ ทุก 6 ชั่วโมง", "คลื่นไส้", 8],
  ["Take 2 mL. when nauseated every 6 hours", "nauseated", 8]
] as const)("keeps the measured dose, PRN and its bounds together in %s", (source, reason, total) => {
  for (const view of views(source)) {
    const { stages } = importCanonicalCourse(view);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(nextDueDoses(view, query)).toHaveLength(total === 8 ? 4 : 0);
    if (total) expect(calculateTotalUnits({ ...query, dosage: view }).totalUnits).toBe(total);
    else expect(() => calculateTotalUnits({ ...query, dosage: view })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Take 2 mL. If pain, take 1 tablet",
  "ห้ามตวง 5 มล. ด้วยกระบอกฉีดยา. กิน 2 มล. ถ้าปวด กิน 1 เม็ด"
])("keeps a fronted predicate on its own consequent in %s", source => {
  for (const view of views(source)) {
    const { stages } = importCanonicalCourse(view);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => [r.amounts?.[0].quantity?.value, !!r.asNeeded])).toEqual([[2, false], [1, true]]);
  }
});

it("leaves an explicit conditional repeat on its own side of a sentence boundary", () => {
  for (const view of views("Take 2 mL. If needed, repeat in 4 hours.")) {
    const { stages } = importCanonicalCourse(view);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("repeat");
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});
