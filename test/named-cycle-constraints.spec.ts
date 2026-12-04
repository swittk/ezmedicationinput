import { describe, expect, it } from "vitest";
import { combineMultilingualDosages, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { getCycleDayConstraint } from "../src/fhir";

const cycleConcept = { system: "https://www.nlm.nih.gov/mesh", code: "D008597" };
const dayOneEvent = { system: "http://snomed.info/sct", code: "769564007" };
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

describe("authored named-cycle day-one definitions", () => {
  it.each([
    ["Take 1 tablet daily starting on day 2 of the menstrual cycle for 5 days.", "Count the first day of menstruation as day 1."],
    ["กินวันละ 1 เม็ด เริ่มวันที่ 2 ของรอบเดือน เป็นเวลา 5 วัน", "นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1"]
  ])("preserves the authored event and the independent course: %s", (dose, definition) => {
    const en = definition.startsWith("Count");
    const parsed = parseSig(en ? dose + " " + definition : dose + " (" + definition + ").");
    const expected = { days: [], cycleConcept, startDay: 2, dayOneEvent };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const native = parsed.meta.canonical.clauses[0];
    expect(native.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(native.schedule).toMatchObject({ frequency: 1, duration: 5, durationUnit: "d", cycleDayConstraint: expected });
    expect(native.schedule?.cycleDayConstraint?.anchor).toBeUndefined();
    expect(native.schedule?.calendarEvents).toBeUndefined();
    expect(native.schedule?.cycleDayConstraint?.dayOneSourceText).toBe(definition.replace(/\.$/u, ""));
    const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
    for (const wire of [fresh(strict), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      for (const row of [projected.fhir[0], projected.fhirNext.step[0].component[0]]) {
        expect(getCycleDayConstraint(row)).toMatchObject(expected);
        expect(getCycleDayConstraint(row)?.anchor).toBeUndefined();
      }
      expect(normalized(wire, "en"))
        .toBe("Take 1 tablet orally once daily for 5 days; Starting on day 2 of the menstrual cycle. Count the first day of menstruation as day 1.");
      const thai = normalized(wire, "th");
      expect(thai).toContain("เริ่มวันที่ 2 ของรอบเดือน");
      expect(thai.match(/นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1/g)).toHaveLength(1);
      expect(() => nextDueDoses(wire, {
        orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toThrow(/cycle/i);
    }
  });

  it.each([
    "Day 1 is the first day of menstrual bleeding. Take 1 tablet daily on days 16 to 25 of the menstrual cycle.",
    "Take 1 tablet daily on days 16 to 25 of the menstrual cycle. นับวันแรกที่มีประจำเดือนเป็นวันที่ 1."
  ])("selects the definition with the named ordinal range: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule?.cycleDayConstraint).toMatchObject({
      days: [16, 17, 18, 19, 20, 21, 22, 23, 24, 25], cycleConcept, dayOneEvent
    });
    expect(normalized(fresh(parsed.fhirNext), "en"))
      .toContain("On days 16-25 of the menstrual cycle. Count the first day of menstruation as day 1.");
  });

  it("composes the cap and day one on the same named cycle without carrying them to the next phase", () => {
    const parsed = parseSig("Take 1 tablet daily on days 16-25 of the menstrual cycle. Count the first day of menstruation as day 1. For no more than 5 days per menstrual cycle. Then take 2 tablets daily.");
    const [first, next] = parsed.meta.canonical.clauses;
    expect(first.schedule?.cycleDayConstraint).toMatchObject({ cycleConcept, maxTreatmentDays: 5, dayOneEvent });
    expect(next.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(next.schedule?.cycleDayConstraint).toBeUndefined();
  });

  it("leaves an unstated definition absent and reports a disagreement in multilingual composition", () => {
    const english = "Take 1 tablet daily on days 2-6 of the menstrual cycle.";
    const thai = "กินวันละ 1 เม็ด วันที่ 2 ถึงวันที่ 6 ของรอบเดือน";
    const without = parseSig(english);
    expect(without.meta.canonical.clauses[0].schedule?.cycleDayConstraint?.dayOneEvent).toBeUndefined();
    const withEnglish = parseSig(english + " Count the first day of menstruation as day 1.");
    const withThai = parseSig(thai + " (นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1).");
    expect(combineMultilingualDosages({ en: fresh(withEnglish.fhir), th: fresh(withThai.fhirNext) }).ok)
      .toBe(true);
    expect(combineMultilingualDosages({ en: fresh(withEnglish.fhir), th: fresh(parseSig(thai).fhirNext) }))
      .toMatchObject({ ok: false, conflicts: [{ path: "stages[0].administrations[0].cycleDays",
        primary: { dayOneEvent } }] });
  });
});
