import { expect, it } from "vitest";
import { parseSig } from "../src/index";
import { parseClauseSign } from "../src/parser";

it.each([
  ["Take 5 ml bid, shake well.", 5, 2, "shake"],
  ["Take 5 ml bid and shake well.", 5, 2, "shake"],
  ["Take 5 ml bid, stir well.", 5, 2, "stir"],
  ["Take 1 tablet daily, mix well.", 1, 1, "mix"]
] as const)("closes the scheduled dose with its own preparation instruction in %s", (source, dose, frequency, action) => {
  const batch = parseSig(source);
  expect(batch.count).toBe(1);
  const item = batch.items[0];
  expect(item.meta.leftoverText).toBeUndefined();
  expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
  expect(item.fhir.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
  expect(item.meta.canonical.clauses[0]?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual([action]);
});

it.each(["5 ml bid, shake well.", "5 ml bid and shake well.", "5 ml po bid, shake well", "5 ml po bid, shake well."])(
  "preserves the scheduled dose and preparation in %s", source => {
    const batch = parseSig(source);
    expect(batch.count).toBe(1);
    expect(batch.items[0].meta.leftoverText).toBeUndefined();
    expect(batch.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(5);
    expect(batch.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(batch.fhir[0].text).toContain("shake thoroughly");
  }
);

it.each([
  "5 ml bid, shake well, then 10 ml daily",
  "5 ml po bid, shake well, then 10 ml daily",
  "5 ml bid and shake well then 10 ml daily"
])("keeps the preparation on the first scheduled dose in %s", source => {
  const course = parseClauseSign(source, { locale: "en" })!.synsem.cont.utterance!;
  expect(course.members.map(member => member.phase)).toEqual([0, 1]);
  expect(course.links).toMatchObject([{ kind: "sequence", from: 0, to: 1, phaseBoundary: true }]);
  expect(course.members.map(member => member.synsem.valence.instructionActions?.map(action => action.predicate.lemma) ?? []))
    .toEqual([["shake"], []]);
  const batch = parseSig(source);
  expect(batch.items.map(item => item.meta.leftoverText)).toEqual([undefined, undefined]);
  expect(batch.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([5, 10]);
  expect(batch.fhir.map(row => row.timing?.repeat)).toMatchObject([
    { frequency: 2, period: 1, periodUnit: "d" },
    { frequency: 1, period: 1, periodUnit: "d" }
  ]);
});

it.each([
  ["OD", "right eye"],
  ["OS", "left eye"],
  ["OU", "both eyes"]
])("keeps the preparation before the dose for %s", (side, site) => {
  const batch = parseSig(`Shake well before 1 drop ${side} BID.`);
  expect(batch.count).toBe(1);
  const item = batch.items[0];
  expect(item.meta.leftoverText).toBeUndefined();
  expect(item.fhir.site?.text).toBe(site);
  expect(item.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
  expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  const graph = item.meta.canonical.clauses[0].instructionGraph;
  expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["shake"]);
  expect(graph?.relations).toMatchObject([{ kind: "before", administrationTarget: true, toActionIndex: 0 }]);
});
