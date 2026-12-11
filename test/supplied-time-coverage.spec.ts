import { describe, it, expect } from "vitest";
import * as release626347 from "../src";
import { FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, type FhirDosage, type FhirR6DosageInstruction } from "../src";

describe("supplied time wording on independent calls", () => {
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
  function check(label: string, guardTime: boolean, locale: "th" | "en", expected: string,
    direction: "before" | "after" = "after") {
    const source = `20 minutes ${direction} the first dose`;
    const time = [code("role", "time"), code("relation", direction), str("text", source),
      group("quantity", { url: "value", valueDecimal: 20 }, str("unit", "min")), translation(label)];
    const fields = guardTime ? [call(), guard(group("condition", code("role", "condition"),
      str("text", "dizziness"), translation("dizziness")), group("conditionTiming", ...time))]
      : [call(group("argument", ...time))];
    const row = {
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
        code("sourceLocale", "en"), ...fields)]
    };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      if (guardTime) expect(graph.relations).toMatchObject([
        { kind: "if", toActionIndex: 0, condition: { text: "dizziness" } }
      ]);
      const selected = guardTime ? graph.relations![0].conditionTiming : graph.actions[0].args[1];
      expect(selected).toMatchObject({
        role: "time", relation: direction, text: source, quantity: { value: 20, unit: "min" }, i18n: { en: label }
      });
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(preview.split(expected)).toHaveLength(2);
      expect(preview.split("20 minutes")).toHaveLength(2);
      expect(preview).not.toContain(direction === "after" ? "before" : "after");
      if (guardTime) expect(preview).toContain("dizziness");
      if (locale === "th") expect(hasUntranslatedText(input, locale)).toBe(true);
      expect(input).toEqual(before);
    }
  }

  it("keeps a sole source-language qualifier when the guard timing has no requested translation", () => {
    check("after your first dose when required", true, "th", "20 minutes after your first dose when required");
    check("20 minutes after your first dose with food", true, "th", "20 minutes after your first dose with food");
  });

  it("retains the measured direction when the same reference has an opposite translation", () => {
    check("before your first dose", false, "en", "20 minutes after the first dose");
    check("20 minutes before your first dose", true, "en", "20 minutes after the first dose");
  });

  it("keeps a complete measured Before reference on both an action and its guard", () => {
    check("after your first dose", false, "en", "20 minutes before the first dose", "before");
    check("20 minutes after your first dose", true, "en", "20 minutes before the first dose", "before");
    check("after your first dose", true, "th", "20 minutes before the first dose", "before");
  });
});
