import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, formatSig, importCanonicalCourse, parseSig } from "../src/index";

describe("complete negative manner instructions", () => {
  it.each([
    {
      source: "Do not swallow 1 tablet slowly with water",
      action: "swallow",
      en: "Do not swallow 1 tablet slowly with water.",
      th: "ห้ามกลืน 1 เม็ดช้าๆร่วมกับน้ำ."
    },
    {
      source: "Dissolve 2 tablets in water then do not drink slowly",
      action: "drink",
      en: "Dissolve 2 tablets in water. Then do not drink slowly.",
      th: "ละลาย2 เม็ดในน้ำ. จากนั้นห้ามดื่มช้าๆ."
    }
  ])("retains the warning and its qualified action: $source", fixture => {
    const parsed = parseSig(fixture.source);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th);
      const course = importCanonicalCourse(input);
      const actions = [];
      for (const stage of course.stages) for (const administration of stage.administrations)
        for (const action of administration.syntax?.instructionGraph?.actions ?? [])
          if (action.predicate.lemma === fixture.action) actions.push(action);
      expect(actions).toHaveLength(1);
      const action = actions[0];
      expect(action.polarity).toBe(AdvicePolarity.Negate);
      expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Manner, conceptId: "slowly",
        coding: expect.objectContaining({ code: "419443000" })
      }));
      if (fixture.action === "swallow") {
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
        }));
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Substance, conceptId: "water", relation: AdviceRelation.With
        }));
      }
    }
  });
});
