import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
it.each([
  ["Do not take 1 tablet or take 2 tablets at 8 am", "take", "tab", undefined, "08:00:00"],
  ["Do not take 1 tablet at 6 am or give 2 mL at 8 am", "give", "mL", "06:00:00", "08:00:00"],
  ["Do not give 1 mL or give 2 mL every 8 hours", "give", "mL", undefined, "Q8H"],
  ["ห้ามรับประทาน 1 เม็ด หรือรับประทาน 2 เม็ด เวลา 08:00", "take", "tab", undefined, "08:00:00"],
] as const)("preserves each original warning's Amount and local Time: %s", (input, lemma, unit, leftTime, rightTime) => {
  const p = parseSig(input);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].schedule).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ polarity: "negate" }, { polarity: "negate", predicate: { lemma } }]);
    const [left, right] = graph!.actions;
    expect(left.args.find(a => a.role === "amount")?.quantity?.value).toBe(1);
    expect(right.args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 2, unit });
    expect(left.args.filter(a => a.role === "time").map(a => a.normalized)).toEqual(leftTime ? [leftTime] : []);
    expect(right.args.filter(a => a.role === "time").map(a => a.normalized)).toEqual([rightTime]);
    expect(graph?.connectorSpans).toMatchObject([{coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }}]);
  }
});
it("leaves an unsigned measured alternative executable", () => {
  const p = parseSig("Take 1 tablet or take 2 tablets daily");
  for (const form of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[1].schedule?.recurrence).toMatchObject({frequency: 1, period: 1, periodUnit:"d"});
  }
});
