import { describe, expect, it } from "vitest";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import * as review628034 from "../src";

describe("FULL6288888445 independently supplied R6 conditions", () => {
  const clinical = { mode: "clinical" } as const;
  const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
  const source = (value: number, unit: string, display: string, placement: "first" | "last" = "last",
    context = "", redundant = true): review628034.FhirR6DosageInstruction => {
    const translation = { url: "translation", extension: [
      { url: "locale", valueCode: "th" }, { url: "text", valueString: "เวียนศีรษะ" }
    ] };
    const valueCoding = { system: "urn:clinic:observations", code: "dizziness", display };
    return fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: review628034.FhirPeriodUnit.Day } },
      condition: [{ text: "Low weight and dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "all" },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "weight" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: unit }, { url: "text", valueString: "weight < " + value + " " + unit + context }
          ] },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true },
            ...(redundant ? [{ url: "finding", valueCoding }] : []),
            { url: "wording", extension: [
              ...(placement === "first" ? [translation] : []),
              { url: "role", valueCode: "condition" },
              { url: "text", valueString: "dizziness" },
              { url: "coding", valueCoding: { ...valueCoding, display: "Dizziness" } },
              ...(placement === "last" ? [translation] : [])
            ] }
          ] }
        ] }]
      }] }]
    }] }] });
  };
  const check = (left: ReturnType<typeof source>, right: ReturnType<typeof source>,
    options: typeof clinical | typeof exact, status: string) => {
    const before = structuredClone([left, right, options]);
    for (const [a, b] of [[left, right], [right, left]]) {
      expect(review628034.compareDosages(a, b, options).status).toBe(status);
      expect(review628034.areDosagesEquivalent(a, b, options)).toBe(status === "equivalent");
    }
    expect([left, right, options]).toStrictEqual(before);
  };

  it("B06 compares a Thai translation independently of neighboring named fields", () => {
    const a = source(5, "kg", "Dizziness", "first"), b = source(5, "kg", "Dizziness");
    for (const input of [a, b]) {
      const member = review628034.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({
        kind: "all", conditions: [
          { kind: "measurement", name: "weight" },
          { kind: "state", name: "dizziness", wording: { i18n: { th: "เวียนศีรษะ" } } }
        ]
      });
    }
    expect(review628034.compareDosages(a, b, { mode: "structural" }).status).toBe("different");
    check(a, b, clinical, "equivalent");
  });
});
