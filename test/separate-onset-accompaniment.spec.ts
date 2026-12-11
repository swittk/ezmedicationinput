import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-12-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };
const now = "2026-12-01T00:00:00+00:00";
function views(source: string) {
  const p = parseSig(source, source.includes("clinic menu") ? {
    instructionConceptMap: { "clinic menu": { role: AdviceArgumentRole.Substance, code: "menu", display: "clinic menu" } }
  } : undefined);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

describe("separate onset and negative accompaniment", () => {
  it.each([
    ["Take 1 tablet without food, now", "food"],
    ["1 tab PO without food, immediately", "food"],
    ["กิน 1 เม็ด โดยไม่มีอาหาร, ทันที", "food"],
    ["Take 1 tablet without breakfast, lunch or dinner, STAT", "breakfast, lunch or dinner"],
    ["Take 1 tablet without milk, STAT", "milk"],
    ["Take 1 tablet without clinic menu, STAT", "clinic menu"]
  ])("retains one immediate dose and the complete exclusion in %s", (source, object) => {
    for (const view of views(source)) {
      const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(nextDueDoses(input, query)).toEqual([now]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toBe("Take 1 tablet orally immediately. Take without " + object + ".");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("ทันที")).toHaveLength(2);
      if (object === "food") expect(th).toContain("โดยไม่มี อาหาร");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    ["1 tab PO without food, immediately rinse the mouth", "rinse"],
    ["Take 1 tablet without breakfast, lunch or dinner, immediately spit out", "spit"],
    ["Take 1 tablet without food, immediately shake well", "shake"]
  ])("keeps the local Time in the procedure in %s", (source, lemma) => {
    for (const view of views(source)) {
      const input = JSON.parse(JSON.stringify(view)), members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const action = members[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === lemma);
      expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", conceptId: "immediacy" }));
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toThrow(/frequency or dosing time/i);
    }
  });

  it.each([["at bedtime", "HS", "22:00"], ["30 minutes before dinner", "ACV", "18:00"]])(
    "retains a separate %s outside the negative meal list", (time, code, clock) => {
      for (const view of views("Take 1 tablet without breakfast, lunch or dinner, " + time)) {
        const input = JSON.parse(JSON.stringify(view)), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.anchors).toEqual([code]);
        if (code === "ACV") expect(member.schedule?.recurrence?.offset).toBe(30);
        expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2026-12-01T" + clock + ":00+00:00"]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("without breakfast, lunch or dinner");
      }
    });

  it("keeps the onset out of the following phase", () => {
    for (const view of views("Take 1 tablet without food, STAT then 2 tablets at bedtime")) {
      const input = JSON.parse(JSON.stringify(view));
      expect(importCanonicalCourse(input).stages.map(stage =>
        stage.administrations.map(member => member.schedule?.recurrence?.anchors))).toEqual([[["IMD"]], [["HS"]]]);
      expect(nextDueDoses(input, query)).toEqual([now, "2026-12-01T22:00:00+00:00", "2026-12-02T22:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });

  it("preserves a choice between two onsets", () => {
    for (const view of views("Take 1 tablet without food, now or at bedtime")) {
      const input = JSON.parse(JSON.stringify(view));
      expect(() => nextDueDoses(input, query)).toThrow(/choose one branch/i);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toThrow(/choose one branch/i);
    }
  });

  it("preserves the onset separately from a PRN reason and leaves the total a maximum", () => {
    for (const view of views("Take 1 tablet without food, STAT PRN pain")) {
      const input = JSON.parse(JSON.stringify(view));
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed for pain");
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ quantityKind: "maximum", totalUnits: 1, unit: "tab" });
    }
  });
});
