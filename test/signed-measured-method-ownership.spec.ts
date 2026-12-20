import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const crimpProvider = {
  instructionActionMap: {
    crimp: { code: "crimp", display: "Crimp", semanticClass: "manipulate" as const,
      procedural: true, acceptsAmount: true, definesDose: true, argumentParserConfig: { directObjectRole: "object" as const } }
  }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)].map(value => {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    return { wire, rows };
  });
}

it.each([
  ["Do not crush or chew 1 tablet", "chew", undefined, false],
  ["Do not crush or chew 1 tablet every morning", "chew", "MORN", false],
  ["Do not crush or swallow 1 tablet every morning", "swallow", "MORN", false],
  ["Do not crush or chew 1 tablet now", "chew", "IMD", false],
  ["Do not crush or chew 1 tablet at bedtime PRN pain", "chew", "21029003", true],
  ["ห้ามบด หรือเคี้ยว 1 เม็ด ทุกเช้า", "chew", "MORN", false],
  ["ห้ามบด หรือกลืน 1 เม็ด ทุกเช้า", "swallow", "MORN", false],
  ["Do not crush or crimp 1 tablet", "crimp", undefined, false]
] as const)("does not turn the explicitly coordinated measured warning into a dose: %s", (source, lemma, time, prn) => {
  const result = parseSig(source, lemma === "crimp" ? crimpProvider : undefined);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const { wire, rows } of views(result)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].asNeeded).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], [lemma, "negate"]]);
    const peer = graph!.actions[1];
    expect(peer.args.filter(a => a.role === "amount").map(a => a.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
    if (time) {
      const actual = peer.args.find(a => a.role === "time");
      expect(actual?.coding?.code ?? actual?.normalized).toBe(time);
    }
    if (prn)
      expect(peer.args.find(a => a.role === "manner" && a.asNeeded)?.components?.[0].coding?.code).toBe("22253000");
    expect(graph!.connectorSpans).toEqual(expect.arrayContaining([
      expect.objectContaining({ coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } })
    ]));
  }
});

it.each([
  "Take 2 mL daily. Do not crush or chew 1 tablet",
  "Do not crush or chew 1 tablet. Take 2 mL daily",
  "Take 2 mL daily. Do not crush or chew 1 tablet every morning",
  "Do not crush or chew 1 tablet every morning. Take 2 mL daily",
  "Take 2 mL daily. Do not crush or take 1 tablet every morning",
  "Do not crush or take 1 tablet every morning. Take 2 mL daily",
  "Do not crush or chew 1 tablet at bedtime PRN pain. Take 2 mL daily",
  "Take 2 mL daily. Do not crush or chew 1 tablet at bedtime PRN pain"
])("keeps independent standing medicine and the complete warning in %s", source => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const { wire, rows } of views(result)) {
    expect(rows.flatMap(m => m.amounts ?? []).map(a => a.quantity)).toMatchObject([{ value: 2, unit: "mL" }]);
    expect(rows.every(m => !m.asNeeded)).toBe(true);
    expect(nextDueDoses(wire, when)).toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    const actions = rows.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
    const negative = actions.filter(a => a.polarity === "negate");
    expect(negative.map(a => a.predicate.lemma)).toEqual(["crush", source.includes("or chew") ? "chew" : "take"]);
    expect(negative[1].args.filter(a => a.role === "amount").map(a => a.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
    if (source.includes("PRN"))
      expect(negative[1].args.find(a => a.role === "manner" && a.asNeeded)?.components?.[0].coding?.code).toBe("22253000");
  }
});

it("retains a truly independent scheduled amount after a complete warning", () => {
  const result = parseSig("Do not crush. Chew 1 tablet every morning");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const { wire, rows } of views(result)) {
    expect(rows.flatMap(m => m.amounts ?? []).map(a => a.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
    expect(nextDueDoses(wire, when)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(rows.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"]]);
  }
});
