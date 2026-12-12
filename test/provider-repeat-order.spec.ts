import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 5, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
const provider = { instructionActionMap: { retake } };
const times = ["00:00", "06:00", "12:00", "18:00", "00:00"];

function views(source: string, options: ParseOptions = provider) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  "Take 1 tablet now, retake 2 tablets every 6 hours",
  "1 tablet now and retake 2 tablets every 6 hours",
  "Take 1 tablet now. Retake 2 tablets every 6 hours"
])("orders the provider's own Amount in %s", source => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.map(m => m.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const action = stages[1].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action).toMatchObject({ predicate: { lemma: "retry" },
      args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }] });
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(11, 16))).toEqual(times);
    expect(due.map(d => d.asNeeded)).toEqual([false, false, false, false, false]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
      totalUnits: 7, quantityKind: "scheduled"
    });
  }
});

it("retains an independently registered Object on its own stage", () => {
  const options = { instructionConceptMap: {
    "2 tablets": { role: AdviceArgumentRole.Object, code: "whole", display: "whole" }
  } };
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets every 6 hours", options)) {
    const row = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", coding: { code: "whole" } });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(7);
  }
});

it("keeps the provider's Object when a separate Dose selects the same complete nominal", () => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false, definesDose: false } } };
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours", options)) {
    const row = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "retry" }, args: [{ role: "object", text: "2 tablets" }]
    });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
  }
});

it("orders only the stated number of later opportunities", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours up to 3 doses")) {
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times.slice(0, 4));
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(7);
  }
});

it("does not sequence an explicit alternative", () => {
  for (const dosage of views("Take 1 tablet now or retake 2 tablets every 6 hours")) {
    expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("leaves a procedure choice with its original antecedent", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours or wash hands")) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(11, 16))).toEqual(["00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
