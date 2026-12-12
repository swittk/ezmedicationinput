import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("selects the prepared amount at both events and excludes only the authored morning", () => {
  const source = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound " +
    "in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.excludedWeekdays)).toEqual([["tue"], undefined]);
    for (const member of members) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      const actions = member.syntax?.instructionGraph?.actions;
      expect(actions?.slice(0, 4).map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
      expect(actions?.[1].args.some(a => a.text === "the palm")).toBe(true);
      expect(actions?.[3].args.some(a => a.text === "the wound")).toBe(true);
    }
    expect(nextDueDoses(input, { ...week, limit: 3 })).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 6, unit: "mL" });
  }
});

it("retains both clocks on both days after an independent rinse", () => {
  const source = "Rinse the wound, then apply to the wound at 08:00 and 20:00 on Tuesdays and Thursdays.";
  for (const input of views(source)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({
      clocks: ["08:00:00", "20:00:00"], dayOfWeek: ["tue", "thu"]
    });
    expect(member.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("rinse");
  }
});

it("keeps the authored local Thai preparation actions in order", () => {
  const source = "เขย่าขวด แล้วเทลงฝ่ามือ แล้วถูให้เกิดฟอง";
  for (const input of views(source)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions.map(a => a.sourceText)).toEqual([
      "เขย่าขวด", "เทลงฝ่ามือ", "ถูให้เกิดฟอง"
    ]);
    expect(member.schedule).toBeUndefined();
  }
});
