import { describe, expect, it } from "vitest";
import {
  getAdviceLocaleAdapter, getInstructionActionLocaleAdapter, parseSig,
  registerAdviceLocaleAdapter, registerInstructionActionLocaleAdapter
} from "../src/index";

describe("Registered wording on a bound accompaniment", () => {
  function checkApply(text: string) {
    const parsed = parseSig("Apply to the wound with gauze two times daily.", { locale: "en" });
    expect(parsed.meta.canonical.clauses[0].additionalInstructions).toMatchObject([{
      text, frames: [{ predicate: { lemma: "apply" },
        args: [{ role: "object", relation: "with", text: "gauze" }] }]
    }]);
    const dosage = {
      method: { text: "Apply" },
      route: { coding: [{ code: "6064005" }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: "d" } },
      additionalInstruction: [{ text }]
    };
    expect(parsed.fhir).toMatchObject([dosage]);
    expect(parsed.fhirNext.step[0].component).toMatchObject([dosage]);
    expect(parsed.longText).toBe(`Apply the medication twice daily to the wound. ${text}.`);
  }

  it("uses the bound Apply when an action adapter forwards the provisional wording", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({ ...stock, applyPositiveModality(text, frame, modality) {
      return stock.applyPositiveModality(text, frame, modality);
    } });
    try { checkApply("Apply with gauze"); }
    finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it("uses the bound Apply when the advice provider returns the same stock text", () => {
    const stock = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...stock, finalize() { return "Take with gauze"; } });
    try { checkApply("Apply with gauze"); }
    finally { registerAdviceLocaleAdapter(stock); }
  });

  it("retains distinct action wording", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({ ...stock, applyPositiveModality() {
      return "Apply using the clinic dressing";
    } });
    try { checkApply("Apply using the clinic dressing"); }
    finally { registerInstructionActionLocaleAdapter(stock); }
  });

  it("retains distinct advice wording", () => {
    const stock = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...stock, finalize() { return "Apply with clinic gauze"; } });
    try { checkApply("Apply with clinic gauze"); }
    finally { registerAdviceLocaleAdapter(stock); }
  });

  it("keeps a shared tablet amount off the advice when the provider forwards it", () => {
    const stock = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...stock, finalize(text) { return stock.finalize(text); } });
    try {
      const parsed = parseSig("Take 1 tablet without milk.", { locale: "en" });
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.fhir[0].additionalInstruction).toMatchObject([{ text: "Take without milk" }]);
      expect(parsed.longText).toBe("Take 1 tablet orally. Take without milk.");
    } finally { registerAdviceLocaleAdapter(stock); }
  });
});
