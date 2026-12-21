import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  "Take 1 tablet daily do not drive",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามขับรถ"
])("keeps the prohibition separate from the scheduled tablet in %s", source => {
  const batch = parseSig(source);
  expect(batch.count).toBe(1);
  const item = batch.items[0];
  expect(item.meta.leftoverText).toBeUndefined();
  expect(item.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
  expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  expect(item.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([
    { predicate: { lemma: "drive" }, polarity: "negate", args: [] }
  ]);
});

it.each(["If dizzy, do not drive", "Do not drive if dizzy"])(
  "keeps a guard on the warning beside a scheduled dose in %s", instruction => {
    const parsed = parseSig("Take 1 tablet daily. " + instruction + ".");
    expect(parsed.meta.leftoverText).toBeFalsy();
    const [dose] = parsed.meta.canonical.course!.stages[0].administrations;
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(dose.syntax?.prn).toBeUndefined();
    const graph = dose.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "drive" }, polarity: "negate" }]);
    expect(graph?.relations).toMatchObject([{ kind: "if", condition: { text: "dizzy" } }]);
  }
);

it("keeps a conditional follow-up after the warning with the one prescribed dose", () => {
  const parsed = parseSig("Take 1 tablet daily. Do not drive. If dizzy, call the clinic.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(1);
  expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
  expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  const graph = rows[0].syntax?.instructionGraph;
  expect(graph?.actions).toMatchObject([
    { predicate: { lemma: "drive" }, polarity: "negate" },
    { predicate: { lemma: "call" } }
  ]);
  expect(graph?.relations).toMatchObject([
    { kind: "if", toActionIndex: 1, condition: { text: "dizzy" } }
  ]);
});

it("preserves separate negative advice groups when there is no medication recipient", () => {
  const parsed = parseSig("Do not drive. Do not drink alcohol. Do not crush. Do not chew.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(2);
  for (const [i, verbs] of [["drive", "drink"], ["crush", "chew"]].entries()) {
    expect(rows[i].amounts).toBeUndefined();
    expect(rows[i].schedule).toBeUndefined();
    expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject(
      verbs.map(lemma => ({ predicate: { lemma }, polarity: "negate" }))
    );
  }
});
