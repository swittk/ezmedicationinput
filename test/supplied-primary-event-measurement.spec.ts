import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming,
  formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse, projectCanonicalCourse,
  registerInstructionActionLocaleAdapter, type FhirDosage
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

function waking(amount: { value: number, unit: string }, offset?: number, relation = AdviceRelation.After) {
  const measure = amount.unit === "min" ? "30 minutes" : "0.5 hours";
  const source = "Take 1 tablet " + measure + " " + relation + " waking";
  const row: FhirDosage = {
    method: { text: "Take" },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { when: [EventTiming.Wake], offset } },
    extension: [buildInstructionGraphExtension({
      sourceLocale: "en", sourceText: source,
      primaryAdministrationSpan: { start: 0, end: 4 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        sourceText: source, span: { start: 0, end: source.length },
        args: [
          { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
          { role: AdviceArgumentRole.Time, text: "waking", normalized: EventTiming.Wake, relation, quantity: amount }
        ]
      }]
    })!]
  };
  const course = importCanonicalCourse([row]);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [course, fresh(row), fresh([row]), fresh(projectCanonicalCourse(course).fhirNext)];
}

describe("measured waking event on a supplied primary", () => {
  for (const [scope, minutes, offset] of [
    ["the graph alone measures the delay", 30, undefined],
    ["the schedule measures the same delay", 30, 30],
    ["the delay is expressed in equivalent units", 0.5, 30]
  ] as const) {
    it("keeps the full delay once when " + scope, () => {
      for (const input of waking({ value: minutes, unit: minutes === 30 ? "min" : "h" }, offset)) {
        const clause = importCanonicalCourse(input).stages[0].administrations[0];
        const time = clause.syntax?.instructionGraph?.actions[0].args[1];
        expect(time).toMatchObject({ normalized: EventTiming.Wake, relation: AdviceRelation.After,
          quantity: { value: minutes, unit: minutes === 30 ? "min" : "h" } });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(minutes === 30 ? "Take 1 tablet 30 minutes after waking." : "Take 1 tablet 0.5 hours after waking.");
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai.match(/หลังตื่นนอน/g)).toHaveLength(1);
        expect(thai.match(minutes === 30 ? /30 นาที/g : /0[.]5 ชั่วโมง/g)).toHaveLength(1);
      }
    });
  }

  it("keeps an independent provider phrase alongside the actual schedule", () => {
    const original = getInstructionActionLocaleAdapter("en");
    const inputs = waking({ value: 30, unit: "min" }, 30);
    let calls = 0;
    try {
      registerInstructionActionLocaleAdapter({ ...original, directTime() { calls++; return "according to care plan"; } });
      for (const input of inputs) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet according to care plan 30 minutes after waking.");
      }
      expect(calls).toBe(inputs.length);
    } finally { registerInstructionActionLocaleAdapter(original); }
  });

  it("retains independent measurements and opposing directions", () => {
    for (const input of waking({ value: 30, unit: "min" }, 10)) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("30 minutes after waking");
      expect(text).toContain("10 minutes after waking");
    }
    for (const input of waking({ value: 30, unit: "min" }, 30, AdviceRelation.Before)) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("30 minutes before waking");
      expect(text).toContain("30 minutes after waking");
    }
  });
});
