import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function representations(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Do not chew or swallow until dissolved", "swallow", "dissolved", false],
  ["Do not chew or swallow until fully dissolved", "swallow", "dissolved", false],
  ["Do not chew or swallow until a visible change", "swallow", "a visible change", false],
  ["ห้ามเคี้ยวหรือกลืนจนละลายหมด", "swallow", "dissolved", false],
  ["Do not chew or sipx until dissolved", "sipx", "dissolved", true]
] as const)("only shares a Result after its native Action closes: %s", (source, peer, result, custom) => {
  const parsed = parseSig(source, custom ? { instructionActionMap: { sipx: {
    display: "Sipx", code: "sipx", semanticClass: "ingest", argumentParser: "object-duration",
    procedural: true, adviceClauseHead: true
  } } } : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["chew", AdvicePolarity.Negate], [peer, AdvicePolarity.Negate]
    ]);
    expect(actions.map(action => action.args.filter(arg => arg.role === AdviceArgumentRole.Result)
      .map(arg => [arg.relation, arg.normalized ?? arg.text]))).toEqual([
        [["until", result]], [["until", result]]
      ]);
  }
});

it.each([
  ["Do not eat or drink until swelling goes down", "swelling goes down"],
  ["Do not eat or drink until pain improves", "pain improves"]
] as const)("retains the registered Result even on a route-bearing peer: %s", (source, result) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["eat-food", AdvicePolarity.Negate], ["drink", AdvicePolarity.Negate]
    ]);
    for (const action of actions) expect(action.args).toEqual([
      expect.objectContaining({ role: AdviceArgumentRole.Result, relation: "until", normalized: result })
    ]);
  }
});

it("retains every independent dose and both local Result actions over repeated sentences", () => {
  const instructions = [
    "Take 1 tablet daily; do not eat or drink until swelling goes down.",
    "Take 2 tablets daily; do not chew or swallow until dissolved."
  ];
  const script = [];
  for (let index = 0; index < 4; index++) script.push(instructions[0], instructions[1]);
  const parsed = parseSig(script.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(8);
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], first = index % 2 === 0;
      expect(row.amounts?.[0]?.quantity.value).toBe(first ? 1 : 2);
      expect(row.schedule?.recurrence?.frequency).toBe(1);
      expect(row.syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate)
        .map(action => [action.predicate.lemma, action.args.find(arg => arg.role === AdviceArgumentRole.Result)?.normalized]))
        .toEqual(first ? [["eat-food", "swelling goes down"], ["drink", "swelling goes down"]] :
          [["chew", "dissolved"], ["swallow", "dissolved"]]);
    }
  }
});

it("keeps the actual Result out of both neighboring medication schedules", () => {
  const parsed = parseSig("Take 1 tablet daily; do not chew or swallow until dissolved. Take 2 tablets daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([1, 1]);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate)
      .map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Result)?.normalized))).toEqual([
        ["dissolved", "dissolved"], undefined
      ]);
  }
});

it.each([
  ["Swallow until dissolved", "swallow", "dissolved"],
  ["Drink until swelling goes down", "drink", "swelling goes down"]
] as const)("retains an affirmative standalone Result without invented signed scope: %s", (source, lemma, result) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const actions = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe(lemma);
    expect(actions[0].polarity).not.toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Result))
      .toMatchObject({ relation: "until", normalized: result });
  }
});

it.each([2, 4, 8])("keeps %i hard-delimited signed groups with their own actual Result", count => {
  const clauses: string[] = [];
  for (let i = 0; i < count; i++) clauses.push(i % 2
    ? "Do not shake or dilute until first dose."
    : "Do not chew or swallow until dissolved.");
  const parsed = parseSig(clauses.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      const row = rows[i];
      expect(row.amounts).toBeFalsy();
      expect(row.schedule).toBeFalsy();
      const group = i % 2 ? ["shake", "dilute"] : ["chew", "swallow"];
      const target = i % 2 ? "first dose" : "dissolved";
      expect(row.syntax?.instructionGraph?.actions?.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === AdviceArgumentRole.Result).map(arg => arg.normalized ?? arg.text)])).toEqual([
        [group[0], AdvicePolarity.Negate, [target]], [group[1], AdvicePolarity.Negate, [target]]
      ]);
    }
  }
});

it("a real trailing recurrence is independent of the preceding complete Result", () => {
  const parsed = parseSig("Do not chew or swallow until dissolved. Do not shake or dilute twice daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.every(row => !row.schedule && !row.amounts?.length)).toBe(true);
    expect(rows[0].syntax?.instructionGraph?.actions?.map(action =>
      [action.predicate.lemma, action.polarity, action.args.map(arg => [arg.role, arg.normalized])])).toEqual([
      ["chew", AdvicePolarity.Negate, [["result", "dissolved"]]],
      ["swallow", AdvicePolarity.Negate, [["result", "dissolved"]]]
    ]);
    expect(rows[1].syntax?.instructionGraph?.actions?.map(action =>
      [action.predicate.lemma, action.polarity, action.args.map(arg => [arg.role, arg.normalized])])).toEqual([
      ["shake", AdvicePolarity.Negate, []], ["dilute", AdvicePolarity.Negate, [["time", "BID"]]]
    ]);
  }
});
