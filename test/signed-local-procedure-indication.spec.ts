import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it("keeps the indication with its authored wound procedure, not the later timed instruction", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and rinse the wound as needed; " +
    "use in the morning in the evening. Do not douche the vagina";
  const result = parseSig(source, { locale: "en" });
  for (const value of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" })]) {
    const administrations = value.meta.canonical.course!.stages[0].administrations;
    const use = administrations.find(a => a.method?.text === "Use")!;
    expect(use).toBeDefined();
    expect(Boolean(use.asNeeded)).toBe(false);
    const actions = value.meta.canonical.clauses[0].instructionGraph!.actions;
    const rinses = actions.filter(a => a.predicate.lemma === "rinse");
    expect(rinses).toHaveLength(2);
    expect(rinses[0].args.some(a => a.role === "manner" && a.text === "as needed")).toBe(false);
    const site = rinses[1].args.find(a => a.role === "site")!;
    const indication = rinses[1].args.find(a => a.role === "manner")!;
    expect(site.text).toBe("the wound");
    expect(indication.text).toBe("as needed");
    expect(source.slice(indication.span!.start, indication.span!.end)).toBe("as needed");
  }
  expect(result.fhir.some(a => a.asNeeded === true)).toBe(false);
  const graph = parseInstructionGraphExtension(result.fhir[0].extension)!;
  expect(graph.actions.filter(a => a.predicate.lemma === "rinse")[1].args.some(a =>
    a.role === "manner" && a.text === "as needed")).toBe(true);
}, 60000);

it("keeps a registered Site on its procedure when the timed successor is independent", () => {
  const source = "Rinse the dorsolateral cleft as needed; use in the morning and in the evening.";
  const coding = { system: "urn:clinic:site", code: "fixture-cleft", display: "Dorsolateral cleft" };
  const result = parseSig(source, { locale: "en", siteCodeMap: { "dorsolateral cleft": { coding } } });
  const actions = result.meta.canonical.clauses[0].instructionGraph!.actions;
  const rinse = actions.find(action => action.predicate.lemma === "rinse")!;
  expect(rinse.args.find(arg => arg.role === "site")?.coding).toMatchObject(coding);
  expect(rinse.args.find(arg => arg.role === "manner")?.text).toBe("as needed");
  const course = result.meta.canonical.course!;
  expect(course.stages.flatMap(stage => stage.administrations).some(row => row.asNeeded)).toBe(false);
});

it("does not erase the successor's own signed PRN", () => {
  const result = parseSig("Rinse the wound as needed; use in the morning as needed.", { locale: "en" });
  expect(result.meta.canonical.course!.stages.some(stage =>
    stage.administrations.some(row => row.asNeeded && row.method?.text === "Use"))).toBe(true);
});
