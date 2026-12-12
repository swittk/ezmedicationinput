import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  compareDosages, formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse,
  toFhirR5Dosages, withPrimitiveTranslation,
  type CanonicalInstructionCondition, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

const role = AdviceArgumentRole.Condition;
const system = "http://snomed.info/sct";
const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
const body = "dizziness or nausea";
const qualified = body + " after dialysis";
const trigger = (text?: string): CanonicalInstructionCondition => ({
  operator: "any", text, operands: [
    { role, text: "dizziness", coding: { system, code: "404640003" }, i18n: { th: "เวียนศีรษะ" } },
    { role, text: "nausea", coding: { system, code: "422587007" }, i18n: { th: "คลื่นไส้" } }
  ]
});
const daily: FhirDosage = {
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
};

function call(condition: CanonicalInstructionCondition, text?: string, dose: FhirDosage = daily): FhirDosage[] {
  const graph: CanonicalInstructionGraph = {
    sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
      args: [], span: { start: 0, end: 0 }, sourceText: ""
    }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text, condition }]
  };
  return [{ ...fresh(dose), extension: [buildInstructionGraphExtension(graph)!] }];
}

function views(input: FhirDosage[]) {
  const before = structuredClone(input);
  const course = importCanonicalCourse(input);
  const { fhir, fhirNext } = projectCanonicalCourse(course);
  expect(input).toStrictEqual(before);
  return [fresh(input), fresh(course), fresh(fhir), fresh(fhirNext), fresh(toFhirR5Dosages(fhirNext))];
}

it("compares the independent qualification in both directions without treating a bare list as new content", () => {
  for (const [left, right, expected] of [
    [qualified, undefined, "different"], [qualified, body, "different"],
    [qualified, body + " while standing", "different"], ["dizziness while standing or nausea", body, "different"],
    [qualified, qualified, "equivalent"], [body, undefined, "equivalent"]
  ] as const) {
    const a = call(trigger(left)), b = call(trigger(right)), before = structuredClone([a, b]);
    expect(compareDosages(a, b).status).toBe(expected);
    expect(compareDosages(b, a).status).toBe(expected);
    expect([a, b]).toStrictEqual(before);
  }
});

it("keeps the Call conditional on both alternatives and the dialysis qualifier exactly once", () => {
  for (const dose of [daily, {}]) {
    for (const label of [undefined, "If " + body, "if " + qualified]) {
      for (const value of views(call(trigger(qualified), label, dose))) {
        for (const locale of ["en", "th"]) {
          const preview = formatSig(value, "long", { locale, realizationMode: "normalized" });
          expect(preview).toMatch(locale === "en"
            ? /\bcall if dizziness or nausea after dialysis/iu
            : /โทรติดต่อ\s*(?:ถ้า|if)\s*dizziness or nausea after dialysis/iu);
          expect(preview.match(/after dialysis/giu)).toHaveLength(1);
          expect(hasUntranslatedText(value, locale)).toBe(locale === "th");
        }
      }
    }
    for (const value of views(call(trigger(body), undefined, dose))) {
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/โทรติดต่อถ้าเวียนศีรษะ\s*หรือ\s*คลื่นไส้/u);
      expect(hasUntranslatedText(value, "th")).toBe(false);
    }
  }
});

it("retains distinct authored qualifications on the relation and the compound", () => {
  const source = call(trigger(body + " while standing"), "If " + qualified);
  for (const value of views(source)) for (const locale of ["en", "th"]) {
    const preview = formatSig(value, "long", { locale, realizationMode: "normalized" });
    expect(preview).toContain("If " + qualified);
    expect(preview).toContain(body + " while standing");
  }
});

it("matches a direct finding by its registered meaning even when a broader trigger uses the same code", () => {
  for (const [guard, display, expected] of [
    ["itching", "Wound itching", "if wound itching"], ["wound itch", "Wound itching", ""],
    ["itching", "Wound itching after dialysis", "if wound itching after dialysis"],
    ["wound itch", "Itching", "if itching"]
  ] as const) {
    const source = "If " + guard + ", call the clinic", start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = {
      sourceLocale: "en", sourceText: source, actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }],
        span: { start, end: source.length }, sourceText: source.slice(start)
      }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: start - 2 },
        condition: { role, text: "", coding: { system, code: "418363000", display } } }]
    };
    const row: FhirDosage = {
      doseAndRate: daily.doseAndRate, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{ text: source, _text: withPrimitiveTranslation(undefined, "en", source) }]
    };
    for (const value of views([row])) {
      const preview = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain(source);
      expect(preview.match(/call the clinic/giu)).toHaveLength(1);
      if (expected) expect(preview).toContain("(" + expected + ")");
      else expect(preview).not.toMatch(/wound itching/iu);
    }
  }
});

it("omits a second Boolean measurement only for both complete comparisons under their actual operator", () => {
  const measured = (name: string, value: number, unit: string): CanonicalInstructionCondition => ({
    role, text: name, measurement: { kind: "measurement", name, operation: "lt", value, unit,
      text: name + " < " + value + " " + unit }
  });
  for (const [source, operator, covered] of [
    ["SBP < 90 mmHg OR pulse < 50 bpm", "any", true], ["SBP < 90 mmHg Or pulse < 50 bpm", "any", true],
    ["SBP < 90 mmHg AND pulse < 50 bpm", "all", true], ["SBP < 90 mmHg AND pulse < 50 bpm", "any", false],
    ["low pressure or low pulse", "any", false], ["SBP < 99 mmHg OR pulse < 50 bpm", "any", false],
    ["SBP < 90 OR pulse < 50 bpm", "any", false]
  ] as const) {
    const rows = call({ operator, operands: [measured("SBP", 90, "mmHg"), measured("pulse", 50, "bpm")] },
      "If " + source, { doseAndRate: daily.doseAndRate });
    for (const value of views(rows)) {
      const preview = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain("If " + source);
      if (covered) expect(preview.match(/pulse < 50 bpm/giu)).toHaveLength(1);
      else expect(preview).toContain("SBP < 90 mmHg or pulse < 50 bpm");
    }
  }
});
