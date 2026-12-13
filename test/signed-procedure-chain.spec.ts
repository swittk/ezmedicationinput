import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("measured procedural transfers with a closing warning", () => {
  it.each([
    {
      source: "Shake bottle before use; pour 2 mL into the palm; clean the wound; then rinse with clean water; use in the evening. Do not swallow.",
      value: 2, site: "the wound", anchors: ["EVE"], warning: "swallow", thai: "ห้ามกลืน"
    },
    {
      source: "Shake bottle before use; pour product 3 mL into the palm; clean external intimate area; then rinse with clean water; use in the morning in the evening. Do not rinse",
      value: 3, site: "external intimate area", anchors: ["MORN", "EVE"], warning: "rinse", thai: "ห้ามล้าง"
    }
  ])("keeps the scheduled Use independent of the final prohibition against $warning", ({
    source, value, site, anchors, warning, thai
  }) => {
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
      const member = stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value, unit: "mL" } }]);
      expect(member.schedule?.recurrence?.anchors).toEqual(anchors);
      expect(member.target).toBeUndefined();
      const graph = member.syntax!.instructionGraph!, owner = graph.primaryOwnership!.dose!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "clean", "rinse", warning]);
      expect(owner).toMatchObject({ actionIndex: 1, preparation: "amount" });
      const pour = graph.actions[owner.actionIndex];
      expect(pour.args[owner.argumentIndex].quantity).toMatchObject({ value, unit: "mL" });
      expect(pour.args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
      expect(graph.actions[2].args).toMatchObject([{ role: "site", text: site }]);
      expect(graph.actions[3].args).toMatchObject([{ role: "substance", text: "clean water" }]);
      expect(graph.actions[4]).toMatchObject({ force: "warning", polarity: "negate", args: [] });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Do not " + warning);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
    }
  });
});
