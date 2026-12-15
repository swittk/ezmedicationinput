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
  expect(result.meta.leftoverText ?? "").toBe("");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["clinic-rinse", "clinic-rinse"]);
    const materials = actions.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!);
    expect(materials.map(arg => arg.conceptId)).toEqual(["clinic-water", "clinic-water"]);
    expect(materials.map(arg => source.slice(arg.span!.start, arg.span!.end)))
      .toEqual(["water for injection", "clean water"]);
    expect(actions.map(action => {
      const activity = action.args.find(arg => arg.role === AdviceArgumentRole.Activity);
      return [activity?.relation, activity?.text];
    })).toEqual([["before", "use"], ["after", "use"]]);
  }
});

it("keeps the selected native analysis when the additional vocabulary is unrelated", () => {
  const source = "If irritated, wash hands after shaking the bottle and if red, wash face after use";
  const parsed = parseSig(source);
  expect(parseSig(source, vocabulary)).toEqual(parsed);
  expect(parsed.meta.leftoverText || "").toBe("");
  const anatomy = ["hands", "face"], activities = ["shaking the bottle", "use"];
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(input);
    const graphs = course.stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const graph = graphs.find(candidate => candidate.actions.length === 2);
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "wash"]);
    expect(graph?.actions.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text))
      .toEqual(anatomy);
    expect(graph?.actions.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text))
      .toEqual(activities);
    expect(graph?.relations?.filter(relation => relation.kind === "if")
      .map(relation => [relation.toActionIndex, relation.condition?.text]))
      .toEqual([[0, "irritated"], [1, "red"]]);
  }
});

it.each([8, 16])("retains each independently guarded local Activity across %i clauses", width => {
  const anatomy = ["hands", "face", "neck"];
  const sites: string[] = [];
  for (let i = 0; i < width; i++) sites.push(anatomy[i % anatomy.length]);
  const conditions = sites.map((_, i) => i % 2 ? "red" : "irritated");
  const source = sites.map((site, i) => "if " + conditions[i] + ", wash " + site + " after use").join(" and ");
  const parsed = parseSig(source);
  expect(parseSig(source, vocabulary)).toEqual(parsed);
  expect(parsed.meta.leftoverText || "").toBe("");
  const graph = parsed.meta.canonical.clauses[0].instructionGraph;
  expect(graph?.actions.map(action => action.args.find(argument => argument.role === AdviceArgumentRole.Site)?.text))
    .toEqual(sites);
  expect(graph?.actions.map(action => action.args.find(argument => argument.role === AdviceArgumentRole.Activity)?.text))
    .toEqual(sites.map(() => "use"));
  expect(graph?.relations?.filter(link => link.kind === "if").map(link => [link.toActionIndex, link.condition?.text]))
    .toEqual(conditions.map((condition, index) => [index, condition]));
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

it.each([
  ["Dissolve 1 tablet BID", undefined],
  ["Dissolve 1 tablet in water twice daily", "water"],
  ["Dissolve 1 tablet in warm water BID", "warm water"],
] as const)("binds the authored cadence to the selected preparation: %s", (source, material) => {
  const result = parseSig(source);
  expect(result.meta.leftoverText ?? "").toBe("");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(action => action.predicate.lemma)).toEqual(["dissolve"]);
    expect(actions?.[0].args.find(argument => argument.role === AdviceArgumentRole.Substance)?.text)
      .toBe(material);
  }
});
