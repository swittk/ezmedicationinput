import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const dizzy = "404640003", rash = "271807003", drowsy = "79519003";

it.each([
  { source: "Do not drive if dizzy and call your doctor if rash occurs.", operator: "conjunction", lemmas: ["drive", "call"],
    polarity: ["negate", undefined], conditions: [dizzy, rash] },
  { source: "Do not drive if dizzy or call your doctor if rash occurs.", operator: "disjunction", lemmas: ["drive", "call"],
    polarity: ["negate", undefined], conditions: [dizzy, rash] },
  { source: "Do not drive if dizzy and do not call your doctor if rash occurs.", operator: "conjunction", lemmas: ["drive", "call"],
    polarity: ["negate", "negate"], conditions: [dizzy, rash] },
  { source: "Do not drive if dizzy or do not call your doctor if rash occurs.", operator: "disjunction", lemmas: ["drive", "call"],
    polarity: ["negate", "negate"], conditions: [dizzy, rash] },
  { source: "ห้ามขับรถถ้าเวียนศีรษะและโทรหาแพทย์ถ้ามีผื่น", operator: "conjunction", lemmas: ["drive", "call"],
    polarity: ["negate", undefined], conditions: [dizzy, rash] },
  { source: "ห้ามขับรถถ้าเวียนศีรษะและห้ามโทรหาแพทย์ถ้ามีผื่น", operator: "conjunction", lemmas: ["drive", "call"],
    polarity: ["negate", "negate"], conditions: [dizzy, rash] },
  { source: "Call your doctor if dizzy or call your doctor if rash occurs.", operator: "disjunction", lemmas: ["call", "call"],
    polarity: [undefined, undefined], conditions: [dizzy, rash] },
  { source: "Do not drink alcohol or drive if drowsy.", operator: "disjunction", lemmas: ["drink", "drive"],
    polarity: ["negate", "negate"], conditions: [drowsy, drowsy] }
])("keeps each coordinated directive's own polarity and clinical guard: $source", row => {
  const parsed = parseSig(row.source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(structuredClone(form));
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    const graph = administrations[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(row.lemmas);
    expect(graph?.actions.map(action => action.polarity)).toEqual(row.polarity);
    expect(graph?.relations?.map(relation => [relation.kind, relation.toActionIndex, relation.condition?.coding?.code]))
      .toEqual(row.conditions.map((code, index) => ["if", index, code]));
    expect(graph?.connectorSpans?.map(link =>
      [link.coordination, link.actionEndpoints?.leftActionIndex, link.actionEndpoints?.rightActionIndex]))
      .toEqual([[row.operator, 0, 1]]);
    expect(graph?.coverage?.complete).toBe(true);
  }
});


const short = "Do not drive if dizzy or call your doctor if rash occurs.";
const clauses = ["Do not drive if dizzy", "call your doctor if rash occurs", "do not drive if drowsy", "call your doctor if dizzy"];
const operators = { and: "conjunction", or: "disjunction" } as const;
const custom: ParseOptions = { instructionActionMap: {
  wardcall: { ...getMedicationInstructionAction("call")!, code: "wardcall", display: "Wardcall", aliases: ["wardcall"], i18n: {} }
} };

it.each([
  { words: ["and", "and", "and"] as const, count: 4 },
  { words: ["or", "or", "or"] as const, count: 8 },
  { words: ["and", "or", "and"] as const, count: 8 }
])("keeps each already guarded command when its enclosing sentence joins the next: $words", ({ words, count }) => {
  let source = clauses[0];
  for (let i = 1; i < count; i++) source += " " + words[(i - 1) % 3] + " " + clauses[i % 4];
  const parsed = parseSig(source + ". " + short);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax?.instructionGraph, next = rows[1].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual(Array.from({ length: count }, (_, i) => i % 2 ? ["call", undefined] : ["drive", "negate"]));
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual(Array.from({ length: count }, (_, i) => ["if", i, [dizzy, rash, drowsy, dizzy][i % 4]]));
    expect(graph?.connectorSpans?.map(edge => [edge.coordination, edge.actionEndpoints?.leftActionIndex,
      edge.actionEndpoints?.rightActionIndex]))
      .toEqual(Array.from({ length: count - 1 }, (_, i) => [operators[words[i % 3]], i, i + 1]));
    expect(next?.actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual([["drive", "negate"], ["call", undefined]]);
    expect(next?.relations?.map(edge => edge.condition?.coding?.code)).toEqual([dizzy, rash]);
  }
});

it("keeps a true disjunction inside one predicate while transporting an independent registered Action", () => {
  const input = "Do not drive if dizzy or nausea and wardcall your doctor if rash occurs. " +
    "Do not drive if dizzy or wardcall your doctor if rash occurs.";
  const parsed = parseSig(input, custom);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (const [i, row] of rows.entries()) {
      const g = row.syntax?.instructionGraph;
      expect(g?.actions.map(a => [a.predicate.lemma, a.polarity]))
        .toEqual([["drive", "negate"], ["wardcall", undefined]]);
      expect(g?.connectorSpans?.[0]?.coordination).toBe(i ? "disjunction" : "conjunction");
      expect(g?.relations?.[1]?.condition?.coding?.code).toBe(rash);
    }
    const first = rows[0].syntax?.instructionGraph?.relations?.[0]?.condition;
    expect(first).toMatchObject({ operator: "any", operands: [
      { coding: { code: dizzy } }, { normalized: "Nausea" }
    ] });
  }
});


it.each([".", ""])("closes a standalone guarded alternative without needing a second sentence: final %s", punctuation => {
  const source = clauses.join(" or ") + punctuation;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const g = rows[0].syntax?.instructionGraph;
    expect(g?.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
      ["drive", "negate"], ["call", undefined], ["drive", "negate"], ["call", undefined]
    ]);
    expect(g?.relations?.map(edge => [edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual([[0, dizzy], [1, rash], [2, drowsy], [3, dizzy]]);
    expect(g?.connectorSpans?.map(edge => [edge.coordination, edge.actionEndpoints?.leftActionIndex,
      edge.actionEndpoints?.rightActionIndex]))
      .toEqual([["disjunction", 0, 1], ["disjunction", 1, 2], ["disjunction", 2, 3]]);
  }
});

it("does not partition the words of an actual registered predicate into another imperative", () => {
  const input = "Do not drive if dizzy or call your doctor if rash occurs.";
  const p = parseSig(input, { symptomMap: {
    "call your doctor if rash occurs": { text: "Ward trigger", coding: { system: "urn:ward", code: "trigger" } }
  } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const g = rows[0].syntax?.instructionGraph;
    expect(g?.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["drive", "negate"]]);
    expect(g?.relations).toMatchObject([{ toActionIndex: 0, condition: {
      operator: "any", operands: [{ coding: { code: dizzy } }, { coding: { system: "urn:ward", code: "trigger" } }]
    } }]);
  }
});

const timed = "Take 1 tablet daily at 20:00.";
const conjunct = "Do not drive if dizzy and do not call your doctor if rash occurs.";

it.each([
  { source: conjunct + " " + timed, flags: ["negate", "negate"], amounts: [1] },
  { source: timed + " " + conjunct, flags: ["negate", "negate"], amounts: [1] },
  { source: short + " " + timed, flags: ["negate", undefined], amounts: [1] },
  { source: timed + " " + short, flags: ["negate", undefined], amounts: [1] },
  { source: conjunct + " " + timed + " " + short, flags: ["negate", "negate", "negate", undefined], amounts: [1] },
  { source: timed + " " + conjunct + " Take 2 tablets daily at 22:00.", flags: ["negate", "negate"], amounts: [1, 2] }
])("keeps guarded advice from making the adjacent measured dose conditional or nonexecutable: $source", row => {
  const result = parseSig(row.source);
  expect(result.meta.leftoverText).toBeFalsy();
  const day = "2027-01-04T00:00:00Z";
  const query = { orderedAt: day, from: day, timeZone: "UTC", limit: row.amounts.length };
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const input = structuredClone(form);
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(dose => dose.amounts?.[0]?.quantity?.value)).toEqual(row.amounts);
    for (const dose of rows) {
      expect(dose.predicate).toBeUndefined();
      expect(dose.asNeeded).toBeFalsy();
    }
    const actions = rows.flatMap(dose => dose.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.polarity]))
      .toEqual(row.flags.map((p, i) => [i % 2 ? "call" : "drive", p]));
    const guarded = rows.flatMap(dose => dose.syntax?.instructionGraph?.relations ?? []);
    expect(guarded.map(r => r.condition?.coding?.code))
      .toEqual(row.flags.map((_, i) => i % 2 ? rash : dizzy));
    expect(nextDueDoses(input, query)).toEqual(row.amounts.length === 1
      ? ["2027-01-04T20:00:00+00:00"] : ["2027-01-04T20:00:00+00:00", "2027-01-04T22:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: row.amounts.length === 1 ? 1 : 3, unit: "tab" });
  }
});
