import { describe, it, expect } from "vitest";
import * as release626347 from "../src";
import { FhirPeriodUnit, formatSig, importCanonicalCourse, type FhirDosage, type FhirR6DosageInstruction } from "../src";

describe("independent measures and qualified action times", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translation = (label: string) => group("translation", code("locale", "en"), str("text", label));
  const call = (...args: Field[]) => group("action", code("force", "instruction"),
    str("predicateLemma", "call"), str("predicateDisplay", "Call"), str("semanticClass", "communication"),
    { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
    str("sourceText", "Call the clinic"),
    group("argument", code("role", "object"), str("text", "the clinic")), ...args);
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
  const clock = (label: string, normalized: string, text = label) => [
    code("role", "time"), code("relation", "before"), str("text", text), str("normalized", normalized),
    group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label)
  ];
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  function views(fields: Field[], locale: "en" | "th", expected: string) {
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), ...fields)] };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(preview).toContain(expected);
      expect(preview.split(expected)).toHaveLength(2);
      expect(preview.match(/(?:15|30) (?:minutes|นาที)/gu)).toHaveLength(1);
      if (fields.length === 2) {
        expect(graph.actions[0].args).toHaveLength(1);
        expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
          conditionTiming: { role: "time", relation: "before", quantity: { unit: "min" } } }]);
      }
      expect(input).toStrictEqual(before);
    }
  }

  it("retains the independent qualifier on a measured reference and a translated delay once", () => {
    const source = "15 minutes after the first dose";
    for (const [locale, label, expected] of [
      ["en", "after your first dose when required", "15 minutes after your first dose when required"],
      ["en", "after your first dose with food", "15 minutes after your first dose with food"],
      ["en", "after your first dose by 15 minutes", "after your first dose by 15 minutes"],
      ["th", "หลังยาครั้งแรก", "15 นาทีหลังยาครั้งแรก"],
      ["th", "หลังยาครั้งแรก 15 นาที", "หลังยาครั้งแรก 15 นาที"]
    ] as const) {
      const time = group("argument", code("role", "time"), code("relation", "after"), str("text", source),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")),
        group("translation", code("locale", locale), str("text", label)));
      views([call(time)], locale, expected);
    }
  });

  it("retains the measured reference before a first dose on a guard or direct action", () => {
    const source = "30 minutes before taking the first dose";
    for (const label of ["before your first dose", "30 minutes before your first dose"]) {
      const fields = [code("role", "time"), code("relation", "before"), str("text", source),
        group("quantity", { url: "value", valueDecimal: 30 }, str("unit", "min")), translation(label)];
      const expected = label.startsWith("30") ? label : source;
      views([call(group("argument", ...fields))], "en", "Call the clinic " + expected);
      views([call(), guard(group("condition", code("role", "condition"), str("text", "dizziness"),
        translation("dizziness")), group("conditionTiming", ...fields))], "en", "Call the clinic if dizziness " + expected);
    }
  });

  it("keeps the complete dialysis restriction attached to the measured guard clock", () => {
    const source = "15 minutes before 08:00 on Mondays when you have dialysis";
    for (const label of ["08:00 on Mondays", "15 minutes before 08:00 on Mondays", source]) {
      views([call(), guard(group("condition", code("role", "condition"), str("text", "dizziness"),
        translation("dizziness")), group("conditionTiming", ...clock(label, "08:00", source)))],
      "en", "Call the clinic if dizziness " + source);
    }
  });
});
