import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const inspect: ParseOptions = { instructionActionMap: { inspect: { code: "inspect", display: "Inspect",
  semanticClass: "observe", procedural: true, realizer: "object-duration", argumentParser: "object-duration" } } };

it.each([
  ["Inspect temperature once, take 2 tablets daily", inspect, "temperature", "once", 1],
  ["Inspect temperature once; take 2 tablets daily", inspect, "temperature", "once", 1],
  ["Observe for dizziness daily; take 2 tablets twice daily", undefined, "dizziness", "daily", 2],
  ["Check blood pressure daily, if needed take 2 tablets", undefined, "blood pressure", "daily", 0],
  ["Check blood pressure daily; take 2 tablets as needed", undefined, "blood pressure", "daily", 0],
  ["ตรวจความดันโลหิต วันละครั้ง, กิน 2 เม็ด เมื่อจำเป็น", undefined, "ความดันโลหิต", "วันละครั้ง", 0]
] as const)("keeps each action's timing across the registered boundary in %s", (text, options, object, time, frequency) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(s => s.administrations);
    const medication = rows.filter(row => row.amounts?.length);
    expect(medication).toHaveLength(1);
    expect(medication[0].amounts![0].quantity?.value).toBe(2);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toContainEqual(expect.objectContaining({ args: expect.arrayContaining([
      expect.objectContaining({ text: object }), expect.objectContaining({ role: "time", text: time })
    ]) }));
    if (frequency) {
      expect(medication[0].asNeeded).toBeFalsy();
      expect(medication[0].schedule?.recurrence?.frequency).toBe(frequency);
      expect(calculateTotalUnits({ ...query, dosage: course }).totalUnits).toBe(8 * frequency);
    } else {
      expect(medication[0].asNeeded).toBe(true);
      expect(medication[0].schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(course, query)).toEqual([]);
    }
  }
});

it("retains both independently named observations before a scheduled dose", () => {
  const parsed = parseSig("Check blood pressure, monitor glucose, take 1 tablet daily");
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const observations = course.stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(frame => frame.predicate.semanticClass === "observe");
    expect(observations.map(frame => frame.args[0].text)).toEqual(["blood pressure", "glucose"]);
    expect(calculateTotalUnits({ ...query, dosage: course }).totalUnits).toBe(4);
  }
});
