import { expect, it } from "vitest";
import {
  areDosagesEquivalent, combineMultilingualDosages, compareDosages, FhirPeriodUnit,
  importCanonicalCourse, projectCanonicalCourse, type FhirCoding, type FhirExtension,
  type FhirR6DosageInstruction
} from "../src";

const clinic = { system: "urn:clinic", code: "rash" };
const dizziness = { system: "http://snomed.info/sct", code: "404640003" };

function supplied(name: string, finding: FhirCoding, repeat = false, text = name) {
  const wording: FhirExtension[] = [
    { url: "role", valueCode: "condition" }, { url: "text", valueString: text }
  ];
  if (repeat) wording.push({ url: "argumentCoding", valueCoding: { ...finding } });
  const order: FhirR6DosageInstruction = { step: [{ component: [{
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { text, coding: [{ ...finding }] }, operation: "eq", valueBoolean: true, text, extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
      extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "state" }, { url: "name", valueString: name },
        { url: "text", valueString: text }, { url: "expected", valueBoolean: true },
        { url: "finding", valueCoding: { ...finding } }, { url: "wording", extension: wording }
      ] }]
    }] }]
  }] }] };
  const course = importCanonicalCourse(order);
  expect(course.stages[0].administrations[0].predicate).toMatchObject({ kind: "state", name, finding });
  const wire = projectCanonicalCourse(course);
  return [order, structuredClone(wire.fhir), structuredClone(wire.fhirNext)];
}

function verify(left: ReturnType<typeof supplied>, right: typeof left, status: "equivalent" | "different" | "indeterminate") {
  const before = structuredClone([left, right]);
  for (const [first, second] of [[left, right], [right, left]]) {
    first.forEach((en, i) => {
      const th = second[i];
      const comparison = compareDosages(en, th);
      expect(comparison.status).toBe(status);
      if (status === "indeterminate")
        expect(comparison.differences.some(d => d.reason === "uncompared-modifier")).toBe(true);
      expect(areDosagesEquivalent(en, th)).toBe(status === "equivalent");
      expect(combineMultilingualDosages({ en, th }).ok).toBe(status === "equivalent");
    });
  }
  expect([left, right]).toStrictEqual(before);
}

it("keeps two unproved observation keys distinct despite an identical local rash finding", () => {
  for (const repeated of [false, true]) {
    const first = supplied("rash after showering", clinic, repeated);
    verify(first, supplied("rash after exercise", clinic, repeated), "indeterminate");
    verify(first, supplied("rash after showering", clinic, repeated), "equivalent");
    verify(first, supplied("rash after showering", { ...clinic, code: "eczema" }, repeated), "different");
  }
  verify(supplied("rash after showering", clinic, false, "rash"),
    supplied("rash after exercise", clinic, false, "rash"), "indeterminate");
});

it("accepts complete registered observation translations only for their actual coding", () => {
  for (const repeated of [false, true]) {
    verify(supplied("dizziness", dizziness, repeated), supplied("เวียนศีรษะ", dizziness, repeated), "equivalent");
  }
  verify(supplied("dizziness while standing", dizziness), supplied("dizziness", dizziness), "indeterminate");
  const local = { ...dizziness, system: "urn:clinic" };
  verify(supplied("dizziness", local), supplied("เวียนศีรษะ", local), "indeterminate");
});
