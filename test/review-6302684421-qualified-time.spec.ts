import { describe, it, expect } from "vitest";
import * as release626347 from "../src";
import { FhirPeriodUnit, formatSig, importCanonicalCourse, type FhirDosage, type FhirR6DosageInstruction } from "../src";

describe("FULL6290763737 independent actions and condition fields", () => {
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
  function graphViews(fields: Field[], check: (preview: string, graph: release626347.CanonicalInstructionGraph) => void,
      sublingual = false) {
    const extension = [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), ...fields)];
    const row = { ...dose(), extension, ...(sublingual ? { route: { coding: [{
      system: "http://snomed.info/sct", code: "37839007", display: "Sublingual route"
    }] } } : {}) };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      check(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), graph);
      expect(input).toStrictEqual(before);
    }
  }

  it("FULL6302684421 I08 keeps a measured reference when its label changes the determiner", () => {
    const source = "15 minutes after the first dose";
    for (const label of ["after your first dose", "15 minutes after your first dose"]) {
      const time = group("argument", code("role", "time"), code("relation", "after"), str("text", source),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label));
      graphViews([call(time)], preview => {
        expect(preview).toContain("Call the clinic " + (label.startsWith("15") ? label : source));
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 I09 retains the dialysis restriction beyond a qualified Monday clock", () => {
    const source = "15 minutes before 08:00 on Mondays when you have dialysis";
    for (const label of ["08:00 on Mondays", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });

});
