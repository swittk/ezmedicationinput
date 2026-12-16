import { expect, it } from "vitest";
import { evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["If dizzy, skip the 2.50 mL dose.", { kind: "state", name: "dizzy", expected: true }, { dizzy: true }, { dizzy: false }],
  ["If BP > 150, skip the 2.50 mL dose.", { kind: "measurement", name: "bp", operation: "gt", value: 150 }, { bp: 160 }, { bp: 130 }]
])("binds the original typed dose reference without making a dose: %s", (tail, predicate, meets, doesNotMeet) => {
  const standalone = parseSig(tail);
  expect(standalone.meta.leftoverText?.trim()).toBeFalsy();
  const target = standalone.meta.canonical.clauses[0]?.clinicalAdjuncts?.conditionTarget;
  expect(target?.dose).toMatchObject({ value: 2.5, unit: "mL" });
  const standaloneRows = importCanonicalCourse(standalone.meta.canonical.course!).stages
    .flatMap(stage => stage.administrations);
  for (const row of standaloneRows) expect(row.amounts ?? []).toHaveLength(0);
  const source = "Take 2.5 mL daily. " + tail;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText?.trim()).toBeFalsy();
  const start = "2026-12-07T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 1 };
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 2.5, unit: "mL" });
    expect(rows[0].predicate).toMatchObject({ kind: "not", condition: predicate });
    expect(nextDueDoses(wire, { ...query,
      evaluateCondition: condition => evaluateMedicationCondition(condition, meets) })).toEqual([]);
    expect(nextDueDoses(wire, { ...query,
      evaluateCondition: condition => evaluateMedicationCondition(condition, doesNotMeet) })).toHaveLength(1);
  }
});
