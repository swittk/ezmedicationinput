import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import type { MedicationConditionEvaluator } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 32,
  eventClock: { CM: "07:15", MORN: "07:15", EVE: "19:45", HS: "22:00" } };

it.each([
  { locale: "en", source: "Take 1 tablet with milk at breakfast and take 2 tablets with food at bedtime for 1 week.", first: "CM" },
  { locale: "th", source: "กิน 1 เม็ดพร้อมนมตอนเช้า, กิน 2 เม็ดพร้อมอาหารก่อนนอน เป็นเวลา 1 สัปดาห์", first: "MORN" }
] as const)("keeps the named events and their own substances in $source", ({ locale, source, first }) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.map(r => r.additionalInstruction?.map(i => i.text))).toEqual([["Take with milk"], ["Take with food"]]);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([[first], ["HS"]]);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(21);
  }
});

it.each(["en", "th"] as const)("keeps the evening amount when withholding only the morning dose in %s", locale => {
  const first = locale === "en" ? "Take 1 tablet with food every morning" : "กิน 1 เม็ดพร้อมอาหารทุกเช้า";
  const second = locale === "en" ? "take 2 tablets with food every evening, if dizzy hold the morning dose."
    : "กิน 2 เม็ดพร้อมอาหารทุกเย็น ถ้าเวียนหัวให้งดมื้อเช้า";
  for (const link of [locale === "en" ? " and " : " และ ", ", ", "; ", ". ", " "]) {
    const p = parseSig(first + link + second, { locale });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      for (const active of [true, false]) {
        const evaluateCondition: MedicationConditionEvaluator = condition =>
          evaluateMedicationCondition(condition, { dizzy: active, เวียนหัว: active });
        const options = { ...week, evaluateCondition };
        const firstDay = nextDueDosesDetailed(dosage, options).filter(d => d.time < "2027-01-05");
        expect(firstDay.map(d => d.time.slice(11, 16))).toEqual(active ? ["19:45"] : ["07:15", "19:45"]);
        expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(active ? 14 : 21);
      }
    }
  }
}, 30000);

it.each(["en", "th"] as const)("keeps a separately timed substance when the second method is implicit in %s", locale => {
  const source = "กิน 2 เม็ดพร้อมอาหาร ตอนเย็น และ 1 เม็ดพร้อมอาหารก่อนนอน 7 วัน";
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["EVE"], ["HS"]]);
    expect(rows.map(r => r.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with food"], ["Take with food"]]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(21);
  }
});
