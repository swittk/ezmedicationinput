import { expect, it } from "vitest";
import { parseSig } from "../src/index";

const graphUrl = "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph";
const steps = ["shake bottle", "wash hands", "clean skin", "shake bottle", "wash hands", "clean skin", "shake bottle", "wash hands"];
it.each([
  [1, "; "], [8, "; "], [1, " then "], [8, " then "]
] as const)("retains each local Site and native sequence link (%i repetitions, %s)", (repetitions, link) => {
  const expected: string[] = [];
  for (let i = 0; i < repetitions; i++) for (const step of steps) expected.push(step);
  const result = parseSig(expected.join(link) + ".", { locale: "en" });
  expect(result.warnings).toEqual([]);
  expect(result.meta.canonical!.clauses).toHaveLength(1);
  const graph = result.meta.canonical!.clauses[0].instructionGraph!;
  expect(graph.actions).toHaveLength(expected.length);
  expect(graph.relations).toHaveLength(expected.length - 1);
  for (let i = 0; i < expected.length; i++) {
    const action = graph.actions[i];
    expect(action.sourceText).toBe(expected[i]);
    expect(action.args[0].text).toBe(expected[i].split(" ")[1]);
    expect(action.args[0].coding?.code).toBeTruthy();
    if (i) expect(graph.relations![i - 1]).toMatchObject({ fromActionIndex: i - 1, toActionIndex: i, ...(link === "; " ? { implicit: true } : {}) });
  }
  const r5 = result.fhir[0], r6 = result.fhirNext.step![0].component![0];
  for (const dosage of [r5, r6]) {
    expect(dosage.doseAndRate).toBeUndefined();
    expect(dosage.site).toBeUndefined();
    const entries = dosage.extension?.find(value => value.url === graphUrl)?.extension ?? [];
    expect(entries.filter(value => value.url === "action")).toHaveLength(expected.length);
    expect(entries.filter(value => value.url === "graphRelation")).toHaveLength(expected.length - 1);
  }
});

it("does not confuse preparation Sites with a measured administration Site", () => {
  const result = parseSig("Wash hands before applying 2 mL on the scalp once daily.", { locale: "en" });
  const measured = result.fhir.find(row => row.doseAndRate?.some(dose => dose.doseQuantity?.value === 2));
  expect(measured?.site?.coding?.map(value => value.code)).toContain("41695006");
});

it("preserves configured action and Site when its two closed lexical views differ only in empty nonlocal projection", () => {
  const source = "Shake bottle then condition scalp then wash hands then shake bottle then condition scalp then wash hands.";
  const result = parseSig(source, {
    locale: "en",
    instructionActionMap: { conditioner: {
      code: "conditioner", display: "Condition", semanticClass: "cleanse", procedural: true,
      aliases: ["condition", "soften"], argumentParser: "site-relation", realizer: "site-relation",
      administrationMethod: { system: "urn:local:care", code: "cnd", display: "Condition" },
    } },
  });
  const graph = result.meta.canonical!.clauses[0].instructionGraph!;
  expect(result.meta.canonical!.clauses).toHaveLength(1);
  expect(result.warnings).toEqual([]);
  expect(graph.actions.map(value => value.predicate.lemma)).toEqual(["shake", "conditioner", "wash", "shake", "conditioner", "wash"]);
  expect(graph.actions.map(value => value.args[0]?.text)).toEqual(["bottle", "scalp", "hands", "bottle", "scalp", "hands"]);
  expect(graph.relations).toHaveLength(5);
  for (const dosage of [result.fhir[0], result.fhirNext.step![0].component![0]]) {
    expect(dosage.site).toBeUndefined();
    const entries = dosage.extension?.find(value => value.url === graphUrl)?.extension ?? [];
    expect(entries.filter(value => value.url === "action")).toHaveLength(6);
    expect(entries.filter(value => value.url === "graphRelation")).toHaveLength(5);
  }
});
