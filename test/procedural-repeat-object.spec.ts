import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat",
  procedural: true, realizer: "relation-duration" as const, acceptsAmount: true };

function views(source: string, options: ParseOptions = { instructionActionMap: { retake } }) {
  const saved = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(saved);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet now, retake Koryl 2 tablets if vomiting more than 3 times a day", "Koryl 2 tablets"],
  ["Take 1 tablet now, retake 2 tablets of Koryl if needed", "2 tablets of Koryl"],
  ["1 tablet now, retake Koryl 2 tablets if dizzy", "Koryl 2 tablets"],
  ["Take 1 tablet now, retake โคริล 2 เม็ด if pain persists", "โคริล 2 เม็ด"],
  ["Take 1 tablet now, retake Koryl 2 tablets if needed or wash hands", "Koryl 2 tablets"]
])("keeps the provider's measured Object together in %s", (source, object) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.asNeeded).not.toBe(true);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions[0].args).toMatchObject([{ role: "object", text: object }]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (source.includes(" or ")) expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(nextDueDoses(dosage, q)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...q, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["Koryl", "Koryl 2 tablets"])("respects the span registered as %s", name => {
  const options = { instructionActionMap: { retake }, instructionConceptMap: {
    [name]: { role: AdviceArgumentRole.Object, code: "clinic-product", display: name }
  } };
  for (const dosage of views("Take 1 tablet now, retake Koryl 2 tablets if needed", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args).toHaveLength(1);
    expect(row.unresolvedFollowUpDose).toBe(true);
    if (name === "Koryl") expect(args?.[0].components).toMatchObject([
      { role: "head", text: name, coding: { code: "clinic-product" } }, { role: "amount", text: "2 tablets" }
    ]);
    else expect(args?.[0]).toMatchObject({ text: name, coding: { code: "clinic-product" } });
  }
});

it.each(["do not retake Koryl 2 tablets", "retake 2 blood tests"])("keeps supply exact for %s", tail => {
  for (const dosage of views("Take 1 tablet now, " + tail + " if vomiting more than 3 times a day")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.unresolvedFollowUpDose).toBeUndefined();
    expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(1);
  }
});

it("retains a standalone dose when the provider defines one", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views("retake Koryl 2 tablets if needed", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(row.asNeeded).toBe(true);
  }
});

it.each([
  ["Take 1 tablet now, retake ", "2 tablets of Zorbel", " if needed", true],
  ["Take 1 tablet now, repeat ", "Zorbel 2 tablets", " PRN for pain", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "โคริล 2 เม็ด", " ถ้าปวด", true],
  ["Take 1 tablet now, do not retake ", "Zorbel 2 tablets", " if needed", false],
  ["Take 1 tablet now, retake ", "2 blood tests", " if needed", false],
  ["Take 1 tablet now, repeat ", "2 tablets with water", " PRN for pain", false],
  ["Take 1 tablet now, repeat ", "2 tablets after meals", " if needed", false]
] as const)("keeps a single registered Object under its indication in %s%s%s", (lead, name, tail, measured) => {
  const options = { instructionActionMap: { retake }, instructionConceptMap: {
    [name]: { role: AdviceArgumentRole.Object, code: "clinic-item", display: name }
  } };
  for (const dosage of views(lead + name + tail, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.actions[0].args[0]).toMatchObject({ role: "object", text: name, coding: { code: "clinic-item" } });
    expect(graph?.actions[0].args.some(a => a.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(nextDueDoses(dosage, q)).toEqual(["2027-01-01T00:00:00+00:00"]);
    if (measured) {
      expect(row.unresolvedFollowUpDose).toBe(true);
      expect(() => calculateTotalUnits({ ...q, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    } else {
      expect(row.unresolvedFollowUpDose).toBeUndefined();
      expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(1);
    }
  }
});
