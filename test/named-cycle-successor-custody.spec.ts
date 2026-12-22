import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const window = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 3, durationValue: 7, durationUnit: "d" as const };
const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const ordinal = "Take 1 tablet daily on days 16-25 of the menstrual cycle.";
const definition = "Count the first day of menstruation as day 1.";
const cap = "For no more than 5 days per menstrual cycle.";
const then = "Then take 2 tablets daily.";

describe("authored cycle qualifiers before another medication", () => {
  it.each([
    { source: [ordinal, definition, cap, then].join(" "), ordinals: 10, count: 2, course: false },
    { source: [ordinal, definition, cap, "Take 2 tablets at 12:00."].join(" "), ordinals: 10, count: 1, course: false },
    { source: ["Take 1 tablet daily for 5 days.", definition, cap, then].join(" "), ordinals: 0, count: 2, course: true },
    { source: "กิน 1 เม็ด วันละครั้ง วันที่ 16-25 ของรอบเดือน. นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1. ใช้ไม่เกิน 5 วันต่อรอบเดือน. จากนั้นกิน 2 เม็ด วันละครั้ง.",
      ordinals: 10, count: 2, course: false }
  ])("keeps the definition, cap, and both actual quantities: $source", ({ source, ordinals, count, course }) => {
    const original = parseSig(source);
    for (const label of [source, ...["en", "th"].map(locale =>
      formatSig(original.fhirNext, "long", { locale, realizationMode: "normalized" }))]) {
      const p = parseSig(label);
      expect(p.meta.leftoverText).toBeFalsy();
      for (const wire of [fresh(p.meta.canonical.course), fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhirNext))]) {
        const stages = importCanonicalCourse(wire).stages;
        expect(stages).toHaveLength(count);
        const [first, later] = stages.flatMap(s => s.administrations);
        expect(first.amounts?.[0]?.quantity?.value).toBe(1);
        expect(first.schedule?.recurrence?.frequency).toBe(1);
        expect(first.schedule?.recurrence?.courseLength?.value).toBe(course ? 5 : undefined);
        expect(first.cycleDays?.days).toHaveLength(ordinals);
        expect(first.cycleDays).toMatchObject({ maxTreatmentDays: 5, cycleConcept: { code: "D008597" },
          dayOneEvent: { code: "769564007" } });
        expect(first.cycleDays?.anchor).toBeUndefined();
        expect(later.amounts?.[0]?.quantity?.value).toBe(2);
        expect(later.cycleDays).toBeUndefined();
        if (count === 2) expect(later.schedule?.recurrence?.frequency).toBe(1);
        expect(() => nextDueDoses(wire, window)).toThrow(/cycle/i);
        expect(() => calculateTotalUnits({ dosage: wire, ...window })).toThrow(/cycle/i);
      }
    }
  });

  it("retains registered calendar and day-one identities only on the prescribing phase", () => {
    const domain = { system: "urn:example:cycle", code: "clinic-calendar" };
    const origin = { system: domain.system, code: "clinic-origin" };
    const p = parseSig([ordinal, definition, cap, then].join(" "), { instructionConceptMap: {
      "menstrual-cycle": { role: AdviceArgumentRole.Time, coding: domain },
      "menstrual-cycle-onset-anchor": { role: AdviceArgumentRole.Time, coding: origin }
    } });
    for (const wire of [fresh(p.meta.canonical.course), fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhirNext))]) {
      const [first, next] = importCanonicalCourse(wire).stages;
      expect(first.administrations[0].cycleDays).toMatchObject({ cycleConcept: domain, dayOneEvent: origin, maxTreatmentDays: 5 });
      expect(next.administrations[0].cycleDays).toBeUndefined();
      expect(next.administrations[0].amounts?.[0]?.quantity?.value).toBe(2);
    }
  });

  it("does not convert a signed user of the cap into a measured medication", () => {
    const p = parseSig("ห้ามใช้ไม่เกิน 5 วันต่อรอบเดือน");
    for (const wire of [fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhirNext))]) {
      const a = importCanonicalCourse(wire).stages[0].administrations[0];
      expect(a.amounts?.length ?? 0).toBe(0);
      expect(a.cycleDays?.maxTreatmentDays).toBe(5);
    }
  });
});
