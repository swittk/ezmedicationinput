import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const first = "Take 1 tablet now, take 2 tablets at 08:00 on 31 and 3 February 2027";
const other = "take 3 tablets at 12:00";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  limit: 3, durationValue: 3, durationUnit: FhirPeriodUnit.Day };
it.each([
  [first + " if vomiting", [false, true], ["01T00:00"]],
  [first + " if vomiting. " + other, [false, true, false], ["01T00:00", "01T12:00", "02T12:00"]],
  [first + ". If vomiting, " + other, [false, false, true], ["01T00:00", "01T12:00", "02T12:00"]],
] as const)("does not turn a provisional clock into a dose or give its neighbor the symptom: %s", (s, guards, due) => {
  const parsed = parseSig(s, { datePolicy: { referenceDate: "2027-01-01" } });
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = structuredClone(value);
    const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual(guards.length === 2 ? [1, 2] : [1, 2, 3]);
    expect(rows.map(r => !!r.asNeeded)).toEqual(guards);
    expect(rows[1].schedule).toBeUndefined();
    expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" })).toContain("vomiting");
    expect(nextDueDoses(fresh, query).map(t => t.slice(8, 16))).toEqual(due);
    expect(() => calculateTotalUnits({ ...query, dosage: fresh })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
