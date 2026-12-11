import { describe, expect, it } from "vitest";
import * as release626347 from "../src/index";
import { FhirPeriodUnit, importCanonicalCourse, type FhirR6DosageInstruction } from "../src/index";

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  const independent = (fields: Field[]): FhirR6DosageInstruction => fresh({ step: [{ component: [{
    ...dose(), condition: [{ text: "Monitoring", extension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", group("predicate", ...fields))
    ] }]
  }] }] });
  function compare(left: FhirR6DosageInstruction, right: FhirR6DosageInstruction,
    expected: "equivalent" | "different" | "indeterminate") {
    const before = structuredClone([left, right]);
    for (const input of [left, right])
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeDefined();
    for (const [a, b] of [[left, right], [right, left]]) {
      const comparison = release626347.compareDosages(a, b);
      expect(comparison.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(comparison.status).toBe(expected);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(expected === "equivalent");
    }
    expect([left, right]).toStrictEqual(before);
  }

  function guardWithCodes(name: string, entries: release626347.FhirCoding[], finding?: release626347.FhirCoding) {
    return independent([code("kind", "state"), str("name", name), str("text", name),
      { url: "expected", valueBoolean: true }, ...(finding ? [{ url: "finding", valueCoding: finding }] : []),
      group("wording", code("role", "condition"), str("text", name),
        ...entries.map(valueCoding => ({ url: "argumentCoding", valueCoding })))]);
  }

  it("FULL6294756902 I01 rejects opposite explicit findings even when each is repeated in its own wording", () => {
    const eye = (side: string) => {
      const finding = { system: "urn:clinic:eye-pain", code: side };
      const input = guardWithCodes("eye pain", [finding], finding);
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({
        name: "eye pain", finding, wording: { codings: [finding] }
      });
      return input;
    };
    const left = eye("left"), right = eye("right");
    compare(left, right, "different");
    compare(left, eye("left"), "equivalent");
    for (const [en, th] of [[left, right], [right, left], [left, eye("left")]]) {
      const before = structuredClone({ en, th });
      expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(th !== right && en !== right);
      expect({ en, th }).toStrictEqual(before);
    }
  });

  it("FULL6294756902 B07 matches a redundant explicit dizziness finding anywhere in its repeated codings", () => {
    const clinic = { system: "urn:clinic:observations", code: "dizziness" };
    const snomed = { system: "http://snomed.info/sct", code: "404640003" };
    for (const representations of [[clinic, snomed], [snomed, clinic]]) {
      const a = guardWithCodes("dizziness", representations, snomed);
      const b = guardWithCodes("dizziness", representations);
      expect(importCanonicalCourse(a).stages[0].administrations[0].predicate).toMatchObject({
        finding: snomed, wording: { codings: representations }
      });
      compare(a, b, "equivalent");
    }
  });
});
