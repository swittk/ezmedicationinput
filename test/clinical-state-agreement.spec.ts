import { describe, expect, it } from "vitest";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, areDosagesEquivalent, combineMultilingualDosages,
  compareDosages, FhirPeriodUnit, formatSig, nextDueDoses, withPrimitiveTranslation, type CanonicalInstructionGraph,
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

describe("Independent qualifications in clinical agreement", () => {
  const clinical = { mode: "clinical" } as const;
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  function eye(display: string, other?: string): FhirR6DosageInstruction {
    const coding = { system: "urn:clinic:observations", code: "eye-pain", display };
    const codes = other ? [coding, { ...coding, display: other }] : [coding];
    return { step: [{ component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: daily }, condition: [{ code: { text: "eye pain" }, valueBoolean: true, text: "eye pain", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
          { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" },
            ...codes.map(valueCoding => ({ url: "argumentCoding", valueCoding }))
          ] }
        ] }]
      }] }]
    }] }] };
  }

  it("retains laterality carried only by the repeated finding display", () => {
    const left = eye("left eye pain"), right = eye("right eye pain");
    expect(importCanonicalCourse(left).stages[0].administrations[0].predicate).toMatchObject({
      kind: "state", wording: { codings: [{ code: "eye-pain", display: "left eye pain" }] }
    });
    expect(compareDosages(left, eye("left eye pain"), clinical).status).toBe("equivalent");
    expect(compareDosages(eye("Pain in eye"), eye("ปวดตา"), clinical).status).toBe("equivalent");
    expect(compareDosages(left, right, clinical).status).toBe("indeterminate");
    expect(compareDosages(right, left, clinical).status).toBe("indeterminate");
  });

  it("pairs displays by meaning when the same finding is repeated in a different order", () => {
    const a = eye("eye pain", "left eye pain");
    expect(compareDosages(a, eye("left eye pain", "eye pain"), clinical).status).toBe("equivalent");
    expect(compareDosages(a, eye("eye pain", "right eye pain"), clinical).status).toBe("indeterminate");
  });

  function round(normalized: string, reverse = false): FhirR6DosageInstruction {
    const options = ["07:00:00", "08:00:00"].map(time => ({ relation: AdviceRelation.After as const, time }));
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "",
      primaryOwnership: { administrationActionIndex: 0 }, actions: [{
        force: AdviceForce.Sequence, span: { start: 0, end: 0 }, sourceText: "",
        predicate: { lemma: "rinse", display: "Rinse" },
        args: [{ role: AdviceArgumentRole.Time, text: "", relation: AdviceRelation.Before,
          normalized, clockAlternatives: reverse ? options.reverse() : options }]
      }] };
    return { step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      extension: [buildInstructionGraphExtension(graph)!] }] }] };
  }

  it("compares the independent upper limit as well as the choice of lower limits", () => {
    const early = round("10:00:00"), late = round("11:00:00");
    const query = { from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["10:30"] } } };
    expect(nextDueDoses(late, query)).toEqual(["2027-01-01T10:30:00+00:00"]);
    expect(() => nextDueDoses(early, query)).toThrow(/time limits/i);
    expect(compareDosages(late, round("11:00", true), clinical).status).toBe("equivalent");
    expect(compareDosages(early, late, clinical).status).toBe("different");
  });

  function call(posture: string, value = 90): FhirR6DosageInstruction {
    const text = "SBP < " + value + " mmHg";
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
      sourceText: "", args: [], span: { start: 0, end: 0 }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: {
      role: AdviceArgumentRole.Condition, text: "", measurement: { kind: "measurement", name: "sbp",
        operation: "lt", unit: "mmHg", value, text },
      sourceExtensions: [{ url: "measurement", extension: [{ url: "text", valueString: text,
        _valueString: withPrimitiveTranslation(undefined, "en-GB", posture + " " + text) }] }]
    } }] };
    return { step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension(graph)!] }] }] };
  }

  it("keeps the rendered pressure posture separate from the numeric cutoff", () => {
    const standing = call("standing"), seated = call("seated");
    expect(formatSig(standing, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("standing SBP < 90 mmHg");
    expect(formatSig(seated, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("seated SBP < 90 mmHg");
    expect(compareDosages(standing, call("standing"), clinical).status).toBe("equivalent");
    expect(compareDosages(standing, call("seated", 80), clinical).status).toBe("different");
    expect(compareDosages(standing, seated, clinical).status).toBe("indeterminate");
  });
});
