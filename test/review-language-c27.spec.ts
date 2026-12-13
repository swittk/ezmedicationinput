import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, buildInstructionGraphExtension, formatSig,
  hasUntranslatedText, importCanonicalCourse, parseSig, projectCanonicalCourse, withPrimitiveTranslation,
  type CanonicalInstructionGraph
} from "../src/index";
import { lexInput } from "../src/lexer/lex";

describe("C27 language", () => {
  const parent = "dizziness or nausea";
  const thai = "วิงเวียนหรือรู้สึกคลื่นไส้";
  function call(edge?: string, translated = true) {
    const role = AdviceArgumentRole.Condition;
    const system = "http://snomed.info/sct";
    const graph: CanonicalInstructionGraph = {
      sourceLocale: "en", sourceText: "Call " + (edge ?? "if " + parent),
      actions: [{ force: AdviceForce.Instruction, sourceText: "Call", span: { start: 0, end: 4 },
        predicate: { lemma: "call", semanticClass: "communication", display: "Call" }, args: [] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: edge, condition: {
        operator: "any", text: parent, operands: [
          { role, text: "dizziness", coding: { system, code: "404640003" }, i18n: { th: "เวียนศีรษะ" } },
          { role, text: "nausea", coding: { system, code: "422587007" }, i18n: { th: "คลื่นไส้" } }
        ],
        sourceExtensions: translated ? [{ url: "text", valueString: parent,
          _valueString: withPrimitiveTranslation(undefined, "th", thai) }] : undefined
      } }]
    };
    const rows = [{ extension: [buildInstructionGraphExtension(graph)!] }];
    const course = importCanonicalCourse(rows);
    const wire = projectCanonicalCourse(course);
    return [rows, course, wire.fhir, wire.fhirNext];
  }

  it("prefers supplied wording for an entire typed alternative condition", () => {
    for (const edge of ["if " + parent, undefined]) for (const row of call(edge)) {
      const th = formatSig(row, "long", { locale: "th" });
      expect(th).toContain(thai);
      expect(th).not.toContain("เวียนศีรษะ หรือ คลื่นไส้");
      expect(formatSig(row, "long", { locale: "en" })).toMatch(/dizziness or nausea/i);
      expect(hasUntranslatedText(row, "th")).toBe(false);
    }
  });

  it("keeps a separate clinical restriction and allows untranslated parents to use their leaves", () => {
    for (const row of call("if " + parent + " after dialysis")) {
      const text = formatSig(row, "long", { locale: "th" });
      expect(text).toContain("after dialysis");
      expect(text).not.toContain(thai);
      expect(hasUntranslatedText(row, "th")).toBe(true);
    }
    // A span-free edge with no supplied translation keeps its original wording.
    for (const row of call("if " + parent, false))
      expect(formatSig(row, "long", { locale: "th" })).toContain("if " + parent);
    for (const row of call(undefined, false))
      expect(formatSig(row, "long", { locale: "th" })).toMatch(/เวียนศีรษะ\s*หรือ\s*คลื่นไส้/u);
  });

  it("keeps the authored clock operands and positions across Thai slash suffixes", () => {
    for (const source of [
      "รับประทาน 1 เม็ด เวลา 8 น./12 น./20 น.",
      "รับประทาน 1 เม็ด เวลา ๘.๐๐ น./12 น./๒๐:๐๐ น."
    ]) {
      const tokens = lexInput(source);
      for (const clock of source.includes("๘") ? ["๘.๐๐", "12", "๒๐:๐๐"] : ["8", "12", "20"]) {
        const start = source.indexOf(clock);
        expect(tokens.some(t => t.sourceStart === start && t.sourceEnd === start + clock.length)).toBe(true);
      }
      const course = importCanonicalCourse(parseSig(source));
      expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks)
        .toEqual(["08:00:00", "12:00:00", "20:00:00"]);
    }
  });
});
