import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function members(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(wire => {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      return rows[0];
    });
}

it.each([
  ["Before swimming do not take 1 tablet", "before", "swimming", "swimming"],
  ["After swimming do not take 1 tablet", "after", "swimming", "swimming"],
  ["ก่อนว่ายน้ำ ห้ามรับประทาน 1 เม็ด", "before", "ว่ายน้ำ", "swimming"],
  ["Before unlisted care do not take 1 tablet", "before", "unlisted care", undefined]
] as const)("keeps the amount inside the prohibition in %s", (source, kind, text, concept) => {
  for (const row of members(source)) {
    expect(row.amounts ?? []).toEqual([]);
    expect(row.schedule).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate",
      args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] }]);
    expect(graph?.relations).toMatchObject([{ kind, toActionIndex: 0,
      conditionTiming: { role: "activity", relation: kind, text } }]);
    expect(graph?.relations?.[0].conditionTiming?.conceptId).toBe(concept);
  }
});

it("keeps a separate signed Activity off the preceding daily dose", () => {
  for (const row of members("Take 1 tablet daily. Before swimming do not take")) {
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.activityTiming).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate", args: [] }]);
    expect(row.syntax?.instructionGraph?.relations).toMatchObject([{ kind: "before", toActionIndex: 0,
      conditionTiming: { role: "activity", conceptId: "swimming" } }]);
  }
});

it.each([
  ["Take 1 tablet after that do not eat for 30 minutes", "eat-food", 30, "min"],
  ["Take 1 tablet after that do not drive for 8 hours", "drive", 8, "h"]
] as const)("keeps the sequenced prohibition and its duration separate from the tablet in %s",
  (source, lemma, value, unit) => {
    for (const row of members(source)) {
      expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(row.schedule).toBeUndefined();
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { lemma }, polarity: "negate",
        args: [{ role: "duration", quantity: { value, unit } }] }]);
      expect(graph?.relations?.some(relation => relation.conditionTiming)).toBeFalsy();
    }
  });

it.each(["after this", "after which", "after use", "after application", "before yoga"])(
  "keeps the preceding tablet when the intervening phrase is %s", activity => {
    const parsed = parseSig(`Take 1 tablet ${activity} do not rinse`);
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    }
  }
);

it("selects a known Activity on a new sentence without taking the preceding tablet", () => {
  for (const row of members("Take 1 tablet. After swimming do not rinse")) {
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "rinse" }, polarity: "negate" }]);
    expect(row.syntax?.instructionGraph?.relations).toMatchObject([{ kind: "after", toActionIndex: 0,
      conditionTiming: { role: "activity", conceptId: "swimming" } }]);
  }
});
