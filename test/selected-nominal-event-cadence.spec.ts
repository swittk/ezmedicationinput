import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const options = { instructionActionMap: { inspect: { code: "inspect", display: "Inspect", semanticClass: "observe",
  procedural: true, realizer: "object-duration" as const, argumentParser: "object-duration" as const } } };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 12 };

it.each([
  ["Check blood pressure every 6 hours before exercise", "blood pressure", "every 6 hours", "before", "exercise", 0],
  ["Inspect heart rate twice after exercise", "heart rate", "twice", "after", "exercise", 0],
  ["ตรวจความดันโลหิต ทุก 6 ชั่วโมง ก่อนออกกำลังกาย", "ความดันโลหิต", "ทุก 6 ชั่วโมง", "before", "ออกกำลังกาย", 0],
  ["Check blood pressure once before exercise", "blood pressure", "once", "before", "exercise", 0],
  ["Inspect temperature once before exercise and take 1 tablet daily", "temperature", "once", "before", "exercise", 4],
  ["Take 1 tablet now, check glucose twice after exercise", "glucose", "twice", "after", "exercise", 1],
] as const)("keeps the count and relative activity on the same procedure: %s", (text, object, cadence, relation, activity, count) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    const selected = frames.find(frame => frame.predicate.semanticClass === "observe");
    expect(selected?.args).toMatchObject([
      { role: "object", text: object }, { role: "time", text: cadence },
      { role: "activity", relation, text: activity, conceptId: "exercise" }
    ]);
    const due = nextDueDoses(input, query).filter(time => Date.parse(time) < Date.parse("2027-01-05T00:00:00Z"));
    expect(due).toHaveLength(count);
    if (count) expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(count);
  }
});
