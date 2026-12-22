import { expect, it } from "vitest";
import { AdvicePolarity, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Rinse hands and clean arm before use.", "rinse", "before"],
  ["Wash hands and clean the arm after use.", "wash", "after"],
  ["ล้างมือและทำความสะอาดแขนก่อนใช้.", "wash", "before"]
])("keeps the activity and second site together in %s", (source, initial, relation) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.target?.coding?.[0].code).toBe("85562004");
    expect(row.amounts?.length ?? 0).toBe(0);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(0);
    expect(graph.actions).toMatchObject([
      { predicate: { lemma: initial }, args: [{ role: "site" }] },
      { predicate: { lemma: "clean" }, args: [
        { role: "site", conceptId: "arm" },
        { role: "activity", conceptId: "use", relation }
      ] }
    ]);
  }
});

it.each(["and", "or"])("retains an authored %s on the subsequent manner", connector => {
  const result = parseSig(`Rinse hands topically ${connector} rinse thoroughly.`);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const input of [result.fhir, result.fhirNext]) {
    const view = JSON.parse(JSON.stringify(input));
    const row = importCanonicalCourse(view).stages[0].administrations[0];
    expect(row.target?.text).toBe("hands");
    expect(row.route?.coding?.[0].code).toBe("6064005");
    expect(row.syntax?.instructionGraph?.actions[1].args).toMatchObject([{ role: "manner", conceptId: "thoroughly" }]);
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe(`Rinse the hands ${connector} rinse thoroughly.`);
  }
});

it("keeps a signed subsequent procedure negative", () => {
  const parsed = parseSig("Shampoo scalp topically. Do not rinse.");
  const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
  expect(actions.filter(a => a.predicate.lemma === "rinse")).toMatchObject([{ polarity: AdvicePolarity.Negate }]);
});

it("keeps a positive rinse and the prohibition on the next action distinct", () => {
  const parsed = parseSig("Rinse hands topically. Do not rub.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
  expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
    ["rinse", undefined], ["rub", AdvicePolarity.Negate]
  ]);
  expect(actions[0].args[0].role).toBe("site");
});
