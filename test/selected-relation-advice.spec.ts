import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming } from "../src/types";
import { resolveSelectedRelationAlternativeInstruction, type SelectedAdviceRelationAlternative } from "../src/advice";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";

const selected: SelectedAdviceRelationAlternative = {
  relations: [AdviceRelation.With, AdviceRelation.After],
  argument: { role: AdviceArgumentRole.Substance, text: "food", normalized: "food", conceptId: "food" },
  event: EventTiming.Meal,
  predicateSemanticClass: "administration",
  polarity: AdvicePolarity.Affirm
};

describe("selected relation-alternative advice lowering", () => {
  it.each([
    [AdviceRelation.With, AdviceRelation.After],
    [AdviceRelation.After, AdviceRelation.With]
  ])("codes the same complete unmeasured choice in order %s / %s", (first, second) => {
    const result = resolveSelectedRelationAlternativeInstruction({ ...selected, relations: [first, second] });
    // The relation and Substance prove meal timing; no oral action was selected.
    expect(result).toMatchObject({
      text: "With or after food", i18n: { th: "พร้อมหรือหลังอาหาร" },
      coding: { system: "http://snomed.info/sct", code: "311504000",
        i18n: { th: "พร้อมหรือหลังอาหาร" } },
      frames: []
    });
    const oral = resolveSelectedRelationAlternativeInstruction(
      { ...selected, relations: [first, second] }, getMedicationInstructionAction("take")!
    );
    expect(oral).toMatchObject({
      text: "Take with or after food",
      coding: { system: "http://snomed.info/sct", code: "311504000",
        i18n: { th: "รับประทานพร้อมหรือหลังอาหาร" } },
      frames: []
    });
  });

  it.each([
    { label: "single with", override: { relations: [AdviceRelation.With] } },
    { label: "duplicate with", override: { relations: [AdviceRelation.With, AdviceRelation.With] } },
    { label: "different relations", override: { relations: [AdviceRelation.Before, AdviceRelation.After] } },
    { label: "larger choice", override: { relations: [AdviceRelation.With, AdviceRelation.After, AdviceRelation.Before] } },
    { label: "different substance", override: { argument: { ...selected.argument, conceptId: "milk", text: "milk" } } },
    { label: "qualified meal", override: { argument: { ...selected.argument, role: AdviceArgumentRole.MealState, conceptId: "light_meal" } } },
    { label: "provider concept", override: { argument: { ...selected.argument, conceptId: "clinic-meal" } } },
    { label: "specific breakfast", override: { event: EventTiming.Breakfast } },
    { label: "negative instruction", override: { polarity: AdvicePolarity.Negate } },
    { label: "avoidance action", override: { predicateSemanticClass: "avoidance" } },
    { label: "authored modality", override: { modality: AdviceModality.May } }
  ])("does not widen or erase $label", ({ override }) => {
    expect(resolveSelectedRelationAlternativeInstruction({ ...selected, ...override })).toBeUndefined();
  });

  it("retains a configured action instead of replacing it with stock wording", () => {
    const stock = getMedicationInstructionAction("take")!;
    expect(resolveSelectedRelationAlternativeInstruction(selected, stock)?.coding?.code).toBe("311504000");
    expect(resolveSelectedRelationAlternativeInstruction(selected, { ...stock, display: "Clinic action" })).toBeUndefined();
  });
});
