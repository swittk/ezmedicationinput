import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
function views(source: string, options?: ParseOptions) {
  const r = parseSig(source, options);
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhirNext)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))));
}

it("keeps both independently stated infusion runtime ranges without inventing a medication quantity", () => {
  for (const course of views("Infuse for 30 minutes to 1 hour. Infuse for between 20 minutes and 2 hours.")) {
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(m => m.method?.text)).toEqual(["Infuse", "Infuse"]);
    for (const [i, m] of members.entries()) {
      expect(m.amounts?.length ?? 0).toBe(0);
      const recurrence = m.schedule?.recurrence, range = recurrence?.occurrenceDurationRange;
      expect(range).toMatchObject({ low: { value: i ? 20 : 30, unit: "min" }, high: { value: i ? 2 : 1, unit: "h" } });
      expect(recurrence?.courseLength).toBeUndefined();
      expect(recurrence?.count).toBe(i ? 1 : undefined);
    }
    // The paired range retains the existing single-occurrence time, NOT
    // an inferred prescription quantity or a computable medication supply.
    const due = nextDueDosesDetailed(course, query);
    expect(due.map(o => o.time)).toEqual(["2026-12-01T00:00:00+00:00"]);
    expect(due[0].administration.amounts?.length ?? 0).toBe(0);
    expect(() => calculateTotalUnits({ dosage: course, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(/quantity per administration is missing/i);
  }
});

it.each([false, true])("keeps the explicit volume and fixed daily time on their own infusion (measured first %s)", measuredFirst => {
  const parts = ["Infuse for 30 minutes to 1 hour.", "Infuse 100 mL at 08:00 daily."];
  const source = (measuredFirst ? parts.reverse() : parts).join(" ");
  for (const course of views(source)) {
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    const unmeasured = members[measuredFirst ? 1 : 0], measured = members[measuredFirst ? 0 : 1];
    expect(unmeasured.amounts?.length ?? 0).toBe(0);
    expect(unmeasured.schedule?.recurrence?.occurrenceDurationRange?.low?.value).toBe(30);
    expect(unmeasured.schedule?.recurrence?.clocks).toBeUndefined();
    expect(measured.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
    expect(measured.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(measured.schedule?.recurrence?.occurrenceDurationRange).toBeUndefined();
    const due = nextDueDosesDetailed(course, query);
    expect(due.map(row => row.administration.amounts?.[0].quantity?.value)).toEqual([100, 100, 100]);
  }
});

it("uses the selected caller runtime license instead of the matched verb's code", () => {
  for (const allowed of [true, false]) {
    const action = { ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"],
      i18n: {}, administrationDurationIntroducers: allowed ? ["for"] : [] };
    for (const course of views("Pump for 30 minutes to 1 hour", { instructionActionMap: { pump: action } })) {
      const member = course.stages[0].administrations[0], recurrence = member.schedule?.recurrence;
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(recurrence?.occurrenceDurationRange?.high?.value).toBe(allowed ? 1 : undefined);
      expect(recurrence?.courseLengthRange?.high?.value).toBe(allowed ? undefined : 1);
      expect(nextDueDosesDetailed(course, query)).toEqual([]);
    }
  }
});
