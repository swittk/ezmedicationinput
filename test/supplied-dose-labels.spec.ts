import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit, formatSig, fromFhir, getInstructionActionLocaleAdapter,
  hasUntranslatedText, importCanonicalCourse, registerInstructionActionLocaleAdapter,
  suggestSig, withPrimitiveTranslation,
  type CanonicalInstructionGraph, type FhirDosage, type FhirR6DosageInstruction, type CanonicalCourse
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { cycleDayConstraintExtension as q628888Cycle } from "../src/fhir";
import { setDosageCondition } from "../src/dosage-course";

const SNOMED = "http://snomed.info/sct";
const tablet = (): FhirDosage => ({
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  route: { coding: [{ system: SNOMED, code: "26643006" }] },
  timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
});
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function wireInputs(dosage: FhirDosage) {
  return [dosage, [dosage], fresh(fromFhir(dosage).fhirNext)];
}

it("displays component directions and handwashing from independent primitive companions", () => {
  const component = {
    _text: withPrimitiveTranslation(undefined, "en", "Apply a thin layer"),
    _patientInstruction: withPrimitiveTranslation(undefined, "en", "Wash your hands after applying")
  };
  const row: FhirR6DosageInstruction = { step: [{ component: [component] }] };
  for (const locale of ["en", "th"]) {
    const display = formatSig(fresh(row), "long", { locale, realizationMode: "normalized" });
    expect(display.match(/Apply a thin layer/g)).toHaveLength(1);
    expect(display.match(/Wash your hands after applying/g)).toHaveLength(1);
  }
});

it("retains the only supplied port label in a different preview language", () => {
  const route = { _text: withPrimitiveTranslation(undefined, "en", "via jejunal port") };
  for (const input of wireInputs({ ...tablet(), route })) {
    for (const locale of ["th", "en"]) {
      const display = formatSig(fresh(input), "long", { locale, realizationMode: "normalized" });
      expect(display.match(/via jejunal port/g)).toHaveLength(1);
      expect(display).not.toMatch(/by mouth|ทางปาก/);
    }
  }
});

it("retains Thai-only dosage directions beside structured amount and cadence in English", () => {
  const dosage = { ...tablet(), _text: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้าเท่านั้น") };
  for (const input of wireInputs(dosage)) {
    const display = formatSig(fresh(input), "long", { locale: "en", realizationMode: "normalized" });
    expect(display.match(/ใช้ขวดสีฟ้าเท่านั้น/g)).toHaveLength(1);
    expect(display).toMatch(/1 tablet/);
    expect(display).toMatch(/twice|2 times/);
    expect(hasUntranslatedText(input, "en")).toBe(true);
  }
});

function symptom(text: string, normalized: string, th: string, start: number, code: string, display: string) {
  const coding = { system: SNOMED, code, display };
  return { role: AdviceArgumentRole.Condition, text, normalized, coding, codings: [coding], i18n: { th },
    span: { start, end: start + text.length } };
}

it("checks a matching inline disjunction without calling presentation providers", () => {
  const sourceText = "Do not take if rash or swelling";
  const operands = [
    { ...symptom("rash", "Rash", "มีผื่น", 15, "271807003", "Eruption of skin"), relation: AdviceRelation.If },
    { ...symptom("swelling", "Edema", "มีอาการบวม", 23, "267038008", "Edema"), relation: AdviceRelation.If }
  ];
  for (const { text, span } of operands) expect(sourceText.slice(span.start, span.end)).toBe(text);
  const graph: CanonicalInstructionGraph = {
    sourceText, sourceLocale: "en",
    actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, sequenceIndex: 0,
      predicate: { lemma: "take", semanticClass: "administration", display: "Take", i18n: { th: "รับประทาน" },
        realizerConfig: { locales: { th: { implicitMedicationObject: true } } },
        codings: [{ system: SNOMED, code: "419652001", display: "Take - dosing instruction imperative" }] },
      args: operands, sourceText, span: { start: 0, end: sourceText.length } }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: { operator: "any", operands } }]
  };
  const row = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
  const adapter = getInstructionActionLocaleAdapter("en");
  const calls: string[] = [];
  try {
    registerInstructionActionLocaleAdapter({ ...adapter,
      renderConditionBody(...args) { calls.push("body"); return adapter.renderConditionBody(...args); },
      joinConditionOperands(...args) { calls.push("join"); return adapter.joinConditionOperands!(...args); }
    });
    for (const input of wireInputs(row)) {
      calls.length = 0;
      const missing = hasUntranslatedText(input, "th");
      expect(calls).toEqual([]);
      expect(missing).toBe(false);
    }
  } finally { registerInstructionActionLocaleAdapter(adapter); }
});

it("preserves posture supplied only on an imported Boolean withholding group", () => {
  const body = "dizziness while standing or nausea";
  const sourceText = "If " + body + ", skip";
  const operands = [
    symptom("dizziness", "Dizziness", "เวียนศีรษะ", 3, "404640003", "Dizziness"),
    symptom("nausea", "Nausea", "คลื่นไส้", sourceText.indexOf("nausea"), "422587007", "Nausea")
  ];
  const hold = { system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
    code: "withhold-administration", display: "Withhold administration", i18n: { th: "งดการให้ยา" } };
  const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
    actions: [{ force: AdviceForce.Sequence, sequenceIndex: 0, args: [],
      predicate: { lemma: hold.code, semanticClass: hold.code, display: hold.display, i18n: hold.i18n,
        realizer: "object-duration", codings: [hold], semanticComponents: [{ role: "operation",
          coding: { system: SNOMED, code: "421139008", display: "Hold - dosing instruction fragment" } }] },
      span: { start: sourceText.indexOf("skip"), end: sourceText.length },
      sourceText: "skip" }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body + ",",
      span: { start: 0, end: body.length + 4 },
      condition: { operator: "any", operands, text: body, span: { start: 3, end: body.length + 3 } } }]
  };
  const row: FhirDosage = { ...tablet(), extension: [buildInstructionGraphExtension(graph)!] };
  setDosageCondition(row, { kind: "not", condition: { kind: "any", conditions: operands.map(o => ({
    kind: "state" as const, name: o.text, text: o.text, expected: true, finding: o.coding
  })) } });
  for (const input of wireInputs(row)) {
    const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(preview).toContain(body);
    expect(preview.match(/while standing/g)).toHaveLength(1);
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
});

it("offers stock Thai conditions after a conditional lead with either vocabulary", () => {
  for (const prnReasons of [undefined, ["ปวดเข่าซ้าย"]]) {
    const options = { locale: "th", limit: 20, prnReasons };
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อมีอ", options))
      .toContain("รับประทาน 1 เม็ด เมื่อมีอาการไมเกรน");
  }
});

it("audits English names in compound units without assuming a Thai translation", () => {
  for (const [unit, expected] of [["milligrams/kilogram", true], ["mg/kilogram", true], ["mg/kg", false]] as const) {
    const source: FhirDosage = { ...tablet(), doseAndRate: [{
      doseQuantity: { value: 1, unit, system: "http://unitsofmeasure.org", code: "mg/kg" }
    }] };
    for (const dosage of wireInputs(source)) for (const input of [dosage, importCanonicalCourse(dosage)]) {
      expect(formatSig(input, "long", { locale: "th" })).toContain(unit);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(expected);
    }
  }
});

const en = { locale: "en", realizationMode: "normalized" } as const;
const th = { ...en, locale: "th" };
const daily = () => ({
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
});
it("states the menstrual day-one definition once without hiding an independent restriction", () => {
  const definition = "Count the first day of menstruation as day 1";
  for (const dayOneSourceText of [definition + ".", definition]) for (const suffix of ["", ".", ". Only while bleeding."]) {
    const sourceText = definition + suffix;
    const modifier = q628888Cycle({ days: [2, 3, 4],
      cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
      dayOneEvent: { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)" },
      dayOneSourceText, sourceText, reason: "missing-or-unresolved-cycle-anchor" });
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...daily(), modifierExtension: [modifier] }] }] });
    const native = importCanonicalCourse(wire);
    expect(native.stages[0].administrations[0].cycleDays).toMatchObject({
      days: [2, 3, 4], dayOneSourceText, sourceText });
    for (const input of [wire, native]) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", en);
      expect(text).toContain("On days 2-4 of the menstrual cycle");
      expect(text.split(definition)).toHaveLength(2);
      expect(text.split("Only while bleeding")).toHaveLength(suffix.includes("bleeding") ? 2 : 1);
      expect(input).toStrictEqual(before);
    }
  }
});

function labels(english: string, thai?: string) {
  const first = withPrimitiveTranslation(undefined, "en-GB", english);
  return thai ? withPrimitiveTranslation(first, "th", thai) : first;
}
function check(wire: FhirR6DosageInstruction, inspect: (input: FhirR6DosageInstruction | CanonicalCourse) => void) {
  for (const input of [wire, importCanonicalCourse(wire)]) {
    const before = structuredClone(input);
    inspect(input);
    expect(input).toStrictEqual(before);
  }
}

it("retains the clinic day-one rule when only its English companion is available", () => {
  const english = "First day of full menstrual flow (not spotting).";
  const thai = "วันแรกที่ประจำเดือนมาเต็มที่ (ไม่นับเลือดกะปริดกะปรอย)";
  for (const event of [{ system: "urn:clinic:cycle", code: "full-flow" }, { system: SNOMED, code: "769564007" },
    { system: SNOMED, code: "769564007", display: "วันแรกที่ประจำเดือนมา" }])
  for (const translated of [false, true]) {
    const dayOneEvent = { ...event, _display: labels(english, translated ? thai : undefined) };
    const modifier = q628888Cycle({ days: [1, 2, 3, 4, 5],
      cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" }, dayOneEvent,
      sourceText: "", reason: "missing-or-unresolved-cycle-anchor" });
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [
      { ...daily(), modifierExtension: [modifier] }
    ] }] });
    check(wire, input => {
      const text = formatSig(input, "long", th);
      expect(text).toContain("1-5");
      expect(text.split(translated ? thai : english.slice(0, -1))).toHaveLength(2);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays).toMatchObject({
        days: [1, 2, 3, 4, 5], dayOneEvent });
    });
  }
});
