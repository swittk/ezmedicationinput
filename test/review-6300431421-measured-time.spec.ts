import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, formatSig, importCanonicalCourse,
  type FhirDosage, type FhirExtension, type FhirR6DosageInstruction
} from "../src";

describe("FULL6300431421", () => {
  const str = (url: string, valueString: string): FhirExtension => ({ url, valueString });
  const code = (url: string, valueCode: string): FhirExtension => ({ url, valueCode });
  const group = (url: string, ...extension: FhirExtension[]): FhirExtension => ({ url, extension });
  const label = (text: string) => group("translation", code("locale", "en"), str("text", text));

  function checkCall(relation: AdviceRelation, minutes: number, source: string, wording: string,
    expected: string, normalized?: string, condition?: string) {
    const time = [code("role", "time"), code("relation", relation), str("text", source),
      ...(normalized ? [str("normalized", normalized)] : []),
      group("quantity", { url: "value", valueDecimal: minutes }, str("unit", "min")), label(wording)];
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"), group("argument", code("role", "object"), str("text", "the clinic")),
      ...(condition ? [] : [group("argument", ...time)]));
    const guard = condition ? [group("graphRelation", code("kind", "if"), { url: "toActionIndex", valueInteger: 0 },
      group("condition", code("role", "condition"), str("text", "dizziness"), label(condition)),
      group("conditionTiming", ...time))] : [];
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [group(MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, code("sourceLocale", "en"), action, ...guard)] };
    const views: [FhirDosage[], FhirR6DosageInstruction] = [[row], JSON.parse(JSON.stringify({ step: [{ component: [row] }] }))];
    for (const input of views) {
      const before = structuredClone(input);
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      const selected = condition ? graph.relations![0].conditionTiming : graph.actions[0].args[1];
      expect(selected).toMatchObject({ role: AdviceArgumentRole.Time, text: source, relation,
        quantity: { value: minutes, unit: "min" }, i18n: { en: wording } });
      expect(selected?.normalized).toBe(normalized);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Call the clinic " + (condition ? "if dizziness " : "") + expected + ".");
      expect(en.split(minutes + " minutes")).toHaveLength(2);
      expect(input).toStrictEqual(before);
    }
  }

  it("I08 retains the delay when the label names only the first dose", () => {
    const source = "30 minutes after the first dose";
    checkCall(AdviceRelation.After, 30, source, "after the first dose", source);
    const complete = "30 minutes after your initial dose";
    checkCall(AdviceRelation.After, 30, source, complete, complete);
    checkCall(AdviceRelation.After, 30, "30 minutes", "30 minutes", "after 30 minutes");
  });

  it("I09 keeps dialysis days with the measured breakfast offset on actions and conditions", () => {
    const anchor = "breakfast on dialysis days", full = "15 minutes before " + anchor;
    checkCall(AdviceRelation.Before, 15, anchor, "breakfast", full, "CM");
    for (const condition of ["dizziness 15 minutes before breakfast", "dizziness " + full])
      checkCall(AdviceRelation.Before, 15, anchor, "breakfast", full, "CM", condition);
    const complete = "15 minutes before breakfast on treatment days";
    checkCall(AdviceRelation.Before, 15, anchor, complete, complete, "CM");
    checkCall(AdviceRelation.Before, 15, "breakfast", "breakfast", "15 minutes before breakfast", "CM");
  });
});
