import { expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse,
  toFhirR5Dosages, type CanonicalCourse,
  withPrimitiveTranslation, type FhirR6DosageInstruction
} from "../src";

const translation = (content: string, locale = "th") =>
  withPrimitiveTranslation(undefined, locale, content);
const tablet = {
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
};
const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));

function labels(wire: FhirR6DosageInstruction) {
  const saved = structuredClone(wire);
  const results = [fresh(wire), importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))].map(input => {
    const before = structuredClone(input);
    const en = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th" });
    expect(input).toStrictEqual(before);
    return { en, th };
  });
  expect(wire).toStrictEqual(saved);
  return results;
}

for (const scope of ["member", "stage", "course"]) {
  it("keeps a translated safety action once at the " + scope + " limit", () => {
    const call = "โทรติดต่อคลินิก";
    const policy = { safety: {
      _ifExceeded: translation(call),
      doseLimit: [{ scope: "administration" as const, valueQuantity: { value: 2, unit: "tab" } }]
    } };
    const wire = { ...(scope === "course" ? policy : {}), step: [{
      ...(scope === "stage" ? policy : {}),
      component: [scope === "member" ? { ...tablet, ...policy } : tablet]
    }] };
    for (const { en, th } of labels(wire)) {
      expect(en).toMatch(/1 tablet.*8:00/i);
      expect(en).toContain("2 tablet");
      expect(th).toContain("2 เม็ด");
      expect(en.split(call)).toHaveLength(2);
      expect(th.split(call)).toHaveLength(2);
    }
  });
}

for (const lang of ["th", "en-GB"]) {
  it("uses a matching timing translation or the supplied display with " + lang + " metadata", () => {
    const code = {
      coding: [{ system: "urn:clinic", code: "before-run", display: "Before dialysis" }],
      _text: translation(lang === "th" ? "ก่อนฟอกไต" : "Prior to dialysis", lang)
    };
    const wire = { step: [{ component: [{ ...tablet, timing: { ...tablet.timing, code } }] }] };
    for (const { en, th } of labels(wire)) {
      expect(en).toContain("1 tablet");
      expect(en).toContain("8:00");
      expect(th).toContain("08:00");
      expect(en).toContain(lang === "th" ? "Before dialysis" : "Prior to dialysis");
      expect(th).toContain(lang === "th" ? "ก่อนฟอกไต" : "Before dialysis");
      expect(en).not.toContain("ก่อนฟอกไต");
      expect(th).not.toContain("Prior to dialysis");
    }
  });
}

it("names the coded intrathecal route alongside the regional catheter technique", () => {
  const route = { coding: [{ system: "http://snomed.info/sct", code: "72607000",
    _display: translation("via lumbar catheter", "en-GB") }] };
  const wire = { step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] }] }] };
  for (const { en, th } of labels(wire)) {
    expect(en).toMatch(/2 mL/i);
    for (const label of [en, th]) {
      expect(label).toMatch(/intrathecal/i);
      expect(label.split("via lumbar catheter")).toHaveLength(2);
    }
  }
});

for (const [value, wording, position] of [
  [2, "elapsed hours", "2 elapsed hours after"],
  [-2, "elapsed hours", "2 elapsed hours before"],
  [2, "minutes", "2 hours after"]
] as const) {
  it("preserves the signed dialysis offset of " + value + " h with " + wording + " metadata", () => {
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
        _unit: translation(wording, "en-GB") } };
    for (const { en, th } of labels({ step: [{ end, component: [tablet] }] })) {
      expect(en).toContain(position + " Dialysis session");
      expect(en).toContain("1 tablet");
      expect(en).toContain("8:00");
      expect(th).toContain("2 ชั่วโมง");
      expect(th).toContain(value > 0 ? "หลัง" : "ก่อน");
      expect(en).not.toContain("2 minutes");
    }
  });
}

for (const [wording, expected] of [
  ["hours or minutes", "hours"],
  ["hours/minutes", "hours"],
  ["mg", "hours"],
  ["hours (elapsed)", "hours (elapsed)"]
] as const) {
  it("checks all units on an appointment labeled " + wording, () => {
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org",
        _unit: translation(wording, "en-GB") } };
    for (const { en, th } of labels({ step: [{ end, component: [tablet] }] })) {
      expect(en).toContain("2 " + expected + " after Dialysis session");
      expect(en).toContain("1 tablet");
      expect(en).toContain("8:00");
      expect(th).toContain("2 ชั่วโมง");
      if (wording !== expected) expect(en).not.toContain(wording);
    }
  });
}

for (const [wording, expected] of [
  ["ชั่วโมงที่ผ่านไป", "ชั่วโมงที่ผ่านไป"],
  ["ชม.ตามเวลาจริง", "ชม.ตามเวลาจริง"],
  ["ชั่วโมงหรือนาที", "ชั่วโมง"]
] as const) {
  it("checks localized unit wording before dialysis for " + wording, () => {
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value: -2, unit: "h", code: "h", system: "http://unitsofmeasure.org",
        _unit: translation(wording, "th-TH") } };
    for (const { en, th } of labels({ step: [{ end, component: [tablet] }] })) {
      expect(en).toContain("2 hours before Dialysis session");
      expect(th).toContain("2 " + expected);
      expect(th).toContain("ก่อน");
      expect(th).toContain("08:00");
      if (wording !== expected) expect(th).not.toContain(wording);
      expect(en).not.toContain(wording);
    }
  });
}

it("retains a localized induction label on the treatment anchor in both dose formats", () => {
  const label = { text: "Start of induction", i18n: { th: "เริ่มช่วงนำ" } };
  const course: CanonicalCourse = { kind: "course", stages: [{
    start: { anchor: "treatment-start", contextCode: label },
    administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"] } } }]
  }] };
  const { fhir, fhirNext } = projectCanonicalCourse(course);
  for (const input of [fresh(fhir), fresh(fhirNext)]) {
    expect(importCanonicalCourse(input).stages[0].start).toMatchObject({
      anchor: "treatment-start", contextCode: { ...label,
        coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] }
    });
    expect(formatSig(input, "long", { locale: "th" })).toContain(label.i18n.th);
  }
});

it("keeps severity after a Thai presence predicate on a coded as-needed indication", () => {
  const coding = [{ system: "http://snomed.info/sct", code: "25064002", display: "Headache" }];
  for (const severe of [true, false]) {
    const th = severe ? "มีอาการปวดศีรษะรุนแรง" : "มีอาการปวดศีรษะ";
    const row = { asNeeded: true, asNeededFor: [{ text: "Headache", coding, _text: translation(th) }] };
    for (const input of [fresh([row]), fresh({ step: [{ component: [row] }] })]) {
      const en = formatSig(input, "long", { locale: "en" });
      if (severe) expect(en).toContain(th);
      else expect(en).toMatch(/headache/i);
      expect(hasUntranslatedText(input, "en")).toBe(severe);
      expect(formatSig(input, "long", { locale: "th" })).toContain(severe ? th : "ปวดศีรษะ");
    }
  }
});

it("requires a medication-specific result to say that all medication is taken", () => {
  const coding = [{ system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
    code: "C200475", display: "Exhausted" }];
  for (const text of [undefined, "all medication is taken"]) {
    const wire = { step: [{ end: { contextCode: { coding, text } }, component: [tablet] }] };
    const course = importCanonicalCourse(wire);
    expect(course.stages[0].end?.contextCode?.coding).toMatchObject(coding);
    for (const input of [wire, course]) {
      const en = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
      if (text) {
        expect(en.toLowerCase()).toContain(text);
        expect(formatSig(input, "long", { locale: "th" })).toContain("ยาหมด");
      } else {
        expect(en).toMatch(/exhausted/i);
        expect(en).not.toMatch(/all medication is taken/i);
      }
    }
  }
});
