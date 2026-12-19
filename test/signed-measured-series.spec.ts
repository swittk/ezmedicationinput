import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
it.each([
  ["Do not take 1 tablet or give 2 mL or take 3 tablets", ["take","give","take"], ["tab","mL","tab"]],
  ["ห้ามรับประทาน 1 เม็ด หรือรับประทาน 2 เม็ด หรือรับประทาน 3 เม็ด", ["take","take","take"], ["tab","tab","tab"]],
  ["Do not take 1 tablet or take 2 tablets or take 3 tablets or take 4 tablets", ["take","take","take","take"], ["tab","tab","tab","tab"]],
] as const)("keeps each warning's own quantity and the complete OR chain: %s", (input, lemmas, units) => {
  const p = parseSig(input);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    const g = rows[0].syntax!.instructionGraph!;
    expect(g.actions.map(a => [a.polarity, a.predicate.lemma, a.args.find(v => v.role === "amount")?.quantity]))
      .toEqual(lemmas.map((name, i) => ["negate", name, { value:i+1, unit:units[i] }]));
    expect(g.connectorSpans?.map(s => [s.coordination, s.actionEndpoints]))
      .toEqual(lemmas.slice(1).map((_, i) => ["disjunction", {leftActionIndex:i,rightActionIndex:i+1}]));
  }
});

it.each([
  ["Take 1 tablet daily. Do not take 1 tablet or give 2 mL or take 3 tablets", 1],
  ["Do not take 1 tablet or give 2 mL or take 3 tablets. Take 4 tablets daily", 4],
] as const)("preserves the independent positive administration in either order: %s", (text, expected) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.map(a => a.quantity?.value)).toEqual([expected]);
    expect(rows[0].schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
    expect(nextDueDoses(wire, when)).toHaveLength(2);
    const g = rows[0].syntax!.instructionGraph!;
    expect(g.actions.map(a => [a.polarity, a.predicate.lemma, a.args.find(v => v.role === "amount")?.quantity?.value]))
      .toEqual([["negate","take",1],["negate","give",2],["negate","take",3]]);
    expect(g.connectorSpans?.map(x => x.actionEndpoints)).toEqual([
      {leftActionIndex:0,rightActionIndex:1},{leftActionIndex:1,rightActionIndex:2}
    ]);
  }
});

it.each([
  ["Do not take 1 tablet or give 2 mL at 08:00 or take 3 tablets or give 4 mL", [[],["08:00:00"],[],[]]],
  ["Do not take 1 tablet or give 2 mL or take 3 tablets at 08:00", [[],[],["08:00:00"]]],
] as const)("retains the clock only on the measured occurrence that selected it: %s", (text, expected) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    const actions = rows[0].syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.polarity)).toEqual(expected.map(() => "negate"));
    expect(actions.map(a => a.args.filter(v => v.role === "time").map(v => v.normalized))).toEqual(expected);
  }
});
