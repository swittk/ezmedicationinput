import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 7 };
const mornings = Array.from({ length: 7 }, (_, i) => "2026-12-0" + (i + 1) + "T08:00:00+00:00");
const dialysis = { relation: "before", offset: 30, activity: { coding: { code: "108241001" } } };

describe("external Activity and clock", () => {
  it.each([
    ["Take 1 tablet at 08:00 and half an hour before dialysis for 7 days then as needed.", 0, true],
    ["Take 1 tablet 30 minutes before dialysis and at 08:00 for 7 days then as needed.", 1, true],
    ["กิน 1 เม็ด เวลา 08:00 และ 30 นาทีก่อนฟอกไต นาน 7 วัน", 0, false]
  ] as const)("shares the dose across distinct coordinated times in %s", (source, clock, prn) => {
    const p = parseSig(source);
    for (const [index, view] of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext].entries()) {
      const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
      const course = importCanonicalCourse(input), members = course.stages[0].administrations;
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(prn ? 2 : 1);
      expect(members).toHaveLength(2);
      for (const member of members) {
        expect(member.amounts?.[0]?.quantity).toEqual(index === 0
          ? { value: 1, unit: "tab" }
          : { value: 1, unit: "tab", system: "http://standardterms.edqm.eu", code: "15054000" });
        expect(member.schedule?.recurrence?.courseLength).toEqual(index === 0
          ? { value: 7, unit: "d" }
          : { value: 7, unit: "days", system: "http://unitsofmeasure.org", code: "d" });
      }
      expect(members[clock].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(members[clock].schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(members[1 - clock].schedule?.recurrence?.activityTiming).toMatchObject([dialysis]);
      expect(members[1 - clock].schedule?.recurrence?.clocks).toBeUndefined();
      if (prn) {
        expect(course.stages[1].administrations).toHaveLength(1);
        expect(course.stages[1].administrations[0].asNeeded).toBe(true);
        expect(course.stages[1].administrations[0].amounts?.length || 0).toBe(0);
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(locale === "en" ? "8:00 am" : "08:00")).toHaveLength(2);
        expect(text.split(locale === "en" ? "30 minutes before dialysis" : "ก่อนการฟอกไต 30 นาที")).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...query, limit: 20 })).toEqual(mornings);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toThrow(/activity has no resolved administration times/i);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("respects the configured Activity on a separate administration", () => {
    const p = parseSig("Take 1 tablet at 08:00 and 30 minutes before care review.", {
      instructionConceptMap: { "care review": { role: AdviceArgumentRole.Activity, code: "care-review", display: "care review" } }
    });
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[1].schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: "before", offset: 30, activity: { coding: { code: "care-review" } } }
      ]);
      expect(nextDueDoses(input, query)).toEqual(mornings);
    }
  });

  it.each([
    ["Take 1 tablet at 08:00, 30 minutes before dialysis.", true],
    ["Take 1 tablet daily and 30 minutes before dialysis.", false],
    ["กิน 1 เม็ด วันละครั้ง และ 30 นาทีก่อนฟอกไต นาน 7 วัน", false]
  ] as const)("keeps co-modifiers on one administration in %s", (source, clock) => {
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      const schedule = members[0].schedule?.recurrence;
      expect(schedule?.activityTiming).toMatchObject([dialysis]);
      expect(schedule).toMatchObject(clock ? { clocks: ["08:00:00"] } : { frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, query)).toEqual(clock ? mornings : []);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  });

  it.each(["daily", "twice daily"])("keeps an external trigger on its own second Amount after %s", cadence => {
    const p = parseSig("Take 1 tablet " + cadence + " and 2 tablets 30 minutes before dialysis.");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(members[0].schedule?.recurrence?.frequency).toBe(cadence === "daily" ? 1 : 2);
      expect(members[1].schedule?.recurrence?.activityTiming).toMatchObject([dialysis]);
      expect(members[1].schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(cadence === "daily"
        ? ["2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"]
        : ["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toThrow(/activity has no resolved administration times/i);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("requires a choice for disjunctive time", () => {
    const p = parseSig("Take 1 tablet at 08:00 or 30 minutes before dialysis.");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view));
      expect(() => nextDueDoses(input, query)).toThrow(/choose one branch/i);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toThrow(/choose one branch/i);
    }
  });
});
