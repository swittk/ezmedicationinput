import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const due = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function wireViews(r: ReturnType<typeof parseSig>) {
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Do not swallow or chew 1 tablet every morning", "swallow", "chew", 1, "MORN"],
  ["Do not apply or chew 1 tablet every morning", "apply", "chew", 1, "MORN"],
  ["Do not swallow or take 1 tablet every morning", "swallow", "take", 1, "MORN"],
  ["Do not swallow or dissolve 2 tablets every morning", "swallow", "dissolve", 2, "MORN"],
  ["Do not swallow or dissolve 2 tablets at bedtime", "swallow", "dissolve", 2, "HS"],
  ["Do not crush or dissolve 2 tablets at bedtime", "crush", "dissolve", 2, "HS"]
] as const)("an undosed explicit negative Method governs its quantified peer: %s", (s, governor, peer, amount, time) => {
  const result = parseSig(s);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wireViews(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDoses(wire, due)).toEqual([]);
    const graph = rows.flatMap(r => r.syntax?.instructionGraph ?? []);
    const actions = graph.flatMap(g => g.actions);
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([[governor, "negate"], [peer, "negate"]]);
    expect(actions[1].args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(actions[1].args.find(arg => arg.role === "time")?.normalized).toBe(time);
    expect(graph.flatMap(g => g.connectorSpans ?? [])).toEqual(expect.arrayContaining([
      expect.objectContaining({ coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } })
    ]));
  }
});

it.each([
  ["Do not swallow. Chew 1 tablet every morning.", [1], ["swallow"]],
  ["Do not swallow or chew 1 tablet every morning. Take 2 mL daily.", [2], ["swallow", "chew"]]
] as const)("does not sign the independent command after a hard period: %s", (s, doses, negative) => {
  const result = parseSig(s);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wireViews(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(r => r.amounts ?? []).map(a => a.quantity.value)).toEqual(doses);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(actions.filter(a => a.polarity === "negate").map(a => a.predicate.lemma)).toEqual(negative);
  }
});

it("keeps each selected preparation Theme and Time on its own negative action", () => {
  const result = parseSig("Do not swallow or dissolve 1 tablet at bedtime. Take 2 mL daily. " +
    "Do not swallow or dissolve 2 tablets at bedtime. Take 3 mL daily.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wireViews(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => a.quantity)).toMatchObject([
      { value: 2, unit: "mL" }, { value: 3, unit: "mL" }
    ]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
      ["swallow", "negate"], ["dissolve", "negate"], ["swallow", "negate"], ["dissolve", "negate"]
    ]);
    const selected = actions.filter(a => a.predicate.lemma === "dissolve");
    for (let i = 0; i < selected.length; i++) {
      const unit = { value: i + 1, unit: "tab" };
      expect(selected[i].args.find(arg => arg.role === "theme")?.quantity).toMatchObject(unit);
      expect(selected[i].args.find(arg => arg.role === "amount")?.quantity).toMatchObject(unit);
      expect(selected[i].args.find(arg => arg.role === "time")?.normalized).toBe("HS");
    }
  }
});
