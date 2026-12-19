import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-locale-providers";
import { AdviceArgumentRole, AdvicePolarity } from "../src/types";

it("keeps Rinse, its qualified Material and the separate prohibition under a registered qualifier", () => {
  const source = "Rinse with warm water before use. Do not swallow";
  const original = getInstructionActionLocaleAdapter("en");
  const qualifier = {
    ...original.materialQualifier!,
    compose(head: string, modifier: string): string {
      return original.materialQualifier!.compose(head, modifier);
    }
  };
  try {
    registerInstructionActionLocaleAdapter({ ...original, materialQualifier: qualifier });
    const parsed = parseSig(source, { locale: "en", instructionConceptMap: {
      water: { role: AdviceArgumentRole.Material, display: "water", code: "water-local", i18n: { th: "น้ำ" } },
      น้ำ: { role: AdviceArgumentRole.Material, display: "water", code: "น้ำ-local" },
      diluent: { role: AdviceArgumentRole.Material, display: "diluent", code: "diluent-local" },
      solution: { role: AdviceArgumentRole.Material, display: "solution", code: "sol-local" }
    } });
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(wire));
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(a => a.predicate.lemma)).toEqual(["rinse", "swallow"]);
      expect(actions[0].args).toMatchObject([
        { role: AdviceArgumentRole.Material, relation: "with", conceptId: "water-local",
          text: "warm water", span: { start: 11, end: 21 } },
        { role: AdviceArgumentRole.Activity, relation: "before", conceptId: "use",
          text: "use", span: { start: 29, end: 32 } }
      ]);
      expect(actions[1].polarity).toBe(AdvicePolarity.Negate);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ล้างด้วยน้ำอุ่นก่อนใช้. ห้ามกลืน.");
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it.each([
  [". ", "before", "warm water"],
  ["; ", "after", "clean water"],
  [", ", "after", "water"]
] as const)("keeps a negative warning outside a locally timed procedure across %s", (delimiter, relation, medium) => {
  const parsed = parseSig("Rinse with " + medium + " " + relation + " use" + delimiter + "do not swallow", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["rinse", "swallow"]);
    expect(actions[0].args).toMatchObject([{ text: medium, relation: "with" }, { text: "use", relation }]);
    expect(actions[1]).toMatchObject({ polarity: AdvicePolarity.Negate, args: [] });
  }
});
