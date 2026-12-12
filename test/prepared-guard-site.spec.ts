import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15" }, limit: 3 };

it.each([
  {
    source: "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday and at 08:00 on Monday, hold on Friday if pulse <55.",
    unresolved: true, amount: 2, times: ["2027-01-04T07:15:00+00:00", "2027-01-04T08:00:00+00:00"]
  },
  {
    source: "Pour 3 mL into your palm and rub onto your scalp in the morning on Friday. Hold on Friday if pulse <55.",
    unresolved: false, amount: 3, times: ["2027-01-08T07:15:00+00:00"]
  }
])("keeps the prepared amount on its recipient across a separate hold in $source", ({ source, unresolved, amount, times }) => {
  const result = parseSig(source, { locale: "en" });
  const unchanged = JSON.stringify(result);
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.warnings).toEqual(unresolved ? [expect.stringContaining("Unresolved medication-condition target")] : []);
  const predicate = { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 55 } };
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const before = JSON.stringify(view), input = JSON.parse(before), course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const [dose] = course.stages[0].administrations;
    expect(dose.syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub", "hold"]);
    expect(dose.syntax?.site?.text).toBe("scalp");
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
    if (unresolved) {
      expect(dose.predicate).toBeUndefined();
      expect(dose.conditionAllocationUnresolved).toBe(true);
      expect(dose.conditionTarget).toMatchObject({ allocationUnresolved: true, excludedWeekdays: ["fri"], condition: predicate });
    } else {
      expect(dose.predicate).toMatchObject(predicate);
      expect(dose.conditionTarget).toBeUndefined();
      expect(dose.conditionAllocationUnresolved).toBeFalsy();
    }
    expect(projectCanonicalCourse(course).fhir).toHaveLength(1);
    const due = nextDueDosesDetailed(input, week).filter(e => e.time < "2027-01-11");
    expect(due.map(e => e.time)).toEqual(times);
    for (const { administration } of due) {
      expect(administration.method?.text).toBe("Rub");
      expect(administration.target?.text).toBe("scalp");
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
    }
    expect(calculateTotalUnits({ ...week, dosage: input }).totalUnits).toBe(amount * times.length);
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(result)).toBe(unchanged);
});
