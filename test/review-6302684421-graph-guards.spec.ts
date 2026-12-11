import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  formatSig, importCanonicalCourse, projectCanonicalCourse,
  type CanonicalInstructionGraph, type FhirDosage
} from "../src";

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const translation = (locale: string, text: string) => ({
  extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: locale }, { url: "content", valueString: text }] }]
});
const doseRow = (graph?: CanonicalInstructionGraph): FhirDosage => ({
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  ...(graph ? { extension: [buildInstructionGraphExtension(graph)!] } : {})
});
describe("FULL6302684421 independent warning and direct wording", () => {
  function callGraph(sourceText: string): CanonicalInstructionGraph {
    const start = sourceText.indexOf("call");
    return { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, sourceText: sourceText.slice(start), span: { start, end: sourceText.length },
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
    }] };
  }

  function checkCall(row: FhirDosage, locale: string, check: (preview: string) => void) {
    const source = copy([row]), before = structuredClone(source);
    const native = importCanonicalCourse(source);
    for (const input of [native, copy(source), copy(projectCanonicalCourse(native).fhirNext)]) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
      check(formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(saved);
    }
    expect(source).toStrictEqual(before);
  }

  function driveGraph(inline: string, edge: string | undefined, timed: boolean): CanonicalInstructionGraph {
    const sourceText = "Do not drive if dizzy" + (timed ? " after breakfast" : "");
    const finding = { role: AdviceArgumentRole.Condition, text: "dizzy" };
    return { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: "Do not drive", span: { start: 0, end: 12 },
      args: [{ ...finding, relation: AdviceRelation.If, i18n: { th: inline } }]
    }], relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy", span: { start: 13, end: 21 },
      condition: { ...finding, ...(edge ? { i18n: { th: edge } } : {}) },
      ...(timed ? { conditionTiming: { role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
        text: "breakfast", normalized: "CM", span: { start: 28, end: sourceText.length } } } : {})
    }] };
  }

  it("FULL6302684421 I10 retains the more specific standing qualification on matching warning fields", () => {
    for (const [inline, edge] of [
      ["เวียนศีรษะ", "เวียนศีรษะขณะยืน"],
      ["เวียนศีรษะขณะยืน", "เวียนศีรษะ"],
      ["เวียนศีรษะขณะยืน", undefined]
    ] as const) {
      checkCall(doseRow(driveGraph(inline, edge, false)), "th", preview => {
        expect(preview).toContain("ห้ามขับรถถ้าเวียนศีรษะขณะยืน");
        expect(preview.match(/เวียนศีรษะ/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 B06 counts the breakfast time in the emitted predicate once", () => {
    for (const phrase of ["เวียนศีรษะหลังอาหารเช้า", "เวียนศีรษะ"]) {
      checkCall(doseRow(driveGraph(phrase, undefined, true)), "th", preview => {
        expect(preview).toContain("ห้ามขับรถถ้าเวียนศีรษะหลังอาหารเช้า");
        expect(preview.match(/อาหารเช้า/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 I11 keeps a translation-only dizziness trigger on a direct call exactly once", () => {
    const source = "If dizzy, call the clinic";
    for (const selected of ["โทรหาคลินิก", "ถ้าเวียนศีรษะ โทรหาคลินิก", "โทรหาคลินิกถ้าเวียนศีรษะ"]) {
      const graph = callGraph(source);
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: 8 },
        condition: { role: AdviceArgumentRole.Condition, text: "", i18n: { th: "เวียนศีรษะ" } } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("th", selected) }];
      checkCall(row, "en", preview => {
        expect(preview).toContain(source);
        expect(preview.match(/dizzy/giu)).toHaveLength(1);
      });
      checkCall(row, "th", preview => {
        expect(preview).toContain(selected);
        expect(preview.match(/โทรหาคลินิก/gu)).toHaveLength(1);
        expect(preview.match(/ถ้าเวียนศีรษะ/gu)).toHaveLength(1);
      });
    }
  });

});
