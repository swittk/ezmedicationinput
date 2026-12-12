import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const week = {
  from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  limit: 60, eventClock: { MORN: "07:15", HS: "21:45" }
};

it.each([
  ["Wash your hands as needed", "wash", "your hands", "ล้างมือ"],
  ["Clean the wound as needed", "clean", "the wound", "ทำความสะอาดแผล"]
])("keeps %s with the same measured action on every weekday branch", (step, verb, site, thai) => {
  const source = step + ". Take 1 tablet by mouth in the morning and at bedtime on Thursdays or Tuesdays, hold the bedtime dose on Tuesday.";
  const parsed = parseSig(source);
  const course = parsed.meta.canonical.course!;
  expect(parsed.longText.split(step)).toHaveLength(4);
  expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" }).split(thai)).toHaveLength(4);
  for (const view of [course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(3);
    const group = rows[0].choice!.groupId;
    const branches = new Set<string>();
    for (const row of rows) {
      expect(row.choice?.groupId).toBe(group);
      branches.add(row.choice!.branchId);
      expect(row.target).toBeUndefined();
      expect(row.asNeeded).toBeFalsy();
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
      const action = row.syntax!.instructionGraph!.actions[0];
      expect(action.predicate.lemma).toBe(verb);
      expect(action.span).toEqual({ start: 0, end: step.length });
      expect(action.args.map(a => [a.role, a.text])).toEqual([["site", site], ["manner", "as needed"]]);
    }
    const times = [], totals = [];
    for (const branch of branches) {
      const options = { ...week, alternativeChoices: { [group]: branch } };
      times.push(nextDueDosesDetailed(dosage, options).filter(p => p.time < "2027-01-11").map(p => p.time.slice(8, 16)));
      totals.push(calculateTotalUnits({ ...options, dosage }).totalUnits);
    }
    expect(times).toEqual([["07T07:15", "07T21:45"], ["05T07:15"]]);
    expect(totals).toEqual([2, 1]);
  }
});

it("shares a single preparation across clock alternatives without moving the Site onto the medication", () => {
  const parsed = parseSig("Clean the wound as needed. Take 2 capsules at 08:00 on Tuesday or at 19:00 on Thursday.");
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    expect(row.syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("clean");
    expect(row.target).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
  }
});
