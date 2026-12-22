import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const week = { from: start, orderedAt: start, durationValue: 7, durationUnit: "d" as const,
  timeZone: "UTC", eventClock: { HS: "22:00" } };

function views(source: string, locale: "en" | "th") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(raw => importCanonicalCourse(JSON.parse(JSON.stringify(raw))));
}

it.each([
  ["en", "Lie down for 12 minutes twice daily or take 2 capsules at bedtime.", "lie-down", 12],
  ["th", "ทิ้งไว้ 7 นาทีวันละสองครั้งหรือรับประทาน 2 เม็ดวันละครั้ง", "leave", 7]
] as const)("keeps %s procedure timing inside the unmeasured alternative", (locale, source, lemma, minutes) => {
  for (const course of views(source, locale)) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [procedure, dose] = rows;
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma }, args: [
      { role: "duration", quantity: { value: minutes, unit: "min" } }, { role: "time", normalized: "BID" }
    ] }]);
    expect(procedure.amounts).toBeUndefined();
    expect(procedure.schedule).toBeUndefined();
    expect(dose.amounts?.[0].quantity.value).toBe(2);
    expect(dose.choice?.groupId).toEqual(procedure.choice?.groupId);
    expect(dose.choice?.branchId).not.toEqual(procedure.choice?.branchId);
    expect(() => nextDueDoses(course, week)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const choice = dose.choice!;
    expect(calculateTotalUnits({ dosage: course, ...week, alternativeChoices: { [choice.groupId]: choice.branchId } }))
      .toMatchObject({ totalUnits: 14, quantityKind: "scheduled" });
  }
});

it("keeps the elapsed procedure before both medication clocks", () => {
  const text = "Leave on for 8 minutes once daily then take 2 tablets at 08:00 and at 20:00.";
  for (const course of views(text, "en")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [dose] = rows;
    expect(dose.choice).toBeUndefined();
    expect(dose.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 8, unit: "min" } }, { role: "time", normalized: "QD" }
    ]);
    expect(dose.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    expect(nextDueDoses(course, { ...week, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...week, dosage: course })).toMatchObject({ totalUnits: 28, unit: "tab" });
  }
});

it("keeps a fronted condition on the measured sequence", () => {
  const text = "If dizzy, leave on for 7 minutes twice daily, then take 2 tablets daily.";
  for (const course of views(text, "en")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 7, unit: "min" } }, { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: course })).toMatchObject({ totalUnits: 14, quantityKind: "maximum" });
  }
});

it("does not give a Thai tablet the procedure's frequency", () => {
  for (const course of views("ทิ้งไว้ 7 นาทีวันละสองครั้งแล้วรับประทาน 1 เม็ด", "th")) {
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 7, unit: "min" } }, { role: "time", normalized: "BID" }
    ]);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(nextDueDoses(course, week)).toEqual([]);
  }
});
