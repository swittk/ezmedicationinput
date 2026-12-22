import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const request = { from, orderedAt: from, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  timeZone: "UTC", limit: 3, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
const en = "Take 1 tablet at 06:40 or 35 minutes after 18:10 daily";
it.each([
  [en, "after", 35],
  [en + ".", "after", 35],
  [en.replace("35 minutes after", "45 minutes before"), "before", 45],
  ["กิน 1 เม็ด เวลา 06:40 หรือ 35 นาทีหลัง 18:10 วันละครั้ง", "after", 35]
] as const)("an explicitly chosen relative clock keeps its bound, not the default time: %s", (source, relation, minutes) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(2);
    const [left, right] = rows;
    expect(left.amounts?.[0]?.quantity.value).toBe(1);
    expect(right.amounts?.[0]?.quantity.value).toBe(1);
    const l = left.choice!, r = right.choice!;
    expect(r.groupId).toBe(l.groupId);
    expect(r.branchId).not.toBe(l.branchId);
    const clocks = right.syntax?.instructionGraph?.actions?.[0]?.args.filter(arg => arg.role === "time");
    expect(clocks).toHaveLength(1);
    expect(clocks![0]).toMatchObject({ normalized: "18:10:00", relation, quantity: { value: minutes, unit: "min" } });
    expect(right.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
    expect(() => nextDueDoses(input, request)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: input, ...request })).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    const opt = { ...request, alternativeChoices: { [l.groupId]: l.branchId } };
    expect(nextDueDoses(input, opt)).toEqual(["2027-01-01T06:40:00+00:00", "2027-01-02T06:40:00+00:00", "2027-01-03T06:40:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...opt }).totalUnits).toBe(7);
    const bound = { ...request, alternativeChoices: { [r.groupId]: r.branchId } };
    expect(() => nextDueDoses(input, bound)).toThrow(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ dosage: input, ...bound })).toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});
