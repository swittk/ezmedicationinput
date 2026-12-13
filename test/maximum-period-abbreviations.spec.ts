import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวด ไม่เกิน 2 เม็ด ต่อ 24 ชั่วโมง", 1, "tab", 6, true],
  ["กิน 1 เม็ด ทุก 6 ชม. เมื่อปวด ไม่เกิน 2 เม็ดต่อ 24 ชม.", 1, "tab", 6, true],
  ["กิน 1 ลูนา ทุก 6 ชั่วโมง ไม่เกิน 2 ลูนา ต่อ 24 ชั่วโมง", 1, "tab", 6, false],
  ["รับประทาน 5 มล. ทุก 4 ชั่วโมง ไม่เกิน 10 มล. ต่อ 24 ชั่วโมง", 5, "mL", 4, false],
  ["Take 5 mg every 4 hours, max 10 mg. per 24 hours", 5, "mg", 4, false]
] as const)("retains the numeric cap period without closing the course in %s", (source, value, unit, hour, prn) => {
  for (const dosage of forms(source, { unitMap: { ลูนา: "tab" } })) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value, unit });
    expect(!!row.asNeeded).toBe(prn);
    expect(row.limits).toMatchObject([{ scope: "period", amount: { value: value * 2 }, period: { value: 24 } }]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDoses(dosage, query).map(d => d.slice(8, 13))).toEqual(["01T00", "01T0" + hour, "02T00", "02T0" + hour]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(value * 4);
  }
});

it("keeps a counted maximum separate from a lifetime allowance", () => {
  for (const dosage of forms("กิน 1 เม็ด ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง ต่อ 24 ชั่วโมง")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 2, period: 24, periodUnit: "h" });
    expect(nextDueDoses(dosage, query)[2]).toBe("2027-01-02T00:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it("preserves a postposed indication between a dotted amount and a separate maximum", () => {
  for (const dosage of forms("รับประทาน 5 มล. ถ้าปวด ไม่เกิน 10 มล. ต่อวัน")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(row.asNeeded).toBe(true);
    expect(row.limits?.[0].amount?.value).toBe(10);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["per day", "a day"])("keeps an explicit %s denominator after a dotted unit", phrase => {
  for (const dosage of forms("Take 5 mL every 6 hours max 10 mL. " + phrase)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.limits).toMatchObject([{ scope: "period", amount: { value: 10 }, period: { value: 1 } }]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 20, unit: "mL" });
  }
  for (const dosage of forms("Take 5 mL. if pain max 10 mL. " + phrase)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(row.asNeeded).toBe(true);
    expect(row.limits?.[0].amount?.value).toBe(10);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});
