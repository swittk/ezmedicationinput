import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const options = { instructionActionMap: { inspect: { code: "inspect", display: "Inspect", semanticClass: "observe",
  procedural: true, realizer: "object-duration" as const, argumentParser: "object-duration" as const } } };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 12 };

it.each([
  ["Check blood pressure if needed daily before exercise", "blood pressure", "daily", "exercise", 0],
  ["Inspect heart rate if needed daily after exercise", "heart rate", "daily", "exercise", 0],
  ["ตรวจความดันโลหิต ถ้าจำเป็น ทุกวัน ก่อนออกกำลังกาย", "ความดันโลหิต", "ทุกวัน", "ออกกำลังกาย", 0],
  ["Check blood pressure if needed daily before exercise and take 1 tablet daily", "blood pressure", "daily", "exercise", 4],
  ["Take 1 tablet daily and check blood pressure if needed daily before exercise", "blood pressure", "daily", "exercise", 4],
] as const)("keeps conditional Time and Event on the chosen procedure: %s", (text, object, cadence, event, count) => {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    const graph = rows.find(row => row.syntax?.instructionGraph)?.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].args.map(a => [a.role, a.text])).toEqual([["object", object], ["time", cadence], ["activity", event]]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { conceptId: "needed" } }]);
    const due = nextDueDoses(input, query).filter(time => Date.parse(time) < Date.parse("2027-01-05T00:00:00Z"));
    expect(due).toHaveLength(count);
    if (count) expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(count);
  }
});

it("keeps the conditions on both original actions", () => {
  const p = parseSig("Check glucose if needed and inspect pulse if needed", options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.args[0].text])).toEqual([["check", "glucose"], ["inspect", "pulse"]]);
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
    expect(nextDueDoses(input, query)).toHaveLength(0);
  }
});
