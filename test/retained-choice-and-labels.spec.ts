import { describe, expect, it } from "vitest";

import {
  AdviceForce, buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse,
  toFhirR5Dosages, withPrimitiveTranslation, type CanonicalInstructionGraph
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
describe("Detached role and method wording", () => {
  const fmt = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  const one = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  it("keeps a loading-dose qualifier on either of two equivalent role codings", () => {
    const standard = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered") };
    const local = { system: "urn:clinic:roles", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered for the loading dose only") };
    for (const coding of [[standard, local], [local, standard], [standard]]) {
      const row = { step: [{ component: [{ doseAndRate: [{ type: { coding }, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [row, fresh(importCanonicalCourse(row)), fresh(toFhirR5Dosages(row))]) {
        const text = fmt(input, "en-GB");
        expect(text).toContain("25 mL/h");
        expect(text.match(/for the loading dose only/giu) ?? []).toHaveLength(coding.length - 1);
      }
    }
  });

  it("does not assign the language of Take to independent method wording", () => {
    const sourceText = "Take 1 tablet";
    const graph = { sourceText, sourceLocale: "en", actions: [{
      predicate: { lemma: "take", display: "Take", semanticClass: "administer" },
      force: AdviceForce.Instruction, args: [], sourceText, span: { start: 0, end: sourceText.length }
    }], relations: [] } as CanonicalInstructionGraph;
    const text = "ป้ายด้วยไม้พันสำลี";
    const row = { ...one, extension: [buildInstructionGraphExtension(graph)!], method: { text } };
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      expect(fmt(input, "en")).toContain(text);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
  });
});
