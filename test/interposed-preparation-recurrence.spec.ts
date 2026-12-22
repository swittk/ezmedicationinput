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

it("withholds only the authored bedtime position without narrowing its morning alternative", () => {
  const text = "Mix 1 packet with water every day then drink in the morning or at bedtime, hold the bedtime dose on Friday.";
  const parsed = parseSig(text);
  const serialized = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
  for (const input of serialized) {
    const dosage = structuredClone(input);
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(a => [a.schedule?.recurrence?.anchors, a.excludedWeekdays])).toEqual([
      [["MORN"], undefined], [["HS"], ["fri"]]
    ]);
    expect(() => calculateTotalUnits({ ...week, dosage })).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      const q = { ...week, dosage, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits(q)).toMatchObject({ totalUnits: i ? 6 : 7, unit: "packet" });
      const due = nextDueDoses(dosage, { ...q, limit: 7 });
      expect(due.includes("2027-01-08T" + (i ? "22:00:00" : "08:00:00") + "+00:00")).toBe(!i);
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

it("retains the alternating interval across both prepared event choices", () => {
  const source = "Shake well. Pour 2 mL into the palm every other day, then apply to the wound " +
    "in the morning or at bedtime, hold the morning dose on Tuesday.";
  for (const dosage of views(source)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(m => m.excludedWeekdays)).toEqual([["tue"], undefined]);
    for (const [i, row] of members.entries()) {
      expect(row.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "d", anchors: [i ? "HS" : "MORN"] });
      const choice = row.choice!;
      const q = { ...week, dosage, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits(q)).toMatchObject({ totalUnits: 8, unit: "mL" });
      const time = i ? "22:00:00" : "08:00:00";
      expect(nextDueDoses(dosage, { ...q, limit: 2 })).toEqual([
        "2027-01-04T" + time + "+00:00", "2027-01-06T" + time + "+00:00"
      ]);
    }
  }
});

it("skips the actual first Tuesday without reanchoring either prepared alternative", () => {
  const parsed = parseSig("Shake well. Pour 2 mL into the palm every other day, then apply to the wound " +
    "in the morning or at bedtime, hold the morning dose on Tuesday.");
  const start = "2027-01-05T00:00:00Z";
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = structuredClone(input);
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      const q = { ...week, from: start, orderedAt: start, dosage,
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits(q)).toMatchObject({ totalUnits: i ? 8 : 6, unit: "mL" });
      expect(nextDueDoses(dosage, { ...q, limit: 2 })).toEqual(i
        ? ["2027-01-05T22:00:00+00:00", "2027-01-07T22:00:00+00:00"]
        : ["2027-01-07T08:00:00+00:00", "2027-01-09T08:00:00+00:00"]);
    }
  }
});

it("retains the measured interval before a consuming action", () => {
  for (const dosage of views("Dissolve 1 tablet in water every 8 hours, then drink.")) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 21, unit: "tab" });
  }
});
