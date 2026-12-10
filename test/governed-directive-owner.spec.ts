import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, registerMedicationLocaleDetector } from "../src/index";

it.each([
  ["Rinse with clean water", "rinse", "clean water"],
  ["Rinse with water or milk", "rinse", "water or milk"],
  ["Wash with soap", "wash", "soap"],
  ["Do not rinse with water", "rinse", "water"]
])("preserves one command and its actual governed nominal in %s", (source, predicate, nominal) => {
  const result = parseSig(source);
  for (const component of [result.fhir[0], result.fhirNext.step[0].component[0]]) {
    expect(component.additionalInstruction?.map(row => row.text)).toEqual([source]);
  }
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe(predicate);
    expect(actions[0].sourceText).toBe(source);
    const selected = actions[0].args.find(arg => arg.relation === "with");
    expect(selected?.span).toBeDefined();
    expect(source.slice(selected!.span!.start, selected!.span!.end)).toBe(nominal);
  }
});

it("keeps two explicit occurrences even when their arguments coincide", () => {
  const result = parseSig("Rinse with clean water; rinse with clean water");
  for (const component of [result.fhir[0], result.fhirNext.step[0].component[0]]) {
    expect(component.additionalInstruction?.map(row => row.text?.toLowerCase()))
      .toEqual(["rinse with clean water", "rinse with clean water"]);
  }
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.span.start)).toEqual([0, 24]);
  }
});

it("preserves the same full action owner when an unrelated detector is installed", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use; " +
    "use in the morning in the evening. Do not douche the vagina";
  const before = parseSig(source);
  expect(before.longText).toContain("rinse with clean water after use");
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000, test: text => text.includes("¤zz¤") });
  const after = parseSig(source);
  const graph = (result: typeof before) => result.meta.canonical.course!.stages.flatMap(stage =>
    stage.administrations.map(member => member.syntax?.instructionGraph));
  expect(graph(after)).toEqual(graph(before));
  expect(after.fhir).toEqual(before.fhir);
  expect(after.fhirNext).toEqual(before.fhirNext);
  expect(after.longText).toBe(before.longText);
});
