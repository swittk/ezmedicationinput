import { describe, expect, it } from "vitest";
import { buildActionExtension } from "../src/instruction-graph-fhir";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse,
  projectCanonicalCourse, toDosageDetails, toFhirR5Dosages, nextDueDoses,
  calculateTotalUnits, hasUntranslatedText,
  type AdviceFrame, type CanonicalInstructionGraph, type FhirDosage,
  type FhirR6DosageInstruction, type FhirExtension
} from "../src/index";

import { setDosageCondition, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";

import * as ReleaseGraph627484 from "../src";
describe("FULL6280349120 selected guards, amount wording and companion coverage", () => {
  const api = ReleaseGraph627484;
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const graphs: Array<{
    id: string; finding: string; r5: FhirDosage; graph: CanonicalInstructionGraph;
    expected: { label?: string; action: string; direct: boolean; breakfast?: number; actionPhrase?: string };
  }> = [
    JSON.parse("{\"id\":\"I03-missing-measurement-text\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If low blood pressure, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":23,\"end\":38},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"low blood pressure\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"low blood pressure\"}}]},\"expected\":{\"label\":\"low blood pressure\",\"action\":\"call the clinic\",\"direct\":false}}"),
    JSON.parse("{\"id\":\"I03-direct-uncovered\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If low blood pressure, call the clinic\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If low blood pressure, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If low blood pressure, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":23,\"end\":38},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If low blood pressure\",\"span\":{\"start\":0,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"low blood pressure\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"low blood pressure\"}}]},\"expected\":{\"label\":\"low blood pressure\",\"action\":\"call the clinic\",\"direct\":true}}"),
    JSON.parse("{\"id\":\"I03-complete-comparison\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If sbp < 90 mmHg, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":18,\"end\":33},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If sbp < 90 mmHg\",\"span\":{\"start\":0,\"end\":16},\"condition\":{\"role\":\"condition\",\"text\":\"sbp < 90 mmHg\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"sbp < 90 mmHg\"}}]},\"expected\":{\"label\":\"sbp < 90 mmHg\",\"action\":\"call the clinic\",\"direct\":false}}"),
  ];
  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    const saved = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const r6 = api.projectCanonicalCourse(native).fhirNext;
    const adapter = api.getInstructionActionLocaleAdapter("en");
    const missingHook = fixture.finding === "I03";
    if (missingHook) api.registerInstructionActionLocaleAdapter({ ...adapter, renderConditionMeasurement: undefined });
    try {
      for (const input of [native, fresh([row]), fresh(r6)]) {
        const before = structuredClone(input);
        const member = api.importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(graph.sourceText).toBe(fixture.graph.sourceText);
        expect(graph.relations).toMatchObject(fixture.graph.relations!);
        const text = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const en = text.toLowerCase();
        expect(en.split(fixture.expected.action)).toHaveLength(2);
        if (missingHook) {
          expect(api.getInstructionActionLocaleAdapter("en").renderConditionMeasurement).toBeUndefined();
          expect(en).toContain(fixture.expected.label!.toLowerCase());
          expect(text).toContain("90 mmHg");
          expect(en.match(/sbp\s*<\s*90\s*mmhg/g)).toHaveLength(1);
          expect(en.match(/\b90\b/g)).toHaveLength(1);
          if (fixture.expected.direct) expect(en).toContain(fixture.graph.sourceText.toLowerCase());
        } else {
          expect(en).toContain(fixture.expected.actionPhrase!);
          expect(en.match(/before breakfast/g)).toHaveLength(fixture.expected.breakfast!);
          expect(en.match(/if dizzy before breakfast/g)).toHaveLength(1);
          if (fixture.expected.breakfast === 2) {
            expect(en).toContain(fixture.graph.sourceText.toLowerCase() + " (if dizzy before breakfast)");
          } else expect(en.match(/dizzy/g)).toHaveLength(1);
        }
        expect(input).toStrictEqual(before);
      }
    } finally {
      if (missingHook) api.registerInstructionActionLocaleAdapter(adapter);
    }
    expect(row).toStrictEqual(saved);
    expect(fixture).toStrictEqual(original);
  });
});
