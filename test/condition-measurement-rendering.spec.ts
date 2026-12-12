import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, buildInstructionGraphExtension,
  formatSig, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  type CanonicalInstructionGraph, type FhirDosage
} from "../src";

it("renders the retained blood pressure comparison once on a negative instruction", () => {
  const graph: CanonicalInstructionGraph = {
    sourceText: "", sourceLocale: "en",
    actions: [{
      predicate: { lemma: "drive", semanticClass: "activity", display: "Drive" },
      polarity: AdvicePolarity.Negate, force: AdviceForce.Instruction, args: [],
      span: { start: 0, end: 0 }, sourceText: ""
    }],
    relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "If blood pressure is low",
      condition: {
        role: AdviceArgumentRole.Condition, text: "SBP",
        measurement: { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" }
      }
    }]
  };
  const dose: FhirDosage = {
    extension: [buildInstructionGraphExtension(graph)!],
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  };
  const stock = getInstructionActionLocaleAdapter("th");
  let calls = 0;
  try {
    registerInstructionActionLocaleAdapter({ ...stock, renderConditionMeasurement() {
      calls++;
      return "ความดันตัวบนต่ำกว่า 90 มม.ปรอท";
    } });
    const label = formatSig([dose], "long", { locale: "th", realizationMode: "normalized" });
    expect(label).toContain("ความดันตัวบนต่ำกว่า 90 มม.ปรอท");
    expect(calls).toBe(1);
  } finally {
    registerInstructionActionLocaleAdapter(stock);
  }
});
