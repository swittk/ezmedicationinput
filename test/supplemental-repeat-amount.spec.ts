import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

it.each(["2 more tablets", "2 further tablets", "2 additional tablets", "2 extra tablets"])(
  "reads %s as one complete supplemental measure after Repeat", nominal => {
    for (const dosage of views(lead + "repeat " + nominal + " every 6 hours")) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
      expect(stages.map(s => s.administrations[0].amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(stages[1].administrations[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16))).toEqual([
        "01T00:00", "01T06:00", "01T12:00", "01T18:00", "02T00:00", "02T06:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(31);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("2 เม็ด");
    }
  });

it.each(["every 6 hours PRN", "every 6 hours if needed", "after 6 hours"])(
  "keeps the measured follow-up dependent with %s", tail => {
    for (const dosage of views(lead + "repeat 2 more tablets " + tail)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({
        role: "amount", text: "2 more tablets", quantity: { value: 2, unit: "tab" }
      });
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it("keeps an explicit non-dose provider procedural", () => {
  for (const dosage of views(lead + "retake 2 more tablets every 6 hours", { instructionActionMap: { retake } })) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not promote a test count or discard a leading comparator", () => {
  for (const dosage of views(lead + "repeat 2 more blood tests every 6 hours")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "2 more blood tests" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
  for (const dosage of views(lead + "repeat more than 2 tablets every 6 hours")) {
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "dose-amount-lower-bound" }));
  }
});
