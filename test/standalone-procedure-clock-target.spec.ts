import { expect, it } from "vitest";
import { exactPointSchedule } from "../src/hpsg/schedule-recurrence";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it("keeps the positive procedure, target and both exact appointments without adding medication", () => {
  for (const input of views("Clean the face at 09:00 and 18:00.")) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.target?.coding?.[0].code).toBe("89545001");
    expect(row.schedule?.recurrence?.clocks).toEqual(["09:00:00", "18:00:00"]);
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(nextDueDoses(input, query)).toEqual(["2026-12-01T09:00:00+00:00", "2026-12-01T18:00:00+00:00"]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Clean [^.]+\.$/u);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/^ทำความสะอาด[^.]+\.$/u);
  }
});

it("does not publish a prohibition or an upper clock bound as an appointment", () => {
  for (const source of ["Do not wash the face at 08:00", "Wash the face before 08:00"])
    for (const input of views(source)) expect(nextDueDoses(input, query)).toEqual([]);
});

it("keeps the preparation's appointment out of the later medication's schedule and supply", () => {
  for (const input of views("Wash left elbow at 08:00. Apply 1 g to the right knee at 11:15.")) {
    const course = importCanonicalCourse(input), stage = course.stages[0];
    expect(stage.administrations).toHaveLength(2);
    const [wash, apply] = stage.administrations;
    expect(wash.target?.text).toBe("left elbow");
    expect(wash.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(wash.amounts ?? []).toHaveLength(0);
    expect(apply.target?.text).toBe("right knee");
    expect(apply.schedule?.recurrence?.clocks).toEqual(["11:15:00"]);
    expect(apply.amounts).toMatchObject([{quantity: {value: 1, unit: "g"}}]);
    expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T11:15:00+00:00"]);
    const drug = {...course, stages: [{...stage, administrations: [apply]}]};
    expect(nextDueDoses(drug, query)).toEqual(["2026-12-01T11:15:00+00:00", "2026-12-02T11:15:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" })).toMatchObject({totalUnits: 1, unit: "g"});
  }
});


it("separates annotations on a clock point from restrictions on its execution", () => {
  const clock = { timeOfDay: ["08:00:00"], sourceRanges: [{ start: 4, end: 9 }],
    clinicAnnotation: { display: "Morning round", locale: "en" } };
  expect(exactPointSchedule(clock)).toBe(true);
  expect(exactPointSchedule({ ...clock, unresolvedClock: { start: 16, end: 21 } })).toBe(false);
  expect(exactPointSchedule({ ...clock, countMax: 1 })).toBe(false);
  expect(exactPointSchedule({ ...clock, clockWindow: { start: "08:00:00", end: "10:00:00", endInclusive: true } })).toBe(false);
});
