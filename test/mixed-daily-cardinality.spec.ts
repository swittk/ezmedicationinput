import { expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, lintSig,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type FhirDosage
} from "../src";

const start = "2027-01-02T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 2 };
const code = "frequency-clock-count-conflict";
const conflict = expect.objectContaining({ code });

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)), structuredClone(result.fhirNext)];
}

it.each([
  ["Take 1 tablet once daily at 08:00 and before dinner", 1, ["08:00:00"], ["ACV"]],
  ["Take 1 tablet once daily before dinner and at 08:00", 1, ["08:00:00"], ["ACV"]],
  ["กิน 1 เม็ด วันละครั้ง เวลา 08:00 และก่อนอาหารเย็น", 1, ["08:00:00"], ["ACV"]],
  ["กิน 1 เม็ด วันละ 1 ครั้ง ก่อนอาหารเย็น และเวลา 08:00", 1, ["08:00:00"], ["ACV"]],
  ["กิน 1 เม็ด วันละครั้ง เวลา 08:00 และก่อนนอน", 1, ["08:00:00"], ["HS"]],
  ["Take 1 tablet once daily at 08:00 and in the evening", 1, ["08:00:00"], ["EVE"]],
  ["Take 1 tablet twice daily at 08:00, at 12:00 and before dinner", 2, ["08:00:00", "12:00:00"], ["ACV"]],
  ["Take 1 tablet twice daily before breakfast and dinner and at 12:00", 2, ["12:00:00"], ["ACM", "ACV"]]
] as const)("retains every disjoint position and requests clarification for %s", (text, frequency, clocks, anchors) => {
  const result = parseSig(text);
  expect(result.warnings.filter(w => w.includes(code))).toHaveLength(1);
  expect(lintSig(text).issues.filter(issue => issue.message.includes(code))).toHaveLength(1);
  for (const input of views(result)) {
    const before = JSON.stringify(input);
    const schedule = importCanonicalCourse(input).stages[0].administrations[0].schedule!;
    expect(schedule.recurrence).toMatchObject({ frequency, clocks, anchors });
    expect(schedule.code?.coding?.[0].code).toBe(frequency === 1 ? "QD" : "BID");
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(frequency === 1 ? "once daily" : "twice daily");
    const options = { ...query, eventClock: { ACV: "08:00", HS: "08:00", EVE: "08:00" } };
    expect(() => nextDueDoses(input, query)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(input, options)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(conflict);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  ["once daily at 08:00 and before breakfast", 1],
  ["once daily at 18:00 and before dinner", 1],
  ["once daily at 22:00 and at bedtime", 1],
  ["once daily at 01:00 and at bedtime", 1],
  ["once daily at 08:00 and in the morning", 1],
  ["twice daily at 08:00 and before dinner", 2],
  ["daily at 08:00 and before dinner", 2],
  ["at most once daily before breakfast and dinner as needed for pain", 1]
] as const)("keeps compatible qualifications, periods and limits in %s", (tail, total) => {
  const p = parseSig("Take 1 tablet " + tail);
  expect(p.warnings.some(w => w.includes(code))).toBe(false);
  for (const input of views(p)) {
    expect(nextDueDoses(input, query)).toHaveLength(2);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
  }
});

it("retains the alternative for the prescriber to select", () => {
  const p = parseSig("Take 1 tablet once daily at 08:00 or before dinner");
  expect(p.warnings.some(w => w.includes(code))).toBe(false);
  for (const input of views(p)) expect(() => nextDueDoses(input, query))
    .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
});

it("distinguishes a coded count from a local label and preserves an explicit clock qualifier", () => {
  const base: FhirDosage = {
    timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] },
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Evening],
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock", valueTime: "08:00:00" }] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  };
  const local = structuredClone(base), qualified = structuredClone(base);
  local.timing!.code!.coding![0].system = "urn:clinic:rounds";
  delete qualified.timing!.repeat!.extension;
  qualified.timing!.repeat!.timeOfDay = ["08:00:00"];
  for (const input of [base, importCanonicalCourse(base)]) {
    expect(() => nextDueDoses(input, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(conflict);
  }
  expect(importCanonicalCourse(qualified).stages[0].administrations[0].schedule?.recurrence?.clockQualifier)
    .toBe(EventTiming.Evening);
  for (const other of [qualified, local]) expect(nextDueDoses(other, query)).toHaveLength(2);
});
