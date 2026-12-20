import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet at 09:00; call the clinic", "call", "clinic"],
  ["Take 1 tablet at 09:00; notify your doctor", "notify", "doctor"]
] as const)("attaches the selected undosed follow-up to its own recipient: %s", (source, lemma, recipient) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toEqual([expect.objectContaining({
      predicate: expect.objectContaining({ lemma }),
      args: [expect.objectContaining({ conceptId: recipient })]
    })]);
    const from = "2027-01-01T00:00:00Z";
    const due = nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC", limit: 1 });
    expect(due.map(item => [item.time.slice(11, 16), item.administration.amounts?.[0].quantity?.value]))
      .toEqual([["09:00", 1]]);
  }
});

it("keeps a timed follow-up's dependency out of the medication clocks", () => {
  const p = parseSig("Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm on Friday.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    const action = rows[0].syntax?.instructionGraph?.actions[0];
    expect(action?.predicate.lemma).toBe("call");
    expect(action?.args.map(arg => arg.text)).toEqual(["the clinic", "Friday", "8 pm to 10 pm"]);
  }
});

it("does not detach a condition from an otherwise complete follow-up prefix", () => {
  const p = parseSig("Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm if dizzy.");
  expect(p.meta.leftoverText).toContain("Call the clinic 8 pm to 10 pm if dizzy");
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toEqual([]);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
  }
});

it.each([
  [",", "call the clinic", "call", "if"],
  [";", "notify your doctor", "notify", "unless"]
])("keeps the condition after %s on %s without conditioning the tablet", (delimiter, tail, lemma, relation) => {
  const parsed = parseSig(`Take 1 tablet at 09:00${delimiter} ${tail} ${relation} dizzy.`);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([lemma]);
    expect(graph.relations?.filter(item => item.kind === "if" || item.kind === "unless"))
      .toMatchObject([{ kind: relation, toActionIndex: 0, condition: { coding: { code: "404640003" } } }]);
    const from = "2027-01-01T00:00:00Z";
    const due = nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC", limit: 1 });
    expect(due.map(item => [item.time.slice(11, 16), item.administration.amounts?.[0].quantity?.value]))
      .toEqual([["09:00", 1]]);
  }
});

it("keeps a weekday and eye on the measured dose when only the follow-up is conditional", () => {
  const parsed = parseSig("Use 1 drop in the right eye every morning on Wednesday then call the clinic if dizzy.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(row.target?.text).toBe("right eye");
    expect(row.schedule?.recurrence?.dayOfWeek).toEqual(["wed"]);
    expect(row.asNeeded).not.toBe(true);
    expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
    expect(row.syntax?.instructionGraph?.relations).toMatchObject([
      { kind: "then", toActionIndex: 0 }, { kind: "if", toActionIndex: 0 }
    ]);
  }
});
