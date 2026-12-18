import { expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, fromFhir, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse, withPrimitiveTranslation,
  type CanonicalCourse, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const en = { locale: "en", realizationMode: "normalized" } as const;
const th = { ...en, locale: "th" };
const snomed = "http://snomed.info/sct";
const ucum = "http://unitsofmeasure.org";
const tablet = () => ({
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
});
const labels = (english: string, thai?: string) => {
  const element = withPrimitiveTranslation(undefined, "en-GB", english);
  return thai ? withPrimitiveTranslation(element, "th", thai) : element;
};

function views(row: FhirDosage) {
  const wire = fresh(fromFhir(fresh(row)).fhirNext);
  return [row, [row], wire, importCanonicalCourse(fresh(wire))];
}

it("preserves the clinic period wording separately from the coded daily maximum", () => {
  for (const mode of ["coded", "clinic", "translated"]) {
    const period = { value: 1, unit: "day", code: "d", system: ucum,
      ...(mode === "coded" ? {} : { _unit: labels("clinic dosing day", mode === "translated" ? "วันให้ยาของคลินิก" : undefined) }) };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), safety: { doseLimit: [{
      scope: "period", valueQuantity: { value: 4, unit: "tablet" }, period
    }] } }] }] };
    for (const input of [wire, importCanonicalCourse(fresh(wire))]) {
      const before = structuredClone(input);
      if (mode !== "coded") expect(formatSig(input, "long", en)).toContain("1 clinic dosing day");
      if (mode === "translated") expect(formatSig(input, "long", th)).toContain("วันให้ยาของคลินิก");
      expect(hasUntranslatedText(input, "th")).toBe(mode === "clinic");
      expect(input).toStrictEqual(before);
    }
  }
});

it("checks the placement qualifier on a coded site display", () => {
  const phrase = "Left forearm at the blue mark";
  for (const display of [undefined, "Left forearm", phrase]) {
    const site = { coding: [{ system: snomed, code: "66480008", display }] };
    for (const input of views({ ...tablet(), site })) {
      const before = structuredClone(input);
      if (display === phrase) expect(formatSig(input, "long", en)).toContain("at the blue mark");
      expect(hasUntranslatedText(input, "th")).toBe(display === phrase);
      expect(input).toStrictEqual(before);
    }
  }
});

it("uses the supplied translation of the complete symptom ahead of stock", () => {
  const exact = "Itching around the wound";
  for (const display of ["Wound itching", "Itching of skin"]) for (const complete of [false, true]) {
    const supplied = "Itching at this wound";
    const reason = { text: "คันแผล", ...(complete ? { _text: labels(supplied) } : {}),
      coding: [{ system: snomed, code: "418363000", display, _display: labels(exact) }] };
    for (const input of views({ ...tablet(), asNeeded: true, asNeededFor: [reason] })) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", en);
      if (complete) expect(text).toContain(supplied);
      if (display === "Wound itching" && !complete) expect(text).toContain(exact);
      else expect(text).not.toContain(exact);
      expect(input).toStrictEqual(before);
    }
  }
});

it.each([
  { text: "Nausea", code: "422587007", display: "Nausea", locale: "en", regional: "en-GB",
    sibling: "en-US", other: "th", otherText: "คลื่นไส้", stock: "nausea", label: "Queasiness" },
  { text: "Pain", code: "22253000", display: "Pain", locale: "th", regional: "th-TH",
    sibling: "th-LA", other: "en", otherText: "pain", stock: "ปวด", label: "อาการเจ็บ" }
])("keeps supplied $regional wording ahead of stock $locale without borrowing it for $sibling", fixture => {
  const { text, code, display, locale, regional, sibling, other, otherText, stock, label } = fixture;
  for (const owner of ["concept", "coding"]) {
    const localized = withPrimitiveTranslation(undefined, regional, label);
    const concept = { text, ...(owner === "concept" ? { _text: localized } : {}),
      coding: [{ system: snomed, code, display, ...(owner === "coding" ? { _display: localized } : {}) }] };
    const row = { ...tablet(), asNeeded: true, asNeededFor: [concept] };
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const input of [row, native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const format = (locale: string) => formatSig(input, "long", { ...en, locale }).toLowerCase();
      expect(format(locale)).toContain(label.toLowerCase());
      expect(format(regional)).toContain(label.toLowerCase());
      expect(format(sibling)).not.toContain(label.toLowerCase());
      expect(format(sibling)).toContain(stock);
      expect(format(other)).toContain(otherText);
    }
  }
});

it("separates translated duration words while keeping compact minute symbols and comparators", () => {
  for (const translated of [true, false]) {
    const endpoint = (value: number) => ({
      value, unit: "min", code: "min", system: ucum, ...(translated ? { _unit: labels("minutes") } : {})
    });
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ rate: { value: 100, unit: "mL/h" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        occurrenceDurationRange: { low: { ...endpoint(15), comparator: ">=" }, high: { ...endpoint(30), comparator: "<" } }
      } }
    }] }] };
    const before = structuredClone(course);
    const text = formatSig(course, "short", en);
    expect(text).toContain(translated ? ">=15 minutes-<30 minutes" : ">=15min-<30min");
    expect(course).toStrictEqual(before);
  }
});

it("presents the selected second-session description and the relative reference point separately", () => {
  const complete = "Two hours after the second dialysis session.";
  const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
    offsetDuration: { value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org" } };
  for (const include of ["translated", "scalar", undefined]) {
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [tablet()],
      end: include === "translated" ? { ...end, _text: labels(complete) } :
        include === "scalar" ? { ...end, text: complete } : end }] });
    const native = importCanonicalCourse(wire);
    expect(native.stages[0].end).toMatchObject({ anchor: "resource-reference", displacement: { value: 2, unit: "h" } });
    for (const input of [wire, native]) {
      const saved = structuredClone(input);
      for (const style of ["long", "short"] as const) {
        const text = formatSig(input, style, en);
        expect(text).toContain("Timing requires review");
        expect(text.split(complete)).toHaveLength(include ? 2 : 1);
        expect(text.split("2 hours after Dialysis session")).toHaveLength(2);
        expect(text).not.toContain("after Two hours after");
      }
      expect(input).toStrictEqual(saved);
    }
  }
});
