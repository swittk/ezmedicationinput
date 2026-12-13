import { describe, expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse, withPrimitiveTranslation } from "../src";

const SNOMED = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("C28 qualified clinical wording", () => {
  const tr = (lang: string, text: string) => withPrimitiveTranslation(undefined, lang, text);
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th-TH" };

  it("retains the selected dialysis occurrence at an end with no numeric displacement", () => {
    const end = { text: "After the second dialysis session",
      contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" } };
    const wire = fresh({ step: [{ component: [dose], end }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const label = formatSig(input, "long", en);
      expect(label).toContain(end.text);
      expect(label.toLowerCase().split("dialysis session")).toHaveLength(2);
    }
  });

  it("preserves an appointment beside an independent translated note and audits both", () => {
    const display = "First dressing change", thai = "การเปลี่ยนผ้าปิดแผลครั้งแรก";
    const note = "เริ่มเมื่อพยาบาลยืนยัน";
    for (const translated of [false, true]) {
      const start = { text: "Start once the nurse confirms", _text: tr("th", note),
        contextReference: { reference: "Appointment/dressing", display,
          _display: translated ? tr("th", thai) : undefined } };
      const wire = fresh({ step: [{ component: [dose], start }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const label = formatSig(input, "long", th);
        expect(label).toContain(note);
        expect(label).toContain(translated ? thai : display);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
    const start = { text: display, _text: tr("th", thai),
      contextReference: { reference: "Appointment/dressing", display } };
    const wire = fresh({ step: [{ component: [dose], start }] });
    expect(formatSig(wire, "long", th)).not.toContain(display);
    expect(hasUntranslatedText(wire, "th")).toBe(false);
  });

  it("keeps a unit supplied only on the rate endpoints and prefers a localized unit", () => {
    for (const translated of [false, true]) {
      const thai = "มล./ชั่วโมง";
      const unit = tr("th", thai);
      const _unit = translated ? withPrimitiveTranslation(unit, "en", "mL/hour") : unit;
      const rateRange = { low: { value: 5, _unit }, high: { value: 10, _unit } };
      const wire = fresh({ step: [{ component: [{ doseAndRate: [{ rateRange }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", en)).toContain("5–10 " + (translated ? "mL/hour" : thai));
        expect(formatSig(input, "long", th)).toContain("5–10 " + thai);
      }
    }
  });

  it("keeps a qualified application method when an en-GB translation supplies just the verb", () => {
    const text = "Apply to intact skin only", complete = "Apply only on intact skin";
    for (const translated of [false, true]) {
      const bare = tr("en-GB", "Apply");
      const method = { text, _text: translated ? withPrimitiveTranslation(bare, "en", complete) : bare };
      const wire = fresh({ step: [{ component: [{ method, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", en).toLowerCase()).toContain((translated ? complete : text).toLowerCase());
        expect(hasUntranslatedText(input, "en-GB")).toBe(!translated);
      }
    }
  });

  it("accepts a translated bare method when no placement is supplied", () => {
    const method = { text: "Apply", _text: tr("th", "ทา") };
    const wire = fresh({ step: [{ component: [{ method, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] }] }] });
    expect(formatSig(wire, "long", th)).toContain("ทา");
    expect(hasUntranslatedText(wire, "th")).toBe(false);
  });

  it("retains an explicit IV route beside a separately translated line technique", () => {
    const iv = "ทางหลอดเลือดดำ", line = "ผ่านสายเดิม";
    for (const label of [line, iv + line]) {
      const route = { text: "Intravenous route", _text: tr("th", iv), coding: [
        { system: "urn:clinic:route", code: "line", display: "Via the existing line", _display: tr("th", label) }] };
      const wire = fresh({ step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const short = formatSig(input, "short", th);
        expect(short.split(iv)).toHaveLength(2);
        expect(short).toContain(line);
        expect(hasUntranslatedText(input, "th-TH")).toBe(false);
        expect(formatSig(input, "long", th)).toContain(line);
      }
    }
  });

  it("prefers complete Thai cycle-day wording over a stock regional onset", () => {
    const full = "วันแรกที่มีประจำเดือนเต็มที่ ไม่ใช่เลือดออกกะปริดกะปรอย";
    const english = tr("en", "first day of full menstrual flow (not spotting)");
    const _display = withPrimitiveTranslation(withPrimitiveTranslation(english, "th", full), "th-TH", "วันแรกที่ประจำเดือนมา");
    const dayOneEvent = { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)", _display };
    const course = importCanonicalCourse(dose);
    course.stages[0].administrations[0].cycleDays = { days: [2, 3, 4], dayOneEvent, reason: "cycle-day eligibility", sourceText: "" };
    for (const input of [fresh(projectCanonicalCourse(course).fhirNext), course]) {
      expect(formatSig(input, "long", th)).toContain(full);
      expect(hasUntranslatedText(input, "th-TH")).toBe(false);
    }
  });

  it("audits independent wording on scalar, lower and upper treatment offsets", () => {
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    const hour = { unit: "h", code: "h", system: "http://unitsofmeasure.org" };
    const english = tr("en-GB", "elapsed hours");
    for (const _unit of [english, undefined, withPrimitiveTranslation(english, "th", "ชั่วโมงที่ผ่านไป")]) {
      const low = { ...hour, value: 2 }, high = { ...hour, value: 4 };
      for (const offset of [{ offsetDuration: { ...low, _unit } },
        { offsetRange: { low: { ...low, _unit }, high } }, { offsetRange: { low, high: { ...high, _unit } } }]) {
        const wire = fresh({ step: [{ start: { contextCode, ...offset }, component: [dose] }] });
        expect(hasUntranslatedText(wire, "th")).toBe(_unit === english);
        if (_unit) expect(formatSig(wire, "long", en)).toContain("elapsed hours");
      }
    }
  });
});
