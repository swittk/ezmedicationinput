import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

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
  const prefix = "Take 1 tablet at 8 am and 9 pm. Call the clinic 8 pm to 10 pm if";
  const p = parseSig(prefix + " dizzy.");
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const wireCopy = <T>(wire: T): T => JSON.parse(JSON.stringify(wire));
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(wireCopy(p.fhirNext))]) {
    const order = wireCopy(wire);
    const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(row.conditionTarget).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toEqual([expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "call" }),
      args: [expect.objectContaining({ conceptId: "clinic" }),
        expect.objectContaining({ role: "time", normalized: "20:00–22:00" })]
    })]);
    expect(graph?.relations?.filter(link => link.kind === "if")).toEqual([expect.objectContaining({
      toActionIndex: 0, condition: expect.objectContaining({ coding: expect.objectContaining({ code: "404640003" }) })
    })]);
    for (const value of [false, true]) {
      const clinical = { ...query, evaluateCondition: () => value };
      expect(nextDueDosesDetailed(order, { ...clinical, limit: 2 }).map(due =>
        [due.time.slice(11, 16), due.administration.amounts?.[0].quantity?.value])).toEqual([["08:00", 1], ["21:00", 1]]);
      expect(calculateTotalUnits({ ...clinical, dosage: order }).totalUnits).toBe(14);
    }
  }

  // An unanswered IF is still open; the complete-looking prefix cannot
  // publish an unconditional Call or attach its window to the tablet.
  const incomplete = parseSig(prefix + ".");
  expect(incomplete.meta.leftoverText).toContain("Call the clinic 8 pm to 10 pm if");
  for (const wire of [incomplete.meta.canonical.course!, incomplete.fhir, incomplete.fhirNext, toFhirR5Dosages(wireCopy(incomplete.fhirNext))]) {
    const rows = importCanonicalCourse(wireCopy(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions ?? []).toEqual([]);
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
