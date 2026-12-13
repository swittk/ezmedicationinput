import { describe, expect, it } from "vitest";
import {
  compareDosages, formatSig, hasUntranslatedText, importCanonicalCourse,
  toFhirR5Dosages, withPrimitiveTranslation, type FhirR6DosageInstruction
} from "../src";

describe("Independent label coverage across imported orders", () => {
  const system = "http://snomed.info/sct";
  const english = { locale: "en-GB", realizationMode: "normalized" } as const;
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);

  it("keeps placement and side together without repeating a complete eye label", () => {
    for (const display of ["Eye near the outer corner", "Left eye near the outer corner"]) {
      const concept = { text: "left eye", coding: [{ system, code: "1290031003", display }] };
      const order = { step: [{ component: [{ site: { concept },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] }] }] };
      for (const input of [order, importCanonicalCourse(order), toFhirR5Dosages(order)]) {
        const view = formatSig(input, "long", english);
        expect(view.match(/\bleft eye\b/gi)).toHaveLength(1);
        expect(view.match(/near the outer corner/gi)).toHaveLength(1);
      }
    }
  });

  it("keeps a qualified thin layer application technique from the selected Coding", () => {
    const text = "Apply thinly with the supplied applicator";
    const order = { route: { coding: [{ system, code: "6064005" }] },
      additionalInstruction: [{ coding: [{ system, code: "420162004",
        display: "Apply thinly", _display: tr("en-GB", text) }] }] };
    expect(formatSig(order, "long", english).split(text)).toHaveLength(2);
    const stock = { ...order, additionalInstruction: [{ coding: [{ system, code: "420162004", display: "Apply thinly" }] }] };
    expect(formatSig(stock, "long", english)).toMatch(/a thin layer/i);
  });

  it("retains the loading qualification behind a stock role in either Coding order", () => {
    const loading = "เฉพาะขนาดยาเริ่มต้น";
    const role = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
      code: "ordered", _display: tr("th", "ที่สั่ง") };
    const local = { system: "urn:clinic", code: "loading", _display: tr("th", loading) };
    for (const coding of [[role, local], [local, role]]) {
      const wire = { step: [{ component: [{ doseAndRate: [{ type: { coding },
        rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [wire, importCanonicalCourse(wire), toFhirR5Dosages(wire)]) {
        const view = formatSig(input, "long", { locale: "th" });
        expect(view.split(loading)).toHaveLength(2);
        expect(view).toContain("25 mL/h");
      }
    }
  });

  it("preserves a technique beside a stock route scalar and audits its language", () => {
    for (const [code, text, en, th] of [
      ["26643006", "oral", "Oral via an oral syringe", "ให้ทางปากโดยใช้กระบอกป้อนยา"],
      ["47625008", "Intravenous route", "through the existing IV line", "ผ่านสายให้น้ำเกลือเดิม"]
    ]) {
      const base = code === "26643006" ? tablet : { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] };
      const untranslated = tr("en", en);
      for (const translated of [true, false]) {
        const route = { text, coding: [{ system, code, display: text }],
          _text: translated ? withPrimitiveTranslation(untranslated, "th", th) : untranslated };
        const order = { step: [{ component: [{ ...base, route }] }] };
        expect(formatSig(order, "long", { locale: "th" })).toContain(translated ? th : en);
        expect(hasUntranslatedText(order, "th")).toBe(!translated);
      }
    }
  });

  it("distinguishes independent translated condition labels behind a shared fallback", () => {
    const order = (text: string): FhirR6DosageInstruction => ({ step: [{ component: [{ ...tablet,
      condition: [{ code: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-condition", code: "expression" }] },
        _text: withPrimitiveTranslation(tr("fr", "Douleur"), "th", text),
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [{ url: "kind", valueCode: "state" },
            { url: "name", valueString: "pain" }, { url: "text", valueString: "pain" },
            { url: "expected", valueBoolean: true }] }] }] }]
    }] }] });
    const rest = order("ปวดขณะพัก"), motion = order("ปวดขณะเคลื่อนไหว");
    for (const [a, b] of [[rest, motion], [motion, rest]]) {
      expect(compareDosages(a, b).status).toBe("indeterminate");
      expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
      expect(compareDosages(a, structuredClone(a)).status).toBe("equivalent");
    }
  });

  it("keeps the specified eye and the supplemental placement without site text", () => {
    const concept = { coding: [{ system, code: "1290031003", display: "Eye near the outer corner" }] };
    const order = { step: [{ component: [{ site: { concept },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] }] }] };
    expect(formatSig(order, "long", english)).toMatch(/left eye.*near the outer corner/i);
  });

  it("keeps regional Thai application technique on the selected Coding", () => {
    const thai = "ทาบาง ๆ ด้วยอุปกรณ์ที่ให้มา";
    const order = { route: { coding: [{ system, code: "6064005" }] },
      additionalInstruction: [{ coding: [{ system, code: "420162004",
        display: "Apply thinly", _display: tr("th-TH", thai) }] }] };
    expect(formatSig(order, "long", { locale: "th-TH" }).split(thai)).toHaveLength(2);
  });

  it("keeps explicit wording for the complete role ahead of the individual Codings", () => {
    const whole = "ให้ตามคำสั่งแพทย์", local = "เฉพาะขนาดยาเริ่มต้น";
    const type = { _text: tr("th", whole), coding: [
      { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered", _display: tr("th", "ที่สั่ง") },
      { system: "urn:clinic", code: "initial", _display: tr("th", local) }
    ] };
    const order = { step: [{ component: [{ doseAndRate: [{ type, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
    const view = formatSig(order, "long", { locale: "th" });
    expect(view.split(whole)).toHaveLength(2);
    expect(view).not.toContain(local);
    expect(hasUntranslatedText(order, "th")).toBe(false);
  });

  it("retains an untranslated qualification beside a translated stock rate", () => {
    const text = "Ordered for the loading dose only";
    const type = { coding: [
      { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered", _display: tr("th", "ที่สั่ง") },
      { system: "urn:clinic", code: "initial", display: text }
    ] };
    const order = { step: [{ component: [{ doseAndRate: [{ type, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
    expect(formatSig(order, "long", { locale: "th" }).split(text)).toHaveLength(2);
    expect(hasUntranslatedText(order, "th")).toBe(true);
  });

  it("distinguishes a missing IV qualification from a redundant plain route", () => {
    const text = "Intravenous route";
    for (const scalar of [undefined, text]) {
      for (const detail of [text, "through the existing IV line"]) {
        const route = { ...(scalar && { text: scalar }), coding: [{ system, code: "47625008", display: text }],
          _text: tr("en", detail) };
        const order = { step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }] }] }] };
        expect(hasUntranslatedText(order, "th")).toBe(detail !== text);
        if (detail !== text) expect(formatSig(order, "long", { locale: "th" })).toContain(detail);
      }
    }
  });

  it("retains an independent whole route over a primitive fallback", () => {
    const route = { text: "Oral by cup", coding: [{ system, code: "26643006" }], _text: tr("en", "Oral via an oral syringe") };
    const order = { step: [{ component: [{ ...tablet, route }] }] };
    expect(formatSig(order, "long", { locale: "th" })).toContain(route.text);
  });
});
