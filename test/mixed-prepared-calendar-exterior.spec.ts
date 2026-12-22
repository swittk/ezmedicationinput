import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "07:15" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 8 };
const prepared = "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday and at 08:00 on Friday.";
const standing = "Give 3 mL at 18:00 on Friday.";
const mon = ["2027-01-04T07:15:00+00:00", 2];
const fri = ["2027-01-08T08:00:00+00:00", 2];
const later = ["2027-01-08T18:00:00+00:00", 3];
function views(text: string, complete = true) {
  const p = parseSig(text, { locale: "en" });
  if (complete) expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(form =>
    JSON.parse(JSON.stringify(form)) as typeof form);
}
type Course = ReturnType<typeof views>[number];
function due(course: Course, options = query) {
  return nextDueDosesDetailed(course, options).filter(row => row.time < "2027-01-11").map(row =>
    [row.time, row.administration.amounts?.[0].quantity?.value]);
}

it.each([prepared + " " + standing, standing + " " + prepared])(
  "retains both positions of the prepared administration beside the independent measured dose: %s", source => {
    for (const course of views(source)) {
      expect(due(course)).toEqual([mon, fri, later]);
      expect(calculateTotalUnits({ ...query, dosage: course })).toMatchObject({ totalUnits: 7, unit: "mL" });
    }
  }
);

it("holds the original Friday morning prepared dose without holding the independent Friday 3 mL", () => {
  for (const course of views(prepared + " Hold on Friday if pulse <60. " + standing)) {
    for (const pulse of [50, 65]) {
      const queried: string[] = [];
      const options = { ...query, evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0], time: string) => {
        if (time < "2027-01-11") queried.push(time);
        return evaluateMedicationCondition(predicate, { pulse });
      } };
      expect(due(course, options)).toEqual(pulse < 60 ? [mon, later] : [mon, fri, later]);
      expect(new Set(queried)).toEqual(new Set([fri[0]]));
      expect(calculateTotalUnits({ ...options, dosage: course }).totalUnits).toBe(pulse < 60 ? 5 : 7);
    }
  }
});

it("requires the authored alternative selection without removing the independent dose", () => {
  for (const course of views(prepared.replace("and at 08:00", "or at 08:00") + " " + standing)) {
    expect(() => due(course)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const choices = importCanonicalCourse(course).stages.flatMap(s => s.administrations).flatMap(d => d.choice ? [d.choice] : []);
    expect(choices).toHaveLength(2);
    for (const [i, choice] of choices.entries()) {
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(due(course, options)).toEqual([i === 0 ? mon : fri, later]);
      expect(calculateTotalUnits({ ...options, dosage: course }).totalUnits).toBe(5);
    }
  }
});

it.each([prepared.replace("your palm", "waste"), "Do not pour" + prepared.slice(4)])(
  "does not donate a dose from an opaque or signed preparation: %s", earlier => {
    for (const course of views(earlier + " " + standing, false)) {
      expect(due(course)).toEqual([later]);
      expect(calculateTotalUnits({ ...query, dosage: course }).totalUnits).toBe(3);
    }
  }
);

it("leaves the independently measured Friday dose mandatory beside both prepared PRN positions", () => {
  const source = prepared.slice(0, -1) + " if needed for itching. " + standing;
  for (const course of views(source)) {
    expect(due(course)).toEqual([mon, fri, later]);
    const rows = nextDueDosesDetailed(course, query).filter(row => row.time < "2027-01-11");
    expect(rows.map(r => Boolean(r.asNeeded))).toEqual([true, true, false]);
    expect(calculateTotalUnits({ ...query, dosage: course })).toMatchObject({
      totalUnits: 7, unit: "mL", quantityKind: "maximum"
    });
  }
});
