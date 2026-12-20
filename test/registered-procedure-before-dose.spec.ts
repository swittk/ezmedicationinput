import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const provider: ParseOptions = { instructionActionMap: { wardpage: {
  code: "wardpage", display: "Page ward", semanticClass: "communicate", procedural: true,
  argumentParser: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" },
  realizer: "object-duration"
} } };

it.each([
  ["Call the clinic then take 2 tablets at noon", "call", "clinic"],
  ["Notify your doctor then take 2 tablets at noon", "notify", "doctor"],
  ["Wardpage the clinic then take 2 tablets at noon", "wardpage", "clinic"],
  ["Avoid contact with eyes then take 2 tablets at noon", "avoid", "contact"],
  ["โทรหาคลินิกแล้วกิน 2 เม็ดตอนเที่ยง", "call", "clinic"],
  ["Wash hands then take 2 tablets at noon", "wash", "hands"]
])("keeps the registered preceding action and the separately measured head: %s", (source, lemma, argument) => {
  const parsed = parseSig(source, provider);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts).toMatchObject([{ quantity: { value: 2 } }]);
    expect(row.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.lemma).toBe(lemma);
    const selected = graph?.actions[0].args[0];
    expect(selected?.conceptId ?? selected?.text).toBe(argument);
    expect(graph?.relations).toMatchObject([{ kind: "then", administrationTarget: true, toActionIndex: 0 }]);
  }
});

it.each([
  ["Take 1 tablet if dizzy, call clinic then take 2 tablets at noon", true, "call"],
  ["Take 1 tablet if dizzy, call clinic, then take 2 tablets at noon", true, "call"],
  ["Take 1 tablet, wardpage clinic then take 2 tablets at noon", false, "wardpage"],
  ["Take 1 tablet then call clinic then take 2 tablets at noon", false, "call"]
] as const)("keeps both measured owners when an intervening action selects the overt successor: %s",
  (input, indicated, lemma) => {
    const parsed = parseSig(input, provider);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      expect(rows.map(row => !!row.asNeeded)).toEqual([indicated, false]);
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([undefined, ["NOON"]]);
      expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions.map(source => source.predicate.lemma) ?? []))
        .toEqual([lemma]);
    }
  });

it("retains a separately selected communication and its link in each complete measured sentence", () => {
  const p = parseSig("Call clinic then take 1 tablet at noon. Wardpage the clinic then take 2 tablets at noon. Notify your doctor then take 3 tablets at noon.", provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity.value, r.schedule?.recurrence?.anchors,
      r.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma), r.syntax?.instructionGraph?.relations.map(e => e.kind)]))
      .toEqual([[1, ["NOON"], ["call"], ["then"]], [2, ["NOON"], ["wardpage"], ["then"]], [3, ["NOON"], ["notify"], ["then"]]]);
  }
});


it.each([["Call clinic then quorvexa", "then quorvexa"], ["Call clinic then", "then"],
  ["Wardpage the clinic then quorvexa", "then quorvexa"]])("does not consume an undischarged connector: %s", (input, uncoded) => {
  const parsed = parseSig(input, provider);
  expect(parsed.meta.leftoverText).toBe(uncoded);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.relations?.length ?? 0).toBe(0);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
  }
});

it.each([
  ["Call clinic if dizzy then take 2 tablets at noon", "call"],
  ["Notify your doctor if dizzy, then take 2 tablets at noon", "notify"],
  ["Wardpage the clinic if dizzy then take 2 tablets at noon", "wardpage"]
])("preserves the postposed predicate on its selected procedure, not the medication: %s", (source, lemma) => {
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], g = row.syntax?.instructionGraph;
    expect(row.amounts?.[0]?.quantity.value).toBe(2);
    expect(row.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.predicate).toBeUndefined();
    expect(g?.actions).toHaveLength(1);
    expect(g?.actions[0].predicate.lemma).toBe(lemma);
    expect(g?.relations).toMatchObject([
      { kind: "if", toActionIndex: 0 }, { kind: "then", toActionIndex: 0, administrationTarget: true }
    ]);
  }
});

it("retains the fronted predicate on the complete ordered program", () => {
  const p = parseSig("If dizzy, call clinic then take 2 tablets at noon");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], g = row.syntax?.instructionGraph;
    expect(row.predicate).toMatchObject({ kind: "state", name: "dizzy" });
    expect(row.amounts?.[0]?.quantity.value).toBe(2);
    expect(row.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(g?.actions).toMatchObject([{ predicate: { lemma: "call" } }]);
    expect(g?.relations).toMatchObject([{ kind: "then", administrationTarget: true, toActionIndex: 0 }]);
  }
});
