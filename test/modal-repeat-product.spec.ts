import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, eventClock: { CM: "08:00" } };
const instructionActionMap = { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
  procedural: true, realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } };

function views(source: string, instructionConceptMap?: ParseOptions["instructionConceptMap"]) {
  const p = parseSig(source, { instructionActionMap, instructionConceptMap });
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { noun: "medication", code: "product" },
  { noun: "ยา", code: "product" },
  { noun: "Qalix", code: "clinic-product", role: AdviceArgumentRole.Theme },
  { noun: "Qalix", code: "clinic-product", role: AdviceArgumentRole.Object, reversed: true }
])("keeps the head of a measured nominal on the optional repeat $noun $role", ({ noun, code, role, reversed }) => {
  const object = reversed ? "2 tablets " + noun : noun + " 2 tablets";
  const source = "1 tablet now, may retake " + object + " every 6 hours";
  const map = role ? { [noun]: { role, code, display: noun } } : undefined;
  for (const input of views(source, map)) {
    const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0], head = { role: "head", text: noun, coding: { code } };
    const amount = { role: "amount", text: "2 tablets" };
    expect(m.syntax?.instructionGraph?.actions).toMatchObject([{ modality: "may", args: [
      { role: "object", text: object, components: reversed ? [amount, head] : [head, amount] },
      { role: "time", coding: { code: "Q6H" } }
    ] }]);
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label.toLowerCase().split(object.toLowerCase())).toHaveLength(2);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance])(
  "keeps a whole registered %s intact and the two-day limit off the daily breakfast", role => {
    const object = "Qalix 2 tablets";
    const map = { [object]: { code: "whole-product", role, display: object } };
    const source = "Take 1 tablet after breakfast, may retake " + object + " every 6 hours for 2 days";
    for (const input of views(source, map)) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.syntax?.instructionGraph?.actions).toMatchObject([{ modality: "may", args: [
        { role, text: object, coding: { code: "whole-product" } },
        { role: "time", coding: { code: "Q6H" } },
        { role: "duration", relation: "for", quantity: { value: 2, unit: "d" } }
      ] }]);
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([1, 2, 3, 4].map(day => "2027-01-0" + day + "T08:00:00+00:00"));
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  { text: "1 capsule Qalix", measured: true },
  { text: "Qalix 2 เม็ด", measured: true },
  { text: "2 blood tests", measured: false },
  { text: "Qalix 2 days", measured: false }
])("checks only medication measures inside a registered modal Object ($text)", ({ text, measured }) => {
  const map = { [text]: { code: "clinic-object", role: AdviceArgumentRole.Object, display: text } };
  const source = "Take 1 tablet after breakfast, may retake " + text + " every 6 hours for 2 days";
  for (const dosage of views(source, map)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text, coding: { code: "clinic-object" } }, { role: "time" }, { role: "duration" }
    ]);
    expect(nextDueDoses(dosage, query)).toHaveLength(4);
    const total = () => calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day });
    if (measured) {
      expect(row.unresolvedFollowUpDose).toBe(true);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    } else {
      expect(row.unresolvedFollowUpDose).toBeUndefined();
      expect(total().totalUnits).toBe(4);
    }
  }
});

it("gives a standalone optional product no independent dose", () => {
  for (const input of views("may retake medication 2 tablets every 6 hours")) {
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
