import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, durationValue: 7, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" } };
const source = "Dissolve 1 tablet in water and drink in the morning and at bedtime on Monday and Wednesday. " +
  "Hold the bedtime dose if pulse < 60.";
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function expectPreparedHold(text: string, follow = false) {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const next = copy(parsed.fhirNext);
  for (const view of [copy(parsed.meta.canonical.course!), copy(parsed.fhir), next, toFhirR5Dosages(next)]) {
    const members = importCanonicalCourse(view).stages.flatMap(s => s.administrations);
    const morning = members.find(m => m.schedule?.recurrence?.anchors?.includes("MORN"));
    const bedtime = members.find(m => m.schedule?.recurrence?.anchors?.includes("HS"));
    expect(morning?.predicate).toBeUndefined();
    expect(bedtime?.predicate).toMatchObject({ kind: "not",
      condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 } });
    for (const row of [morning, bedtime]) {
      expect(row?.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row?.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed"]);
      const actions = row?.syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(a => a.predicate.lemma)).toEqual(row === bedtime ?
        (follow ? ["dissolve", "drink", "hold", "call"] : ["dissolve", "drink", "hold"]) : ["dissolve", "drink"]);
      expect(actions[0]?.args.some(a => a.role === "substance" && a.text === "water")).toBe(true);
    }
    for (const pulse of [50, 60]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { pulse });
      const due = pulse < 60 ? ["2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00"] :
        ["2027-01-04T08:00:00+00:00", "2027-01-04T22:00:00+00:00",
         "2027-01-06T08:00:00+00:00", "2027-01-06T22:00:00+00:00"];
      expect(nextDueDoses(view, { ...query, evaluateCondition, limit: due.length })).toEqual(due);
      expect(calculateTotalUnits({ ...query, evaluateCondition, dosage: view })).toMatchObject({
        totalUnits: due.length, unit: "tab"
      });
    }
  }
}

it("retains the original shared weekday daughter and guards only the bedtime preparation", () => {
  expectPreparedHold(source);
});

it("retains the original follow-up only with the selected bedtime guard", () => {
  expectPreparedHold(source + " Call the clinic.", true);
});

it("keeps a governed Monday restriction on bedtime and not on the morning or Wednesday", () => {
  const parsed = parseSig(source.replace("if pulse < 60", "on Monday"));
  expect(parsed.meta.leftoverText).toBeFalsy();
  const next = copy(parsed.fhirNext);
  for (const view of [copy(parsed.meta.canonical.course!), copy(parsed.fhir), next, toFhirR5Dosages(next)]) {
    const rows = importCanonicalCourse(view).stages.flatMap(s => s.administrations);
    const morning = rows.find(row => row.schedule?.recurrence?.anchors?.includes("MORN"));
    const bedtime = rows.find(row => row.schedule?.recurrence?.anchors?.includes("HS"));
    expect(morning?.excludedWeekdays).toBeUndefined();
    expect(bedtime?.excludedWeekdays).toEqual(["mon"]);
    expect(morning?.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed"]);
    expect(bedtime?.schedule?.recurrence?.dayOfWeek).toEqual(["wed"]);
    expect(nextDueDoses(view, { ...query, limit: 3 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00", "2027-01-06T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});
