import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 20 };
describe("a bare elapsed measure and its local clock", () => {
  it.each(["half an hour", "a quarter of an hour", "one half hour", "30 minutes"])(
    "keeps %s at the second clock as unresolved source without licensing another tablet", duration => {
      const note = duration + " at 20:00";
      const source = "Take 1 tablet at 08:00 and " + note + " for 7 days then as needed.";
      const p = parseSig(source);
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
        const course = importCanonicalCourse(input);
        expect(course.instruction).toBe(source);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
        expect(members.map(member => !!member.asNeeded)).toEqual([false, true]);
        for (const locale of ["en", "th"])
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase().split(note))
            .toHaveLength(2);
        expect(nextDueDoses(input, query)).toEqual(Array.from({ length: 7 }, (_, i) =>
          "2026-12-0" + (i + 1) + "T08:00:00+00:00"));
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" }))
          .toThrow(/frequency|dosing time/i);
        expect(JSON.stringify(input)).toBe(saved);
      }
    });

  it("allows an actual registered unit to license the second amount", () => {
    const source = "Take 1 tablet at 08:00 and half an hour at 20:00 for 7 days then as needed.";
    const p = parseSig(source, { unitMap: { hour: "tab" } });
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 0.5]);
      expect(nextDueDoses(input, query)).toHaveLength(14);
    }
  });
});
