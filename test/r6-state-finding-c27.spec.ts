import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, areDosagesEquivalent, combineMultilingualDosages, compareDosages, formatSig,
  importCanonicalCourse, projectCanonicalCourse, toFhirR5Dosages, type FhirR6DosageInstruction
} from "../src";

const system = "http://snomed.info/sct";

function eyePain(display: string, native: boolean, key = "eye pain", expected = true,
  operation: "eq" | "ne" = "eq", repeat = false): FhirR6DosageInstruction {
  const finding = { system, code: "41652007", display };
  const wording = [
    { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" },
    ...(repeat ? [{ url: "argumentCoding", valueCoding: { system, code: "41652007" } }] : [])
  ];
  return { step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      operation, valueBoolean: expected, details: { text: key, ...(native ? { coding: [finding] } : {}) },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
          { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
          ...(native ? [] : [{ url: "finding", valueCoding: finding }]),
          { url: "wording", extension: wording }
        ] }]
      }]
    }]
  }] }] };
}

function views(order: FhirR6DosageInstruction) {
  const course = importCanonicalCourse(order);
  return [order, course, toFhirR5Dosages(order), projectCanonicalCourse(course).fhirNext];
}

describe("R6 finding and selected observation", () => {
  it("combines matching native finding details and authored wording for the same Boolean result", () => {
    for (const order of [eyePain("Left eye pain", true), eyePain("Left eye pain", true, "eye pain", false, "ne")]) {
      for (const input of views(order)) {
        const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate;
        expect(predicate).toMatchObject({
          kind: "state", name: "eye pain", expected: true,
          finding: { system, code: "41652007", display: "Left eye pain" },
          wording: { role: "condition", text: "eye pain" }
        });
        for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale })).toMatch(/eye pain|ปวดตา/i);
      }
    }
  });

  it("does not attach an unrelated observation key or opposite native state", () => {
    for (const order of [eyePain("Left eye pain", true, "eye pain after exercise"),
      eyePain("Left eye pain", true, "eye pain", false)]) {
      const predicate = importCanonicalCourse(order).stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject({ kind: "state", name: "eye pain", expected: true });
      expect(predicate).not.toHaveProperty("finding");
    }
  });

  it.each([false, true])("keeps the side visible to comparison when native details own the coding (%s)", native => {
    for (const repeat of [false, true]) {
      const a = views(eyePain("Left eye pain", native, "eye pain", true, "eq", repeat));
      const b = views(eyePain("Right eye pain", native, "eye pain", true, "eq", repeat));
      for (const [left, right] of [[a, b], [b, a]]) left.forEach((x, index) => {
        const y = right[index];
        expect(compareDosages(x, y).status).toBe("indeterminate");
        expect(compareDosages(x, y, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
        expect(areDosagesEquivalent(x, y)).toBe(false);
        expect(combineMultilingualDosages({ en: x, th: y }).ok).toBe(false);
      });
    }
  });

  it("accepts identical findings and registered alternative labels", () => {
    for (const native of [false, true]) {
      expect(compareDosages(eyePain("Left eye pain", native), eyePain("Left eye pain", native)).status).toBe("equivalent");
      expect(compareDosages(eyePain("Pain in eye", native), eyePain("ปวดตา", native)).status).toBe("equivalent");
    }
  });
});
