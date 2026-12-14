import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig, withPrimitiveTranslation } from "../src";

import type { FhirR6DosageInstruction } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6288888445 supplied clinical language", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = () => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const companion = (english: string, thai?: string) => {
    const first = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(first, "th", thai) : first;
  };
  function audit(wire: FhirR6DosageInstruction, translated: boolean) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire);
    const saved = structuredClone(native);
    for (const input of [wire, native]) {
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
    }
    expect(wire).toStrictEqual(before);
    expect(native).toStrictEqual(saved);
    return native;
  }

  it("B12 audits a separate bottle direction beside one tablet at 08:00", () => {
    const english = "Use the blue bottle", thai = "ใช้ขวดสีฟ้า";
    for (const translated of [false, true]) {
      const _text = companion(english, translated ? thai : undefined);
      const native = audit(fresh({ step: [{ component: [{ ...daily(), _text }] }] }), translated);
      const member = native.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
    // A literal component has no agreement marker. Its text remains an
    // independent translation obligation even if it sounds like a summary.
    const text = "One tablet daily at 08:00";
    const supplied = { step: [{ component: [{ ...daily(), text }] }] };
    for (const input of [fresh(supplied), importCanonicalCourse(fresh(supplied))]) {
      expect(formatSig(input, "long", th)).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(formatSig(input, "long", en)).toContain(text);
    }
    const generated = parseSig(text, { locale: "en" });
    for (const input of [fresh(generated.fhir), fresh(generated.fhirNext), generated.meta.canonical.course!]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      const label = formatSig(input, "long", th);
      expect(label).toContain("1 เม็ด");
      expect(label).toContain("08:00");
      expect(label).not.toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("B13 audits the rescue-dose note without altering the four-administration cap", () => {
    const english = "Count rescue doses too", thai = "นับยาที่ใช้บรรเทาอาการด้วย";
    for (const translated of [false, true]) {
      const limit = { scope: "dosage" as const, valueInteger: 4, _text: companion(english, translated ? thai : undefined) };
      const native = audit({ safety: { doseLimit: [limit] }, step: [{ component: [daily()] }] }, translated);
      expect(native.safety?.limits?.[0]).toMatchObject({ scope: "dosage", count: 4 });
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
  });

  it("B14 audits a companion-only loading role on a two-tablet dose", () => {
    const english = "For the loading dose only", thai = "เฉพาะขนาดยาเริ่มต้น";
    for (const translated of [false, true]) {
      const type = { _text: companion(english, translated ? thai : undefined) };
      const native = audit({ step: [{ component: [{
        doseAndRate: [{ type, doseQuantity: { value: 2, unit: "tab" } }]
      }] }] }, translated);
      expect(native.stages[0].administrations[0].amounts?.[0]).toMatchObject({ role: type, quantity: { value: 2, unit: "tab" } });
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
    const ordered = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] };
    expect(hasUntranslatedText({ step: [{ component: [{ doseAndRate: [
      { type: ordered, doseQuantity: { value: 2, unit: "tab" } }
    ] }] }] }, "th")).toBe(false);
  });

  it("B15 audits the appointment start description without assigning a date", () => {
    const english = "At your next appointment", thai = "เมื่อถึงนัดครั้งถัดไป";
    for (const translated of [false, true]) {
      const start = { _text: companion(english, translated ? thai : undefined) };
      const native = audit({ step: [{ start, component: [daily()] }] }, translated);
      expect(native.stages[0].start).toMatchObject({ anchor: "unresolved", provenance: start });
      expect(native.stages[0].start?.displacement).toBeUndefined();
      expect(formatSig(native, "long", en)).toContain(english);
      if (translated) expect(formatSig(native, "long", th)).toContain(thai);
    }
  });

  it("B16 audits the renal protocol description while retaining expression and reference precedence", () => {
    for (const translated of [false, true]) for (const detail of ["dose.value", "urn:clinic:renal-dose"]) {
      const doseExpression = { language: "text/fhirpath", ...(detail === "dose.value" ? { expression: detail } : { reference: detail }),
        _description: companion("See renal dosing protocol", translated ? "ดูแนวทางปรับขนาดยาตามการทำงานของไต" : undefined) };
      const native = audit({ step: [{ component: [{ doseAndRate: [{ doseExpression }] }] }] }, translated);
      expect(native.stages[0].administrations[0].amounts?.[0].expression).toEqual(doseExpression);
      for (const locale of [en, th]) expect(formatSig(native, "long", locale)).toContain(detail);
    }
  });
});
