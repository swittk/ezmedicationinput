import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function checkMeasuredWarning(source: string, amount: number, first: string, second: string) {
  const p = parseSig(source);
  const timing = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
  };
  for (const dosage of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const before = structuredClone(dosage);
    const rows = [];
    for (const stage of importCanonicalCourse(dosage).stages) rows.push(...stage.administrations);
    const doses = amount === 1 ? [1, 2] : [2, 1];
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(doses);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    const warnings = rows.map(row => (row.syntax?.instructionGraph?.actions ?? [])
      .filter(a => a.polarity === "negate").map(a => [a.predicate.lemma, a.force,
        a.args.map(arg => [arg.role, arg.quantity?.value, arg.quantity?.unit])]));
    expect(warnings).toEqual([[[first, "warning", []], [second, "warning", [["amount", amount, "tab"]]]], []]);
    expect(() => nextDueDoses(dosage, { ...timing, limit: 2 })).toThrow(
      expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const c = row.choice!;
      const opts = { ...timing, alternativeChoices: { [c.groupId]: c.branchId } };
      expect(nextDueDoses(dosage, { ...opts, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...opts, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2 * doses[i], unit: "tab", quantityKind: "scheduled" });
    }
    expect(dosage).toEqual(before);
  }
}

it("keeps both negated manipulations on the earlier one-tablet alternative", () => {
  checkMeasuredWarning("Take 1 tablet daily or take 2 tablets daily; do not crush or chew 1 tablet", 1, "crush", "chew");
});

it("resolves the two-tablet warning even when both verb and dose orders reverse", () => {
  checkMeasuredWarning("Take 2 tablets daily or take 1 tablet daily; do not chew or crush 2 tablets", 2, "chew", "crush");
});

it("selects the same measured recipient for a shared Thai prohibition", () => {
  checkMeasuredWarning("รับประทาน 1 เม็ด วันละครั้ง หรือรับประทาน 2 เม็ด วันละครั้ง; ห้ามบดหรือเคี้ยว 1 เม็ด", 1, "crush", "chew");
});
