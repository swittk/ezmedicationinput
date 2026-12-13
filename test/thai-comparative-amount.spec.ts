import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 5, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  expect(result.fhirNext.renderedInstruction).toBe(source);
  return [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext),
    structuredClone(toFhirR5Dosages(result.fhir, result.course))];
}

it.each([
  ["ห้ามกินเกิน 2 เม็ดทุกวัน", undefined],
  ["อย่ากินเกิน 2 เม็ดทุกวัน", undefined],
  ["ห้ามกินเกิน 2 ลูนาทุกวัน", { unitMap: { ลูนา: "tab" } }]
] as const)("selects one comparative Amount on the negative action in %s", (source, options) => {
  for (const dosage of forms(source, options)) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    const action = member.syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe("negate");
    expect(action?.args.map(arg => arg.role)).toEqual(["amount", "time"]);
    expect(action?.args[0].quantity).toMatchObject({ comparator: ">", value: 2, unit: "tab" });
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Do not take more than 2 tablets once daily.");
  }
});

it.each([["เกิน", ">"], ["มากกว่า", ">"], ["ไม่เกิน", "<="], ["ไม่ เกิน", "<="]])(
  "distinguishes a lower bound from the longest upper-bound phrase %s", (operator, comparator) => {
    for (const dosage of forms("กิน" + operator + " 2 เม็ดทุกวัน")) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, comparator });
      const supply = () => calculateTotalUnits({ ...query, dosage });
      if (comparator === ">") expect(supply).toThrow(expect.objectContaining({ code: "dose-amount-lower-bound" }));
      else expect(supply().totalUnits).toBe(8);
    }
  });

it("keeps the liquid limit on its own action after an immediate dose", () => {
  for (const dosage of forms("รับประทาน 1 เม็ดทันที, ห้ามรับประทานเกิน 5 มล. วันละครั้ง")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[0].quantity)
      .toMatchObject({ value: 5, comparator: ">", unit: "mL" });
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
