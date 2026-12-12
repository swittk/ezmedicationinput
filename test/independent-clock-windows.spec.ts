import { expect, it } from "vitest";

import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  compareDosages, importCanonicalCourse, nextDueDoses, toFhirR5Dosages,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

type Frame = CanonicalInstructionGraph["actions"][number];
type Arg = Frame["args"][number];
type Option = NonNullable<Arg["clockAlternatives"]>[number];
const before: Option = { relation: AdviceRelation.Before, time: "09:00:00" };
const after: Option = { relation: AdviceRelation.After, time: "06:00:00" };

const row = (graph: CanonicalInstructionGraph): FhirDosage => ({
  extension: [buildInstructionGraphExtension(graph)!], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
});

const limits = (options: Option[], text = ""): CanonicalCourse => {
  const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
    predicate: { lemma: "reinsert", display: "Reinsert" }, force: AdviceForce.Instruction,
    sourceText: "", span: { start: 0, end: 0 },
    args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
      { role: AdviceArgumentRole.Time, text, clockAlternatives: options }]
  }] };
  return { kind: "course", stages: [{ administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
    syntax: { kind: "administration", rawText: "", raw: { text: "", start: 0, end: 0 },
      confidence: 1, evidence: [], leftovers: [], instructionGraph: graph } }] }] };
};

it("compares clock precision without rewriting the given wire value", () => {
  const course = limits([before]);
  for (const time of ["09:00:00.000", "09:00:01", "09:00:00.01"]) {
    const other = limits([{ ...before, time }]);
    const copy = fresh(other);
    expect(compareDosages(course, other).status).toBe(time.endsWith(".000") ? "equivalent" : "different");
    expect(other).toEqual(copy);
  }
});

it("attaches identifiers to windows independently of the order of their bounds", () => {
  const policy = { generatedIds: "preserve" as const };
  const original = limits([{ ...after, windowId: "morning", and: [before] }]);
  const swapped = limits([{ ...before, windowId: "morning", and: [after] }]);
  const other = limits([{ ...before, windowId: "evening", and: [after] }]);
  expect(compareDosages(original, swapped, { policy }).status).toBe("equivalent");
  expect(compareDosages(original, other, { policy }).status).toBe("different");
  expect(compareDosages(original, swapped, { policy: { ...policy, ordering: "preserve" } }).status).toBe("different");
});

const rinse = (time: Arg, relation?: AdviceRelation): FhirDosage => {
  const sourceText = "Rinse 10 mL once daily";
  const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
    actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" }, relation,
      sourceText, span: { start: 0, end: sourceText.length }, args: [time] }] };
  return { ...row(graph), doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
};
const due = (dose: FhirDosage, clock: string) => nextDueDoses([dose], {
  ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } }
});

it("uses the primary action's relation only when the Time lacks its own", () => {
  const time: Arg = { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00" };
  const dose = rinse(time, AdviceRelation.Before);
  expect(() => due(dose, "09:00")).toThrow(/time limits/);
  expect(due(dose, "07:00")[0]).toContain("T07:00:00");
  expect(due(rinse({ ...time, relation: AdviceRelation.After }, AdviceRelation.Before), "09:00")[0]).toContain("T09:00:00");
});

it("does not qualify a default round with a partially absent clock window", () => {
  const incomplete = { ...after, windowId: "first", windowExtensions: [{ url: "beforeClockOption",
    _valueTime: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }] };
  const first = rinse({ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [incomplete] });
  const alternate = rinse({ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [incomplete, before] });
  expect(() => due(first, "08:00")).toThrow(/time limits/);
  expect(due(alternate, "08:00")[0]).toContain("T08:00:00");
  expect(() => due(alternate, "10:00")).toThrow(/time limits/);
  expect(JSON.stringify(toFhirR5Dosages(importCanonicalCourse(first)))).toContain("data-absent-reason");
});
