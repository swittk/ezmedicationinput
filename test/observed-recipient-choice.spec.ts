import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

it("keeps an earlier meal phrase available when the rinse selects a material before alternative sites", () => {
  const source = "Pour 2 mL into the palm, rinse after meals with water, apply to the wound or apply to the scalp";
  const original = getInstructionActionLocaleAdapter("en");
  const observations: string[] = [];
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(text, frame, modality) {
      if (frame.predicate.lemma === "rinse") observations.push(source.slice(frame.span.start, frame.span.end));
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const result = parseSig(source, { locale: "en" });
    // The unrestricted grammar offers the provider 49 local material
    // readings, including 11 from heads already carrying the meal.
    expect(observations).toEqual(Array(49).fill("with water"));
    const [prep, wound, scalp] = result.meta.canonical.course!.stages[0].administrations;
    expect(prep.choice).toBeUndefined();
    expect(wound.choice?.groupId).toBeTruthy();
    expect(wound.choice?.groupId).toBe(scalp.choice?.groupId);
    expect(wound.choice?.branchId).not.toBe(scalp.choice?.branchId);
    expect(wound.syntax?.rawText).toBe("rinse after meals with water, apply to the wound");
    expect(scalp.syntax?.rawText).toBe("apply to the scalp");
    const amount = { doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] };
    expect(toFhirR5Dosages(result.fhir, result.course)).toMatchObject([
      amount, { site: { text: "wound" } }, { site: { text: "scalp" } }
    ]);
    expect(result.fhirNext.step?.[0].component).toMatchObject([
      amount, { site: { concept: { text: "wound" } } }, { site: { concept: { text: "scalp" } } }
    ]);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
