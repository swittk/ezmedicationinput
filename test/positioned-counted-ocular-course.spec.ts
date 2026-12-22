import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const opening = "Instill 1 drop in right eye at 08:00 and 20:00 ";
const counted = opening + "for 4 doses within 7 days";
const capped = opening + "for 7 days, maximum 1 dose per day";
const start = "2026-12-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 20, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function views(text: string) {
  const p = parseSig(text);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(raw => JSON.parse(JSON.stringify(raw)));
}

describe("scoped counts at a measured site and its cited clocks", () => {
  it.each([[counted, 4], [capped, 7]] as const)("keeps the initial measured supply: %s", (text, quantity) => {
    for (const dosage of views(text)) {
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: quantity, unit: "drop" });
      expect(nextDueDoses(dosage, query)).toHaveLength(quantity);
    }
  });
  it("follows the selected site, fraction and reversed clock order", () => {
    const text = counted.replace("1 drop", "0.5 drop").replace("right eye", "left eye").replace("08:00 and 20:00", "20:00 and 08:00");
    for (const dosage of views(text)) {
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
      expect(nextDueDoses(dosage, query)).toHaveLength(4);
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].target?.coding?.[0].code).toBe("1290031003");
    }
  });
  it("restricts the selected eye, not the other eye or the later phase", () => {
    const text = capped + ", then 2 drops in right eye daily at 09:00; 3 drops in left eye daily at 10:00; skip the right-eye evening dose on Fridays";
    for (const dosage of views(text)) {
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(28);
      expect(nextDueDoses(dosage, { ...query, from: "2026-12-11T00:00:00Z", limit: 2 }))
        .toEqual(["2026-12-11T09:00:00+00:00", "2026-12-11T10:00:00+00:00"]);
    }
  });
  it("preserves a genuine following independently measured medicine", () => {
    for (const dosage of views(counted + ", then take 2 capsules at 19:00 for 2 days")) {
      expect(nextDueDoses(dosage, query)).toHaveLength(6);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });
  // Whether a conditional opening is represented in full or kept for
  // review, clipping its clinical governor cannot create mandatory drops.
  it.each(["If dizzy, ", "Unless dizzy, ", "You may "])("does not strip the governor %s", prefix => {
    for (const dosage of views(prefix + counted.toLowerCase())) {
      const plan = importCanonicalCourse(dosage);
      for (const stage of plan.stages) for (const a of stage.administrations) {
        if (a.amounts?.length) expect(a.asNeeded || a.predicate).toBeTruthy();
      }
    }
  });
  it("does not authorize only half of two separately authored counted programs", () => {
    const phase = counted + ", then 2 drops in left eye at 09:00 for 2 days";
    for (const dosage of views(phase + ". " + phase)) {
      const q = importCanonicalCourse(dosage).stages;
      if (q.some(s => s.administrations.some(a => a.amounts?.length))) {
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(16);
        expect(nextDueDoses(dosage, query)).toHaveLength(12);
      }
    }
  });
});
