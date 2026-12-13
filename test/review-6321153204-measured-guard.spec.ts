import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, formatSig, importCanonicalCourse,
  projectCanonicalCourse, realizeInstructionGraph, type CanonicalInstructionGraph
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { attachInstructionGraphPrimaryConditions, type InstructionGraphPrimaryCondition } from "../src/instruction-graph";

const role = AdviceArgumentRole.Condition as const;
const pressure = { kind: "measurement", name: "SBP", operation: "lt", value: 90,
  unit: "mmHg", text: "SBP < 90 mmHg" } as const;

function call(aspect?: "persists" | "worsens", th?: string) {
  const graph: CanonicalInstructionGraph = {
    sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
      sourceText: "", args: [], span: { start: 0, end: 0 }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
      condition: { role, text: pressure.text, measurement: pressure, aspect, ...(th ? { i18n: { th } } : {}) } }]
  };
  const rows = [{ extension: [buildInstructionGraphExtension(graph)!] }];
  const course = importCanonicalCourse(rows);
  const projected = projectCanonicalCourse(course, { locale: "th" });
  return [rows, course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
}

describe("Measured conditions on selected graph actions", () => {
  it.each([undefined, "SBP < 90 mmHg", "ยังSBP < 90 mmHg"])("retains persistence once with Thai wording %s", th => {
    for (const input of call("persists", th)) {
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toMatch(/ยัง\s*SBP < 90 mmHg/iu);
      expect(thai.match(/ยัง/gu)).toHaveLength(1);
      expect(thai.match(/90/gu)).toHaveLength(1);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english.match(/persists/giu)).toHaveLength(1);
      expect(english.match(/SBP < 90 mmHg/giu)).toHaveLength(1);
    }
  });

  it("keeps deterioration distinct from persistence and a single measurement", () => {
    for (const aspect of [undefined, "worsens"] as const) for (const input of call(aspect)) {
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english.match(/SBP < 90 mmHg/giu)).toHaveLength(1);
      expect(english.includes("worsens")).toBe(aspect === "worsens");
      expect(english).not.toContain("persists");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.includes("มากขึ้น")).toBe(aspect === "worsens");
      expect(thai).not.toContain("ยัง");
    }
  });

  it.each([90, 80])("omits only a matching textless comparison on the rendered primary, cutoff %i", value => {
    const coding = { system: "http://snomed.info/sct", code: "738991002", display: "Apply" };
    const text = "SBP < " + value + " mmHg";
    const graph: CanonicalInstructionGraph = {
      sourceLocale: "en", sourceText: "Apply 1 g", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", codings: [coding] },
        span: { start: 0, end: 9 }, sourceText: "Apply 1 g",
        args: [{ role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { role, text, measurement: { ...pressure, text, value } } }]
    };
    const primaryConditions: InstructionGraphPrimaryCondition[] = [];
    realizeInstructionGraph(graph, "en", {
      omitRenderedAction: graph.actions[0],
      omitCanonicalAdministration: {
        kind: "administration", rawText: "Apply 1 g", raw: { text: "Apply 1 g", start: 0, end: 9 },
        evidence: [], leftovers: [], confidence: 1, clinicalAdjuncts: { condition: pressure }
      },
      primaryConditions
    });
    const label = attachInstructionGraphPrimaryConditions("Apply 1 g only if SBP < 90 mmHg.", primaryConditions, "en", true);
    expect(primaryConditions).toHaveLength(value === 90 ? 0 : 1);
    expect(label.match(/90 mmHg/gu)).toHaveLength(1);
    expect(label.includes("80 mmHg")).toBe(value === 80);
  });
});
