import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
const q = { timeZone: "UTC", orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  durationValue: 7, durationUnit: "d" as const, limit: 4 };
function views(s: string) {
  const p = parseSig(s);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
describe("Manner on an independently measured locative Action", () => {
  it.each([
    ["Spray 1 spray into both nostrils gently daily", "spray", "both nostrils", 14],
    ["Spray 1 mL into both nostrils gently daily", "mL", "both nostrils", 7],
    ["Spray 1 mL into each nostril gently daily", "mL", "both nostrils", 14],
    ["พ่น 1 พ่น เข้ารูจมูกทั้งสองข้าง เบาๆ วันละครั้ง", "spray", "both nostrils", 14]
  ] as const)("respects the authored Site/Amount distribution and cadence: %s", (s, unit, site, total) => {
    for (const w of views(s)) {
      const c = importCanonicalCourse(w), targets = c.stages.flatMap(stage => stage.administrations);
      expect(targets.map(a => [a.target?.text, a.amounts?.[0]?.quantity?.value, a.amounts?.[0]?.quantity?.unit]))
        .toEqual([[site, 1, unit]]);
      expect(formatSig(w, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/gently/i);
      expect(calculateTotalUnits({ ...q, dosage: w }).totalUnits).toBe(total);
    }
  });
  it("keeps the local 08:00 clock when the entire measured instruction closes", () => {
    for (const w of views("Spray 1 spray into both nostrils gently daily at 08:00.")) {
      const visits = nextDueDosesDetailed(w, q);
      expect(visits.map(x => x.time.slice(11,16))).toEqual(["08:00","08:00","08:00","08:00"]);
      expect(calculateTotalUnits({...q, dosage:w}).totalUnits).toBe(14);
    }
  });
  it("does not issue the 08:00 dose in place of its explicit withholding directive", () => {
    const p = parseSig("Spray 1 spray into both nostrils gently daily at 08:00, then withhold the 08:00 dose");
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const wire = JSON.parse(JSON.stringify(input)) as typeof input;
      expect(importCanonicalCourse(wire).stages.some(stage => stage.administrations.some(a =>
        a.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "withhold-administration")))).toBe(true);
      expect(nextDueDosesDetailed(wire,q)).toHaveLength(0);
    }
  });
});
