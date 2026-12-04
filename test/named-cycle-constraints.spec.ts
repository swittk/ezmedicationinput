import { describe, expect, it } from "vitest";
import { combineMultilingualDosages, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src";
import { getCycleDayConstraint } from "../src/fhir";

const cycleConcept = { system: "https://www.nlm.nih.gov/mesh", code: "D008597" };
const fresh = <T>(wire: T): T => JSON.parse(JSON.stringify(wire));
const normalized = (wire: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(wire, "long", { locale, realizationMode: "normalized" });

describe("named-cycle treatment constraints", () => {
  it.each([
    "Take 2 tablets orally three times daily. Do not take for more than 5 days per menstrual cycle.",
    "Take 2 tablets orally three times daily for no more than 5 days per menstrual cycle.",
    "รับประทาน 2 เม็ด วันละ 3 ครั้ง หลังอาหาร ไม่เกิน 5 วันต่อรอบเดือน."
  ])("preserves the treatment-day maximum and the independent cadence: %s", source => {
    const parsed = parseSig(source);
    const schedule = parsed.meta.canonical.clauses[0].schedule;
    const expected = { days: [], cycleConcept, maxTreatmentDays: 5 };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 2, unit: "tab" });
    expect(schedule).toMatchObject({ frequency: 3, cycleDayConstraint: expected });
    expect(schedule?.duration).toBeUndefined();
    expect(schedule?.calendarEvents).toBeUndefined();
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step[0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en").match(/For no more than 5 days per menstrual cycle/g)).toHaveLength(1);
      expect(normalized(wire, "th").match(/ใช้ไม่เกิน 5 วันต่อรอบเดือน/g)).toHaveLength(1);
      expect(() => nextDueDoses(wire, {
        orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toThrow(/cycle/i);
    }
  });

  it.each([
    ["Take 1 tablet daily on days 16 to 25 of the menstrual cycle.", 16, 25],
    ["กินวันละ 1 เม็ด วันที่ 2 ถึงวันที่ 6 ของรอบเดือน", 2, 6]
  ] as const)("retains the named ordinal range: %s", (source, first, last) => {
    const parsed = parseSig(source);
    const expected = { days: Array.from({ length: last - first + 1 }, (_, i) => first + i), cycleConcept };
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, cycleDayConstraint: expected });
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step[0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en")).toContain(`On days ${first}-${last} of the menstrual cycle`);
      expect(normalized(wire, "th")).toContain(`วันที่ ${first}-${last} ของรอบเดือน`);
    }
  });

  it("composes a selected start ordinal and a separate cap with the authored course duration", () => {
    const parsed = parseSig("Take 1 tablet daily starting on day 2 of the menstrual cycle for 5 days. Do not take for more than 5 days per menstrual cycle.");
    const expected = { days: [], startDay: 2, maxTreatmentDays: 5, cycleConcept };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule)
      .toMatchObject({ frequency: 1, duration: 5, durationUnit: "d", cycleDayConstraint: expected });
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step[0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en")).toContain("Starting on day 2 of the menstrual cycle");
      expect(normalized(wire, "en")).toContain("For no more than 5 days per menstrual cycle");
      expect(normalized(wire, "th")).toContain("เริ่มวันที่ 2 ของรอบเดือน");
    }
  });

  it("agrees across languages on the typed cap and reports a different maximum", () => {
    const english = parseSig("Take 2 tablets orally three times daily for no more than 5 days per menstrual cycle.");
    const thai = (maximum: number) => parseSig(`รับประทาน 2 เม็ด วันละ 3 ครั้ง ไม่เกิน ${maximum} วันต่อรอบเดือน.`);
    const result = combineMultilingualDosages({ en: fresh(english.fhir), th: fresh(thai(5).fhirNext) });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(JSON.stringify(result.conflicts));
    for (const dosage of [result.fhir[0], result.fhirNext.step[0].component[0]]) {
      expect(getCycleDayConstraint(dosage)).toMatchObject({ cycleConcept, maxTreatmentDays: 5 });
    }
    expect(combineMultilingualDosages({ en: fresh(english.fhir), th: fresh(thai(6).fhirNext) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].cycleDays",
        primary: { maxTreatmentDays: 5 }, other: { maxTreatmentDays: 6 } }]
    });
  });
});
