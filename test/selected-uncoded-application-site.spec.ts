import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15" } };
const source = "Pour 2 mL into your palm and rub onto your scalp ";
const monday = "2027-01-04T07:15:00+00:00";
const exact = "2027-01-04T08:00:00+00:00";
const friday = "2027-01-08T08:00:00+00:00";

function views(time: string) {
  const r = parseSig(source + time, { locale: "en" });
  expect(r.meta.leftoverText).toBeFalsy();
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]
    .map(v => JSON.parse(JSON.stringify(v)));
}

it.each([
  { time: "at 08:00 in the morning on Monday.", due: [exact], amount: 2, sites: ["scalp"] },
  { time: "in the morning on Monday and at 08:00 on Monday.", due: [monday, exact], amount: 4, sites: ["scalp"] },
  { time: "in the morning on Monday. Apply 1 mL to your arm on Friday at 08:00.", due: [monday, friday], amount: 3, sites: ["scalp", "arm"] }
])("keeps the governed Site with the recipient of the prepared dose $time", ({ time, due, amount, sites }) => {
  for (const dosage of views(time)) {
    const before = JSON.stringify(dosage);
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.syntax?.site?.text)).toEqual(sites);
    const primary = rows[0], graph = primary.syntax!.instructionGraph!;
    expect(primary.syntax?.site?.text).toBe("scalp");
    expect(primary.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub"]);
    expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("your palm");
    expect(graph.actions[1].args.find(a => a.role === "site")?.text).toBe("your scalp");
    if (rows.length > 1) {
      expect(rows[1].syntax?.site?.text).toBe("arm");
      expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mL" });
    }
    expect(nextDueDoses(dosage, { ...week, limit: due.length })).toEqual(due);
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: amount, unit: "mL" });
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("allocates the same prepared application to either selected weekday", () => {
  for (const dosage of views("in the morning on Monday or at 08:00 on Friday.")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, row] of rows.entries()) {
      expect(row.syntax?.site?.text).toBe("scalp");
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      const { groupId, branchId } = row.choice!;
      const opts = { ...week, alternativeChoices: { [groupId]: branchId } };
      expect(nextDueDoses(dosage, { ...opts, limit: 1 })).toEqual([index ? friday : monday]);
      expect(calculateTotalUnits({ ...opts, dosage })).toMatchObject({ totalUnits: 2, unit: "mL" });
    }
  }
});

it("keeps PRN on the measured application and counts only maximum supply", () => {
  for (const dosage of views("twice daily if needed for itching.")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.site?.text).toBe("scalp");
    const due = nextDueDosesDetailed(dosage, { ...week, limit: 2 });
    expect(due).toHaveLength(2);
    expect(due.every(d => d.asNeeded && d.administration.amounts?.[0].quantity?.value === 2)).toBe(true);
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
  }
});
