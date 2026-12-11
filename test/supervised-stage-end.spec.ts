import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, toFhirR5Dosages, withPrimitiveTranslation, type FhirR6DosageInstruction
} from "../src";

const en = "Give the final dose under supervision";
const th = "ให้ยาครั้งสุดท้ายภายใต้การดูแล";
const english = withPrimitiveTranslation(undefined, "en", en);
const both = withPrimitiveTranslation(english, "th", th);
const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
const hour = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org" });
const first = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
const replacement = { doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
  timing: { repeat: { ...daily, count: 1, boundsPeriod: { start: "2027-01-02" }, timeOfDay: ["16:00:00"] } } };
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 6 };

function views(end: object, dated = true) {
  const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
  const wire: FhirR6DosageInstruction = { step: [
    { component: [first], end: { contextCode, ...end } },
    ...(dated ? [{ component: [replacement] }] : [])
  ] };
  const saved = structuredClone(wire);
  const inputs = [importCanonicalCourse(wire), structuredClone(toFhirR5Dosages(wire)), wire];
  expect(wire).toStrictEqual(saved);
  return inputs;
}

it("shows the supervised final dose beside the original upper limit when a dated successor opens first", () => {
  for (const input of views({ offsetDuration: hour(48), _text: both })) {
    const before = structuredClone(input);
    for (const style of ["long", "short"] as const) for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, style, { locale, realizationMode: "normalized" });
      const limit = locale === "en" ? "up to 48 hours after treatment start" : "ไม่เกิน 48 ชั่วโมงหลังเริ่มการรักษา";
      const note = locale === "en" ? en : th;
      expect(text).toContain(limit + "; " + note);
      expect(text.split(note)).toHaveLength(2);
      expect(hasUntranslatedText(input, locale)).toBe(false);
    }
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T16:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: "d" }).totalUnits).toBe(4);
    expect(input).toStrictEqual(before);
  }
});

it("retains both endpoints and the separate qualification on an elapsed range", () => {
  for (const dated of [false, true]) for (const input of views({
    offsetRange: { low: hour(48), high: hour(72) }, _text: both
  }, dated)) {
    const before = structuredClone(input);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "48 hours – 72 hours" : "48 ชั่วโมง – 72 ชั่วโมง");
      expect(text.split(locale === "en" ? en : th)).toHaveLength(2);
    }
    expect(() => nextDueDoses(input, query)).toThrow(/range endpoints/);
    expect(input).toStrictEqual(before);
  }
});

it("states a one-sided end limit only once before a dated replacement", () => {
  for (const input of views({ offsetRange: { high: hour(72) }, _text: both })) {
    const enText = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const thText = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(enText.split("up to")).toHaveLength(2);
    expect(thText.split("ไม่เกิน")).toHaveLength(2);
    expect(enText).toContain("up to 72 hours after treatment start; " + en);
    expect(thText).toContain("ไม่เกิน 72 ชั่วโมงหลังเริ่มการรักษา; " + th);
  }
});

it("keeps an untranslated supervision instruction visible and flagged when only English was supplied", () => {
  for (const input of views({ offsetDuration: hour(48), _text: english })) {
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(en)).toHaveLength(2);
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
});

it("does not repeat an identical end position or turn it into an exact cutover", () => {
  const point = "48 hours after treatment start";
  for (const input of views({ offsetDuration: hour(48), _text: withPrimitiveTranslation(undefined, "en", point) })) {
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("up to " + point);
    expect(text.split(point)).toHaveLength(2);
  }
});
