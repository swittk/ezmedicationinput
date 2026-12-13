import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-action-locale-adapter";
import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

const vocabulary: ParseOptions = {
  instructionActionMap: {
    rinse: { code: "clinic-rinse", semanticClass: "procedure", display: "Clinic rinse", procedural: true }
  },
  instructionConceptMap: {
    "clean water": { code: "clinic-water", role: AdviceArgumentRole.Substance,
      display: "Clinic water", aliases: ["water for injection"] }
  }
};

it("keeps separate authored materials on repeated configured heads in every view", () => {
  const source = "Rinse with water for injection before use; rinse with clean water after use";
  const result = parseSig(source, vocabulary);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["clinic-rinse", "clinic-rinse"]);
    const materials = actions.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!);
    expect(materials.map(arg => arg.conceptId)).toEqual(["clinic-water", "clinic-water"]);
    expect(materials.map(arg => source.slice(arg.span!.start, arg.span!.end)))
      .toEqual(["water for injection", "clean water"]);
  }
});

it("keeps the selected native analysis when the additional vocabulary is unrelated", () => {
  const source = "If irritated, wash hands after shaking the bottle and if red, wash face after use";
  expect(parseSig(source, vocabulary)).toEqual(parseSig(source));
});

it("keeps qualified warm water on a twice-daily tablet with a registered qualifier", () => {
  const original = getInstructionActionLocaleAdapter("en");
  const qualifier = {
    ...original.materialQualifier!,
    compose(head: string, modifier: string): string {
      return original.materialQualifier!.compose(head, modifier);
    }
  };
  try {
    registerInstructionActionLocaleAdapter({ ...original, materialQualifier: qualifier });
    const result = parseSig("Dissolve 1 tablet in warm water BID");
    expect(result.longText).toMatch(/warm water/i);
    for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
      expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
