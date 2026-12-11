import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  type CanonicalCourse, type FhirDosage, type FhirExtension, type FhirR6DosageInstruction
} from "../src";

describe("FULL6292439675 supplied guard wording", () => {
  const fresh = <T>(value: unknown): T => JSON.parse(JSON.stringify(value));
  const str = (url: string, valueString: string): FhirExtension => ({ url, valueString });
  const code = (url: string, valueCode: string): FhirExtension => ({ url, valueCode });
  const group = (url: string, ...extension: FhirExtension[]): FhirExtension => ({ url, extension });
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  type Input = CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction;
  const long = (input: Input, locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" });

  function measured(text: string): Input[] {
    const call = group("action", code("force", "instruction"),
      str("predicateLemma", "call"), str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"), group("argument", code("role", "object"), str("text", "the clinic")));
    const guard = group("graphRelation", code("kind", "if"), { url: "toActionIndex", valueInteger: 0 },
      str("text", "If " + text), group("condition", code("role", "condition"), str("text", text),
        group("measurement", str("name", "sbp"), code("operation", "lt"), { url: "value", valueDecimal: 90 },
          str("unit", "mmHg"), str("text", "SBP < 90 mmHg"))));
    const row = { ...dose, extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), call, guard)] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  it("B03 states one systolic comparison and retains its standing qualifier", () => {
    for (const separator of [", ", "; ", " "]) {
      const text = "SBP < 90 mmHg" + separator + "measured while standing";
      for (const input of measured(text)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const graph = member.syntax!.instructionGraph!;
        expect(graph.actions).toHaveLength(1);
        expect(graph.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0, condition: {
          text, measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" }
        } });
        for (const locale of ["en", "th"]) {
          const preview = long(input, locale);
          expect(preview).toContain("Call the clinic If " + text);
          expect(preview.match(/90\s*mmHg/g)).toHaveLength(1);
        }
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B03 keeps the actual comparison when the label has a different decimal, threshold, operator or unit", () => {
    for (const other of ["SBP < 90.5 mmHg", "SBP < 95 mmHg", "SBP > 90 mmHg", "SBP < 90 mmHgX", "SBP < 90 kPa"]) {
      for (const input of measured(other + ", standing")) {
        const before = structuredClone(input);
        expect(long(input, "en")).toContain("(SBP < 90 mmHg)");
        const thai = long(input, "th");
        expect(thai).toContain("SBP < 90 mmHg");
        expect(thai).not.toContain(other);
        expect(input).toStrictEqual(before);
      }
    }
  });

  function states(name: string, expected: boolean): Input[] {
    const finding = { system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin" };
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: daily },
      predicate: { kind: "state", name, text: name, expected, finding }
    }] }] };
    const leaf = group("predicate", code("kind", "state"), str("name", name), str("text", name),
      { url: "expected", valueBoolean: expected }, { url: "finding", valueCoding: finding });
    const r5: FhirDosage[] = [{ ...dose, modifierExtension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-conditional-dose", leaf)
    ] }];
    const r6 = fresh<FhirR6DosageInstruction>({ step: [{ component: [{ ...dose, condition: [{
      text: name, extension: [group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", leaf)]
    }] }] }] });
    return [native, fresh<FhirDosage[]>(r5), r6];
  }

  it("B04 selects a complete stock display and distinguishes a wound under the shared coding", () => {
    for (const [name, en, th] of [["Itching of skin", "itching", "คัน"],
      ["Wound itching", "wound itching", "คันแผล"], ["คันแผล", "wound itching", "คันแผล"]]) {
      for (const input of states(name, true)) {
        const before = structuredClone(input);
        expect(long(input, "en")).toBe("Use 1 tablet once daily only if " + en + ".");
        expect(long(input, "th")).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง เฉพาะเมื่อ " + th + ".");
        expect(hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B04 retains a more specific state name and the assigned polarity without a whole translation", () => {
    const name = "Itching of skin around the dressing";
    for (const expected of [true, false]) {
      for (const input of states(name, expected)) {
        const before = structuredClone(input);
        expect(long(input, "en")).toContain("only if " + (expected ? "" : "not ") + name);
        expect(long(input, "th")).toContain("เฉพาะเมื่อ " + (expected ? "" : "ไม่ ") + name);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
