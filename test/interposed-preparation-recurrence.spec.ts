import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", HS: "22:00" } };

function views(source: string) {
  const r = parseSig(source);
  expect(r.meta.leftoverText).toBeFalsy();
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]
    .map(v => JSON.parse(JSON.stringify(v)));
}

it.each([
  ["Dissolve 1 tablet in water twice daily, then drink", 1, "tab", "drink"],
  ["Pour 2 mL into the palm every day, then apply to the arm", 2, "mL", "apply"]
] as const)("distributes one daily count over both selected positions in %s", (lead, amount, unit, recipient) => {
  const source = lead + " in the morning and at bedtime, hold the morning dose on Tuesday.";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(a => a.excludedWeekdays)).toEqual([["tue"], undefined]);
    for (const row of rows) {
      const graph = row.syntax!.instructionGraph!;
      expect(graph.actions[1].predicate.lemma).toBe(recipient);
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      expect(row.schedule?.recurrence?.frequency).toBe(1);
    }
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 13 * amount, unit });
    expect(nextDueDoses(dosage, { ...week, limit: 3 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"
    ]);
  }
});

it.each([
  ["Mix 1 packet with water every day, then drink in the morning or at bedtime, hold the morning dose on Tuesday.", 6, 7],
  ["ละลายยา 1 เม็ดในน้ำวันเว้นวัน แล้วดื่มตอนเช้าหรือก่อนนอน", 4, 4]
] as const)("keeps the original period on exclusive choices after %s", (source, morning, bedtime) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      expect(calculateTotalUnits({ ...week, dosage, alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits)
        .toBe(i ? bedtime : morning);
    }
  }
});

it("preserves an independent measured application following a daily tablet", () => {
  for (const view of views("Take 1 tablet every day, then apply 1 mL to the wound twice daily.")) {
    const stages = importCanonicalCourse(view).stages;
    expect(stages).toHaveLength(2);
    expect(stages.map(s => s.administrations[0].amounts?.[0].quantity?.unit)).toEqual(["tab", "mL"]);
    expect(stages.map(s => s.administrations[0].schedule?.recurrence?.frequency)).toEqual([1, 2]);
  }
});
