import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Rinse the mouth with saline if flagstone", "rinse", "the mouth", "saline"],
  ["If flagstone rinse the mouth with saline", "rinse", "the mouth", "saline"],
  ["If flagstone, rinse the mouth with saline", "rinse", "the mouth", "saline"],
  ["Wash hands with soap if flagstone", "wash", "hands", "soap"],
  ["If flagstone, clean skin with water", "clean", "skin", "water"],
  ["Rinse the mouth with saline if flagstone. Take 1 tablet daily.", "rinse", "the mouth", "saline"],
  ["If flagstone, wash hands with soap. Take 1 tablet daily.", "wash", "hands", "soap"]
])("qualifies the selected whole procedure, not its material or a neighboring dose: %s", (source, verb, site, material) => {
  const parsed = parseSig(source, { symptomMap: {
    named: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "opaque" } }
  } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    const graph = rows[0].syntax?.instructionGraph;
    expect(rows).toHaveLength(source.includes("tablet") ? 2 : 1);
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.lemma).toBe(verb);
    expect(graph?.actions[0].args.map(arg => [arg.role, arg.text])).toEqual([["site", site], ["substance", material]]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { coding: { code: "opaque" } } }]);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].asNeeded).toBeFalsy();
    if (rows[1]) {
      expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[1].asNeeded).toBeFalsy();
      expect(rows[1].syntax?.instructionGraph?.relations).toBeUndefined();
    }
  }
});

it.each(["If pain, rinse the mouth with saline", "Rinse the mouth with saline if pain"])(
  "keeps successive guarded procedures and the next measured recipient: %s", first => {
  const parsed = parseSig(first + ". If dizzy, clean skin. Take 1 tablet daily.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(3);
    expect(rows.slice(0, 2).map(row => [row.syntax?.instructionGraph?.actions[0].predicate.lemma,
      row.syntax?.instructionGraph?.relations?.[0]?.condition?.text])).toEqual([["rinse", "pain"], ["clean", "dizzy"]]);
    expect(rows[2].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[2].asNeeded).toBeFalsy();
  }
});

it.each([
  ["Rinse the mouth with clean water; then rinse the mouth with saline if flagstone. Take 1 tablet daily.", ["rinse", "rinse"], [1], true],
  ["Wash the face; then clean the skin if dizzy; then rinse the mouth with saline if flagstone.", ["wash", "clean", "rinse"], [1, 2], false],
  ["Clean the skin if dizzy; then rinse the mouth with saline if flagstone.", ["clean", "rinse"], [0, 1], false]
] as const)("keeps ordered procedural participants, their original conditions and a separate measured dose: %s",
(source, verbs, targets, dose) => {
  const parsed = parseSig(source, { symptomMap: {
    opaque: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "opaque" } }
  } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(dose ? 2 : 1);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(verbs);
    expect(graph.actions[graph.actions.length - 1]?.args.map(a => [a.role, a.text])).toEqual([["site", "the mouth"], ["substance", "saline"]]);
    const guards = graph.relations!.filter(r => r.kind === "if");
    expect(guards.map(r => r.toActionIndex)).toEqual(targets);
    expect(guards[guards.length - 1]?.condition?.coding?.code).toBe("opaque");
    expect(graph.relations!.filter(r => r.kind === "then").map(r => [r.fromActionIndex, r.toActionIndex, r.text]))
      .toEqual(verbs.slice(1).map((_, i) => [i, i + 1, "; then"]));
    if (dose) {
      expect(rows[1].amounts?.[0]?.quantity?.value).toBe(1);
      expect(rows[1].asNeeded).toBeFalsy();
      expect(rows[1].syntax?.instructionGraph?.relations).toBeUndefined();
    }
  }
});

it.each(["", ".", "!", ";"])("keeps a final ordered instruction's own recipients through its terminal marker %s", punctuation => {
  const input = "Take 1 tablet daily. Rinse the mouth with clean water; then rinse the mouth with saline if flagstone" + punctuation;
  const result = parseSig(input, { symptomMap: {
    marker: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:condition", code: "stone" } }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].asNeeded).toBeFalsy();
    const graph = rows[1].syntax?.instructionGraph;
    expect(graph?.actions.map(a => [a.predicate.lemma, a.args[a.args.length - 1].text])).toEqual([
      ["rinse", "clean water"], ["rinse", "saline"]
    ]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code])).toEqual([
      ["then", 1, undefined], ["if", 1, "stone"]
    ]);
    expect(rows[1].amounts).toBeUndefined();
  }
});

it.each(["", " Take 1 tablet at noon."])("keeps an undosed procedure and its condition off an independent supply: %s", rest => {
  const parsed = parseSig("If irritated, wash face." + rest);
  const start = "2026-01-05T00:00:00Z";
  const q = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { NOON: "12:00" }, limit: 2 };
  const due = rest ? ["2026-01-05T12:00:00+00:00","2026-01-06T12:00:00+00:00"] : [];
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(raw);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const care = rows.find(row => row.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "wash"));
    const graph = care?.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [{ role: "site", conceptId: "face" }] }]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { coding: { code: "257553007" } } }]);
    expect(care?.amounts).toBeUndefined();
    expect(nextDueDoses(wire, q)).toEqual(due);
    expect(calculateTotalUnits({ ...q, dosage: wire, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits)
      .toBe(rest ? 2 : 0);
  }
});
