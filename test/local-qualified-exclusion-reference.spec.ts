import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "2027-01-04T00:00:00Z";
const q = { orderedAt: first, timeZone: "UTC", limit: 3, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
it.each([
  "the morning dose if dizzy for 7 days",
  "the 19:30 dose if dizzy for 7 days"
])("retains original qualified exclusion text without an invented schedule: %s", qualifier => {
  const source = "Take 1 tablet at 07:30 and 19:30 for 7 days, then take 2 tablets at the same times except " +
    qualifier + ", then take 3 tablets at the same times";
  const p = parseSig(source);
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const course = importCanonicalCourse(dosage), rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["07:30:00", "19:30:00"]);
    expect(rows.slice(1).map(row => row.schedule?.recurrence?.clocks)).toEqual([undefined, undefined]);
    expect(formatSig(dosage, "long", {locale: "en", realizationMode: "normalized"}).toLowerCase())
      .toContain("except " + qualifier);
    const options = {...q, from: "2027-01-11T00:00:00Z"};
    for (const decision of [true, false]) {
      expect(nextDueDosesDetailed(dosage, {...options, evaluateCondition: () => decision})).toEqual([]);
      expect(() => calculateTotalUnits({...options, dosage, evaluateCondition: () => decision}))
        .toThrowError(expect.objectContaining({code: "timing-required"}));
    }
  }
});
