import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 selected directions and translation coverage", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  const label = (english: string, thai?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(source, "th", thai) : source;
  };
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: MultilingualDosageInput) => void) {
    const saved = structuredClone(wire), native = importCanonicalCourse(wire), prior = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(prior);
  }

  it("I03 keeps the final supervised dose at an elapsed two-day end", () => {
    const note = "At the end of the second day, after the final supervised dose";
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    for (const described of [true, false]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [morning],
        end: { contextCode, offsetDuration: { value: 2, code: "d", unit: "d" },
          ...(described ? { _text: label(note) } : {}) }
      }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text).toContain("2 days after treatment start");
        expect(text.split(note)).toHaveLength(described ? 2 : 1);
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      });
    }
  });

  it("I04 keeps the supervised day-two opening when a successor limits its scope", () => {
    const note = "Start with the supervised dose";
    const start = { contextCode: { coding: [
      { system: "urn:ezmedicationinput:CodeSystem:course-phase-event", code: "treatment-day-start" }
    ] }, offsetDuration: { value: 1, code: "d", unit: "d" }, _text: label(note) };
    const evening = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["18:00:00"] } } };
    for (const successor of [true, false]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [
        { start, component: [morning] }, ...(successor ? [{ component: [evening] }] : [])
      ] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        expect(text).toContain(successor ? "1 day after the start of the first treatment day" : "From day 2 onward");
        expect(text.split(note)).toHaveLength(2);
        expect(text.indexOf(note)).toBeLessThan(text.indexOf("8:00 am"));
        if (successor) expect(text).toContain("6:00 pm");
        expect(importCanonicalCourse(input).stages[0].end).toBeUndefined();
      });
    }
  });

  it("I05 shares one appointment selection between independent left and right eye plans", async () => {
    const { setDosageAlternativeChoice } = await import("../src/dosage-course");
    const plans = (eye: string) => ["standard", "early", "late"].map((slot, index) => {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { ...daily, count: 1, timeOfDay: [["08:00:00", "10:00:00", "16:00:00"][index]] } } };
      setDosageAlternativeChoice(row, index === 0 ? { groupId: eye, branchId: "standard" }
        : { groupId: eye, branchId: "clinic", nested: { groupId: "slot", branchId: slot } });
      return { ...row, site: { concept: { text: eye + " eye" } } };
    });
    for (const paired of [true, false]) {
      const component = [...plans("left"), ...(paired ? plans("right") : [])];
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component }] });
      check(wire, input => {
        const text = formatSig(input, "long", en);
        if (!paired) {
          expect(text).not.toContain(" only if ");
          expect(text).toContain("10:00 am");
          expect(text).toContain("4:00 pm");
          return;
        }
        expect(text.match(/Choose one: /gu)).toHaveLength(3);
        const prompt = text.match(/Choose one: \((\d+)\) or \((\d+)\) only if \((\d+)\) or \((\d+)\) or \((\d+)\) only if \((\d+)\)\./u);
        expect(prompt).not.toBeNull();
        const [, early, late, left, rightEarly, rightLate, right] = prompt!;
        expect([rightEarly, rightLate]).toEqual([early, late]);
        expect(new Set([early, late, left, right]).size).toBe(4);
        expect(text.match(/ only if /gu)).toHaveLength(2);
        for (const parent of [left, right]) {
          // Each clinic arm groups its two members under the parent.
          const prefix = "(" + parent + ") ((" + early + ") ";
          expect(text.split(prefix)).toHaveLength(2);
          const group = text.split(prefix)[1].split(") ((")[0];
          const choices = group.split("(" + late + ") ");
          expect(choices).toHaveLength(2);
          expect(choices[0]).toContain("10:00 am");
          expect(choices[1]).toContain("4:00 pm");
        }
        for (const [slot, clock] of [["early", "10"], ["late", "16"]]) {
          const alternativeChoices = { left: "clinic", right: "clinic", slot };
          expect(nextDueDoses(input, { ...query, alternativeChoices })).toEqual(
            Array(2).fill("2027-01-01T" + clock + ":00:00+00:00"));
        }
      });
    }
  });
});
