import { describe, expect, it } from "vitest";
import * as release626347 from "../src/index";
import {
  compareDosages, FhirPeriodUnit, formatSig, importCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";

const SNOMED = "http://snomed.info/sct";
const tablet = (): FhirDosage => ({
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  route: { coding: [{ system: SNOMED, code: "26643006" }] },
  timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
});
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6290763737 independent patient wording", () => {
  const translated = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);
  function views(component: import("../src/types").FhirR6Dosage) {
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [component] }] });
    return [wire, fresh(toFhirR5Dosages(wire)), importCanonicalCourse(wire)];
  }

  it("I01 does not let a shared dizziness label erase posture", () => {
    const order = (text: string): FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      condition: [{ code: { text: "dizziness" }, text, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
          { url: "text", valueString: text }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "dizziness" }
          ] }
        ] }]
      }] }]
    }] }] });
    const standing = order("dizziness while standing"), seated = order("dizziness while seated");
    for (const [a, b] of [[standing, seated], [seated, standing]]) {
      expect(compareDosages(a, fresh(a)).status).toBe("equivalent");
      expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
      expect(compareDosages(a, b)).toMatchObject({
        status: "indeterminate", differences: [expect.objectContaining({ reason: "uncompared-modifier" })]
      });
    }
  });

  it("I06 keeps a landmark apart from a regional left-eye label", () => {
    const landmark = "left eye below the blue mark", whole = "ตาซ้ายใต้จุดสีฟ้า";
    for (const [text, label, expected] of [
      [landmark, undefined, landmark], [landmark, whole, whole],
      ["left eye", undefined, "ตาข้างซ้าย"], [undefined, undefined, "ตาข้างซ้าย"]
    ] as const) {
      const concept = { text, _text: label ? translated("th", label) : undefined,
        coding: [{ system: SNOMED, code: "1290031003", display: "Left eye",
          _display: translated("th-TH", "ตาข้างซ้าย") }] };
      for (const input of views(fresh({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        site: { concept }, timing: tablet().timing }))) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          const view = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          expect(view.split(expected)).toHaveLength(2);
          expect(view).toMatch(/1\s*หยด/u);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });
});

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
  function compare(left: FhirR6DosageInstruction, right: FhirR6DosageInstruction, agree: boolean) {
    const before = structuredClone([left, right]);
    for (const [a, b] of [[left, right], [right, left]]) {
      expect(release626347.compareDosages(a, b).status === "equivalent").toBe(agree);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(agree);
    }
    expect([left, right]).toStrictEqual(before);
  }

  it("compares the sided finding even when the condition uses repeated Coding fields", () => {
    const eye = (id: string, url = "argumentCoding", second?: string) => {
      const finding = (value: string): Field => ({ url, valueCoding: { system: "urn:clinic:eye-pain", code: value } });
      return independent([code("kind", "state"), str("name", "eye pain"), str("text", "eye pain"),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", "eye pain"),
          finding(id), ...(second ? [finding(second)] : []))]);
    };
    for (const [a, b, equal] of [
      [eye("left"), eye("right"), false], [eye("left"), eye("left", "coding"), true],
      [eye("left"), eye("left", "argumentCoding", "right"), false]
    ] as const) {
      const before = structuredClone([a, b]);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(equal);
      expect(release626347.areDosagesEquivalent(b, a)).toBe(equal);
      expect([a, b]).toStrictEqual(before);
    }
  });

  it("Local wording on an independently measured guard respects the coded threshold", () => {
    function guard(threshold: number, extra: boolean) {
      const label = "low systolic pressure";
      const finding = { system: "urn:clinic:observation", code: "sbp" };
      const qualifier: Field = { url: "argumentCoding", valueCoding: { system: "urn:clinic:local", code: "bp" } };
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, { url: "finding", valueCoding: finding },
        group("wording", code("role", "condition"), str("text", label), ...(extra ? [qualifier] : []),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            { url: "value", valueDecimal: threshold }, str("text", label), str("unit", "mmHg")))]);
    }
    const lower = guard(90, false), higher = guard(95, true);
    expect(compareDosages(lower, higher).status).toBe("different");
    expect(compareDosages(lower, guard(90, true)).status).toBe("indeterminate");
    const policy = { mode: "custom", policy: { unknownContent: "ignore" } } as const;
    const same = guard(90, true);
    for (const [a, b] of [[lower, same], [same, lower]])
      expect(release626347.compareDosages(a, b, policy).status).toBe("equivalent");
    expect(release626347.compareDosages(lower, higher, policy).status).toBe("different");
  });

  it("B05 compares singleton measurement fields by name without certifying a changed cutoff or annotation", () => {
    function measured(reordered: boolean, threshold = 90, annotated = false) {
      const value: Field = { url: "value", valueDecimal: threshold, ...(annotated ? { id: "clinic-reading" } : {}) };
      const unit = str("unit", "mmHg"), label = "low systolic pressure";
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", label),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            reordered ? unit : value, str("text", label), reordered ? value : unit))]);
    }
    compare(measured(false), measured(false, 95), false);
    compare(measured(false), measured(true, 90, true), false);
    compare(measured(false), measured(true), true);
  });

  it("B06 matches a singleton operator independently of the ordered compound operands", async () => {
    const operand = (name: string) => group("conditions", code("kind", "state"), str("name", name),
      str("text", name), { url: "expected", valueBoolean: true });
    const a = operand("dizziness"), b = operand("nausea");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "all")]), true);
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "any")]), false);
    const { isModeledConditionExtension, parseConditionExtension } = await import("../src/instruction-graph-fhir");
    const leaf = (name: string) => group("condition", code("role", "condition"), str("text", name));
    const all = code("operator", "all"), left = leaf("dizziness"), right = leaf("nausea");
    const reordered = group("condition", left, right, all);
    const original = structuredClone(reordered);
    expect(isModeledConditionExtension(group("condition", all, left, right))).toBe(true);
    expect(isModeledConditionExtension(reordered)).toBe(true);
    expect(parseConditionExtension(reordered)).toMatchObject({ operator: "all",
      operands: [{ text: "dizziness" }, { text: "nausea" }] });
    expect(isModeledConditionExtension(group("condition", left, right, all, all))).toBe(false);
    expect(isModeledConditionExtension(group("condition", left, right, { ...all, id: "annotated" }))).toBe(false);
    expect(reordered).toStrictEqual(original);
  });
});
