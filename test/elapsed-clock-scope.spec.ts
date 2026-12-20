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
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally at 8:00 am for 7 days. " + note[0].toUpperCase() + note.slice(1) +
            ". Then take 1 tablet orally as needed.");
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

  it.each(["30 minutes before 20:00", "30 minutes after 20:00", "half an hour before 20:00", "30 minutes",
    "one half hour", "30 minutes later"])("keeps %s as unresolved source without licensing another tablet", note => {
      const source = "Take 1 tablet at 08:00 and " + note + " for 7 days then as needed.";
      const p = parseSig(source);
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
        const course = importCanonicalCourse(input);
        expect(course.instruction).toBe(source);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally at 8:00 am for 7 days. " + note[0].toUpperCase() + note.slice(1) +
            ". Then take 1 tablet orally as needed.");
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

  it.each([
    ["Infuse 1 mL over 1 hour at 08:00 and 30 minutes before 20:00.", "mL"],
    ["Apply 1 patch at 08:00 and 30 minutes before 20:00.", "patch"],
    ["Take 1 tablet at 08:00 and 30 minutes later.", "tab"],
    ["Take 1 tablet at 08:00 and 30 minutes.", "tab"],
    ["กิน 1 เม็ด เวลา 08:00 และ 30 นาที ก่อน 20:00 นาน 7 วัน", "tab"]
  ])("keeps the initial unit off the elapsed measure in %s", (source, unit) => {
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
      expect(nextDueDoses(input, { ...query, limit: 7 })).toEqual(Array.from({ length: 7 }, (_, i) =>
        "2026-12-0" + (i + 1) + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit });
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["30 minutes before 20:00", "30 minutes at 20:00 for 7 days", "30 minutes before 20:00 for 7 days", "30 minutes later for 7 days"])(
    "keeps the prior bound separate from %s", note => {
      const p = parseSig("Take 1 tablet for 3 days and " + note + ".");
      expect(p.meta.canonical.clauses).toHaveLength(1);
      expect(p.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 3, durationUnit: "d" });
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view));
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally for 3 days. " + note + ".");
      }
    });

  it.each(["30 minutes", "one half hour", "30 minutes later", "1 hour and 30 minutes",
    "30 minutes later if needed", "30 minutes later for 7 days"])(
    "preserves daily alongside %s without applying the preceding tablet unit to a duration", note => {
      const source = "Take 1 tablet daily and " + note + ".";
      const p = parseSig(source);
      expect(p.meta.canonical.clauses).toHaveLength(1);
      expect(p.meta.canonical.clauses[0].schedule?.administrationOffsetMinutes).toBeUndefined();
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(course.instruction).toBe(source);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].asNeeded).toBeFalsy();
        expect(nextDueDoses(input, { ...query, limit: 7 })).toEqual(Array.from({ length: 7 }, (_, i) =>
          "2026-12-0" + (i + 1) + "T09:00:00+00:00"));
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
          .toContain(note.split(" for ")[0]);
      }
    });

  // A bare “2 at night” may also be 02:00; neither it nor an inherited
  // dose is proved without a unit. These controls do license a second dose.
  it.each(["2 at 20:00", "2 tablets at night", "2 in the evening", "30 minutes later take 2 tablets"])(
    "retains an actual second dose in %s", tail => {
      const p = parseSig("Take 1 tablet at 08:00 and " + tail + ".");
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
        expect(course.stages.flatMap(stage => stage.administrations)
          .map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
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
