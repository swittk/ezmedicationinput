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

const bounded = "กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้าเวียนศีรษะ ";
it.each([
  ["ไม่เกินวันละ 2 ครั้ง", 2, "d", 4],
  ["วันละไม่เกิน 2 ครั้ง", 2, "d", 4],
  ["ไม่เกินวันละสองครั้ง", 2, "d", 4],
  ["ไม่เกินวันละ๒ครั้ง", 2, "d", 4],
  ["ไม่เกินวันละครั้ง", 1, "d", 2],
  ["สัปดาห์ละไม่เกิน 2 ครั้ง", 2, "wk", 2],
  ["ไม่เกินเดือนละ 2 ครั้ง", 2, "mo", 2],
  ["ไม่เกิน 2 ครั้งต่อวัน", 2, "d", 4],
  ["maximum daily 2 doses", 2, "d", 4]
] as const)("keeps the leading period on the occurrence maximum in %s", (tail, max, unit, total) => {
  for (const dosage of forms(bounded + tail)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reason?.coding?.code).toBe("404640003");
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h",
      occurrenceCap: { period: 1, periodUnit: unit, max } });
    expect(row.schedule?.recurrence?.countMax).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    const dates = nextDueDoses(dosage, query);
    expect(dates[0]).toBe("2027-01-01T00:00:00+00:00");
    if (unit === "d") expect(dates[max]).toBe("2027-01-02T00:00:00+00:00");
  }
});

it.each(["วันละไม่เกิน 2 ลูนา", "ไม่เกินวันละ 2 ลูนา"])(
  "keeps the leading period and the configured quantity unit in %s", tail => {
    for (const dosage of forms(bounded + tail, { unitMap: { ลูนา: "tab" } })) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.limits).toMatchObject([{ scope: "period", amount: { value: 2, unit: "tab" },
        period: { value: 1, unit: "d" } }]);
      expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
    }
  });

it.each(["ถ้าเวียนศีรษะ วันละไม่เกิน 2 เม็ด", "If dizzy maximum daily 2 tablets"])(
  "keeps the leading period on a limit without an administered amount in %s", source => {
    for (const dosage of forms(source)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.amounts?.[0]).toBeUndefined();
      expect(row.limits).toMatchObject([{ scope: "period", amount: { value: 2, unit: "tab" } }]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

it.each(["กิน 1 เม็ดต่อวัน ไม่เกิน 2 ครั้ง", "กิน 1 เม็ด วันละครั้ง ไม่เกิน 2 ครั้ง"])(
  "keeps a preceding complete cadence separate from a lifetime limit in %s", source => {
    for (const dosage of forms(source)) {
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ countMax: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.occurrenceCap).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(2);
    }
  });

it.each(["วันละไม่เกิน 2-3 ครั้ง", "ไม่เกินวันละ 2-3 ครั้ง"])(
  "keeps the leading period and both endpoints for review in %s", tail => {
    for (const dosage of forms(bounded + tail)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.safety?.requiresReview).toBe(true);
      expect(row.limits).toMatchObject([{ scope: "period", valueAsText: "count", text: tail }]);
      expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(row.schedule?.recurrence?.countMax).toBeUndefined();
      expect(row.schedule?.recurrence?.frequencyMax).toBeUndefined();
    }
  });
