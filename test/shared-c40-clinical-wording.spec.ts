import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit,
  calculateTotalUnits, evaluateMedicationCondition, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, parseSig, getAdviceLocaleAdapter, registerAdviceLocaleAdapter,
  projectCanonicalCourse, withPrimitiveTranslation,
  type CanonicalInstructionGraph, type FhirDosage
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import type { FhirR6Dosage as C40Dosage } from "../src/index";

describe("033 C40 known timing and complete authored clinical wording", () => {
  const day = FhirPeriodUnit.Day, A = AdviceArgumentRole, R = AdviceRelation;
  const provisional = { url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing", valueBoolean: true };
  const phaseOrigin = "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin";
  const daily = { repeat: { frequency: 1, period: 1, periodUnit: day } };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 1 };
  const label = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function inputs(component: C40Dosage) {
    const wire = { step: [{ component: [component] }] };
    const native = importCanonicalCourse(wire), projected = projectCanonicalCourse(native);
    return [native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function graphInputs(graph: CanonicalInstructionGraph) {
    const native = importCanonicalCourse({ extension: [buildInstructionGraphExtension(graph)!] });
    const projected = projectCanonicalCourse(native);
    return [native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function trace(id: string, input: Parameters<typeof formatSig>[0]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const en = label(input), th = label(input, "th");
    console.info("C40-033", JSON.stringify({ id, en, th, member }));
    return { member, en, th };
  }
  it.each([true, false])("I02 preserves known cadence beside separate directions, provisional=%s", pending => {
    for (const input of inputs({ text: "Apply a thin layer", timing: daily,
      ...(pending ? { modifierExtension: [provisional] } : {}) })) {
      const { member, en, th } = trace("I02-" + pending, input);
      expect(en).toContain("Apply a thin layer");
      expect(en.toLowerCase()).toContain("once daily");
      expect(th).toContain("วันละครั้ง");
      expect((member.schedule ?? member.provisionalSchedule)?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: day });
      if (pending) {
        expect(member.schedule).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual([]);
      }
    }
  });
  it.each([false, true])("M02 M03 preserve supplied Timing wording and audit, Thai translation=%s", translated => {
    const en = "Once daily before the supervised meal", th = "วันละครั้งก่อนมื้ออาหารภายใต้การดูแล";
    const element = withPrimitiveTranslation(undefined, "en", en);
    const code = { text: en, _text: translated ? withPrimitiveTranslation(element, "th", th) : element };
    for (const input of inputs({ ...tablet, timing: { ...daily, code }, modifierExtension: [provisional] })) {
      const seen = trace("M02-M03-" + translated, input);
      expect(seen.member.schedule).toBeUndefined();
      expect(seen.member.provisionalSchedule?.recurrence?.frequency).toBe(1);
      expect(seen.en).toContain(en);
      expect(seen.th).toContain(translated ? th : en);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: day }))
        .toThrow(/timing|frequency/i);
    }
  });
  it.each([false, true])("M02 audits provisional duration wording, Thai translation=%s", translated => {
    const element = withPrimitiveTranslation(undefined, "en", "supervised days");
    for (const input of inputs({ ...tablet, timing: { repeat: { ...daily.repeat,
      boundsDuration: { value: 3, code: "d", system: "http://unitsofmeasure.org",
        _unit: translated ? withPrimitiveTranslation(element, "th", "วันภายใต้การดูแล") : element } } },
      modifierExtension: [provisional] })) {
      const { member, en, th } = trace("M02-duration-" + translated, input);
      expect(en).toContain("3 supervised days");
      expect(th).toContain(translated ? "3 วันภายใต้การดูแล" : "3 วัน");
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence?.courseLength).toMatchObject({ value: 3, code: "d" });
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
    }
  });
  it("M02 keeps unchanged stock duration labels on the same provisional quantity", () => {
    const unit = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "days"), "th", "วัน");
    for (const input of inputs({ ...tablet, timing: { repeat: { ...daily.repeat,
      boundsDuration: { value: 3, code: "d", system: "http://unitsofmeasure.org", _unit: unit } } },
      modifierExtension: [provisional] })) {
      expect(label(input)).toBe("Use 1 tablet once daily for 3 days.");
      expect(label(input, "th")).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 3 วัน.");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
  it("M02 retains each independently supplied duration endpoint unit", () => {
    const unit = (en: string, th: string) =>
      withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", en), "th", th);
    for (const input of inputs({ ...tablet, timing: { repeat: { ...daily.repeat, boundsRange: {
      low: { value: 3, code: "d", system: "http://unitsofmeasure.org", _unit: unit("supervised days", "วันภายใต้การดูแล") },
      high: { value: 5, code: "d", system: "http://unitsofmeasure.org", _unit: unit("follow-up days", "วันติดตามอาการ") }
    } } }, modifierExtension: [provisional] })) {
      const { member, en, th } = trace("M02-range", input);
      expect(en).toMatch(/3 supervised days\s*[–-]\s*5 follow-up days/u);
      expect(th).toMatch(/3 วันภายใต้การดูแล\s*[–-]\s*5 วันติดตามอาการ/u);
      expect(member.provisionalSchedule?.recurrence?.courseLengthRange).toMatchObject({
        low: { value: 3, code: "d" }, high: { value: 5, code: "d" }
      });
      expect(member.schedule).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });
  it.each([false, true])("I03 retains a companion-only role on its own quantity, paired rate=%s", paired => {
    const role = "สำหรับขนาดยาเริ่มต้นเท่านั้น";
    for (const input of inputs({ timing: daily, doseAndRate: [{
      type: { _text: withPrimitiveTranslation(undefined, "th", role) },
      doseQuantity: { value: 2, unit: "tab" },
      ...(paired ? { rateQuantity: { value: 2, unit: "tab/h" } } : {})
    }] })) {
      const { member, en, th } = trace("I03-" + paired, input);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(en).toContain(role);
      expect(th).toContain(role);
      expect(en.match(/สำหรับขนาดยาเริ่มต้นเท่านั้น/gu)).toHaveLength(1);
      expect(hasUntranslatedText(input, "en")).toBe(true);
      expect(nextDueDoses(input, query)).toHaveLength(1);
    }
  });
  it.each([false, true])("I03 retains the independent companion on an ordered dose, paired rate=%s", paired => {
    const role = "สำหรับขนาดยาเริ่มต้นเท่านั้น";
    for (const input of inputs({ timing: daily, doseAndRate: [{
      type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }],
        _text: withPrimitiveTranslation(undefined, "th", role) },
      doseQuantity: { value: 2, unit: "tab" },
      ...(paired ? { rateQuantity: { value: 2, unit: "tab/h" } } : {})
    }] })) {
      const { member, en, th } = trace("I03-ordered-" + paired, input);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(en).toContain(role);
      expect(th).toContain(role);
      expect(en.match(/สำหรับขนาดยาเริ่มต้นเท่านั้น/gu)).toHaveLength(1);
      expect(hasUntranslatedText(input, "en")).toBe(true);
      expect(nextDueDoses(input, query)).toHaveLength(1);
    }
  });
  it.each(["qualified", "translated", "stock"] as const)("I06 retains complete PRN indication: %s", mode => {
    const en = mode === "stock" ? "Pain" : "Severe pain at night";
    const th = "อาการปวดรุนแรงตอนกลางคืน";
    const element = withPrimitiveTranslation(undefined, "en", en);
    const indication = { text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }],
      _text: mode === "translated" ? withPrimitiveTranslation(element, "th", th) : element };
    for (const input of inputs({ ...tablet, timing: daily, asNeeded: true, asNeededFor: [indication] })) {
      const seen = trace("I06-" + mode, input);
      expect(seen.member.asNeeded).toBe(true);
      if (mode === "stock") {
        expect(seen.en.toLowerCase()).toContain("pain");
        expect(seen.th).toContain("ปวด");
        expect(seen.th).not.toContain("Severe");
      } else {
        expect(seen.en).toContain(en);
        expect(seen.th).toContain(mode === "translated" ? th : en);
      }
      expect(hasUntranslatedText(input, "th")).toBe(mode === "qualified");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
    }
  });
  it.each(["absent", "bare", "positive", "distinct"] as const)("I10 keeps the authored finding polarity once: %s", mode => {
    const text = mode === "distinct" ? "Fever is absent" : mode === "absent" ? "Severe pain is absent" : mode === "positive" ? "Severe pain" : "Pain";
    for (const input of inputs({ ...tablet, timing: daily, condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }] },
      operation: "eq", valueBoolean: mode === "positive", text
    }] })) {
      const { member, en, th } = trace("I10-" + mode, input);
      expect(member.predicate).toMatchObject({ kind: "state", expected: mode === "positive", text });
      if (mode === "absent") {
        expect(en).toContain(text);
        expect(en).toContain("only if Severe pain is absent");
        expect(en).not.toContain("only if not");
        expect(en.match(/is absent/gu)).toHaveLength(1);
        expect(th).toContain(text);
      } else if (mode === "distinct") {
        expect(en).toContain("Fever is absent");
        expect(en).toMatch(/only if not .*painful/u);
        expect(th).toContain("ไม่");
        expect(th).toContain("ปวด");
        expect(th).toContain("Fever is absent");
      } else if (mode === "bare") expect(en.toLowerCase()).toMatch(/(?:no pain|not pain|pain is absent)/u);
      else expect(en).toContain("Severe pain");
      expect(hasUntranslatedText(input, "th")).toBe(mode !== "bare");
      expect(evaluateMedicationCondition(member.predicate!, { Pain: false })).toBe(mode !== "positive");
      expect(evaluateMedicationCondition(member.predicate!, { Pain: true })).toBe(mode === "positive");
    }
  });
  it.each([false, true])("I09 retains the complete source restriction with a measured point, complete translation=%s", complete => {
    const text = "08:00 on dialysis days";
    const supplied = "15 minutes before 08:00" + (complete ? " on dialysis days" : "");
    for (const input of graphInputs({ sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } },
        { role: A.Time, relation: R.Before, quantity: { value: 15, unit: "min" }, normalized: "08:00",
          text, i18n: { en: supplied } }
      ]
    }] })) {
      const { member, en, th } = trace("I09-" + complete, input);
      expect(en).toBe("Call the clinic 15 minutes before 08:00 on dialysis days.");
      expect(en.match(/15 minutes/gu)).toHaveLength(1);
      expect(th).toContain("on dialysis days");
      expect(member.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
        text, quantity: { value: 15, unit: "min" }, relation: R.Before, normalized: "08:00"
      });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
  it.each([true, false])("M06 places the retained treatment endpoint after the medication cadence=%s", cadence => {
    const source = "Take 1 tablet" + (cadence ? " daily" : "") + " until the rash resolves.";
    const parsed = parseSig(source), projected = projectCanonicalCourse(parsed.meta.canonical.course!);
    if (!cadence) expect(parsed.meta.canonical.course!.stages[0].administrations[0].syntax
      ?.additionalInstructions?.[0].evidence).toContainEqual({
        rule: "hpsg.lex.instruction.openEndedCourseCondition",
        spans: [{ start: 14, end: 37, text: "until the rash resolves" }]
      });
    for (const input of [parsed.meta.canonical.course!, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const { member, en, th } = trace("M06-" + cadence, input);
      if (!cadence) {
        const instruction = member.syntax?.additionalInstructions?.[0], frame = instruction?.frames?.[0];
        expect(instruction?.attachment).toBe("administration");
        expect(frame?.authoredOccurrenceId).toBe("0:37:take");
        expect(frame?.span).toEqual({ start: 0, end: 37 });
        expect(frame?.sourceText?.slice(14, 37)).toBe("until the rash resolves");
        expect(frame?.args).toMatchObject([{
          role: A.Result, relation: R.Until, span: { start: 20, end: 37 }
        }]);
      }
      expect(en).toMatch(/until (?:the )?rash resolves/iu);
      expect(th).toContain("จนกว่า");
      expect(th.match(/จนกว่า/gu)).toHaveLength(1);
      if (cadence) {
        expect(th).toContain("วันละครั้ง");
        expect(th.indexOf("วันละครั้ง")).toBeLessThan(th.indexOf("จนกว่า"));
      }
    }
  });
  it.each(["english", "translated", "plain"] as const)("M09 audits the independently supplied phase origin unit: %s", mode => {
    const en = withPrimitiveTranslation(undefined, "en", "elapsed hours");
    const unit = mode === "plain" ? undefined : mode === "translated" ? withPrimitiveTranslation(en, "th", "ชั่วโมงที่ผ่านไป") : en;
    for (const input of inputs({ ...tablet, timing: daily,
      modifierExtension: [{ url: phaseOrigin, valueQuantity: {
        value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org", ...(unit ? { _unit: unit } : {})
      } }] })) {
      const { member } = trace("M09-" + mode, input);
      expect(member.phaseOrigin).toMatchObject({ value: 2, code: "h" });
      expect(hasUntranslatedText(input, "th")).toBe(mode === "english");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
    }
  });
});


describe("033 C40 independently supplied primary endpoint", () => {
  it.each([true, false])("M06 keeps a selected Result after its separate cadence=%s", cadence => {
    const source = "Take 1 tablet until the rash resolves";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryAdministrationSpan: { start: 0, end: 4 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        span: { start: 0, end: source.length }, sourceText: source, relation: AdviceRelation.Until, args: [
          { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" }, span: { start: 5, end: 13 } },
          { role: AdviceArgumentRole.Result, text: "the rash resolves", relation: AdviceRelation.Until,
            i18n: { en: "the rash resolves", th: "ผื่นจะหาย" }, span: { start: 20, end: source.length } }
        ] }]
    };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      ...(cadence ? { timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } } : {}),
      extension: [buildInstructionGraphExtension(graph)!] };
    const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      console.info("C40-M06-supplied", JSON.stringify({ en, th, member }));
      expect(en).toContain("until the rash resolves");
      expect(th).toContain("จนกว่าผื่นจะหาย");
      expect(th.match(/จนกว่า/gu)).toHaveLength(1);
      expect(member.syntax?.instructionGraph?.primaryOwnership?.administrationActionIndex).toBe(0);
      expect(member.syntax?.instructionGraph?.actions[0].args[1])
        .toMatchObject({ role: AdviceArgumentRole.Result, relation: AdviceRelation.Until, text: "the rash resolves" });
      if (cadence) {
        expect(th).toContain("วันละครั้ง");
        expect(th.indexOf("วันละครั้ง")).toBeLessThan(th.indexOf("จนกว่า"));
        expect(en.indexOf("once daily")).toBeLessThan(en.indexOf("until"));
      }
    }
  });
});


describe("033 C40 independent endpoint instruction", () => {
  it("M06 retains a separately supplied Until instruction beside the selected Result", () => {
    const source = "Take 1 tablet until the rash resolves";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryAdministrationSpan: { start: 0, end: 4 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        span: { start: 0, end: source.length }, sourceText: source, relation: AdviceRelation.Until, args: [
          { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" }, span: { start: 5, end: 13 } },
          { role: AdviceArgumentRole.Result, text: "the rash resolves", relation: AdviceRelation.Until,
            i18n: { en: "the rash resolves", th: "ผื่นจะหาย" }, span: { start: 20, end: source.length } }
        ] }]
    };
    const native = importCanonicalCourse({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{ text: "Continue until reviewed",
        _text: withPrimitiveTranslation(undefined, "th", "ใช้ต่อจนกว่าจะได้รับการทบทวน") }]
    });
    const wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      console.info("C40-M06-independent", JSON.stringify({ en, th }));
      expect(en).toContain("until the rash resolves");
      expect(en).toContain("Continue until reviewed");
      expect(th).toContain("จนกว่าผื่นจะหาย");
      expect(th).toContain("ใช้ต่อจนกว่าจะได้รับการทบทวน");
      expect(th.match(/จนกว่า/gu)).toHaveLength(2);
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 })).toEqual([]);
    }
  });
});

describe("033 C40 registered whole-finding wording", () => {
  it("uses the declared clinic finding qualifier in import and both previews", () => {
    const original = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...original, medicationConditions: {
      ...original.medicationConditions!,
      qualifiesFindingWording(text, finding) {
        return text === "PainAtNight" && finding.toLowerCase() === "pain" ||
          Boolean(original.medicationConditions?.qualifiesFindingWording?.(text, finding));
      }
    } });
    try {
      const source: C40Dosage = { asNeeded: true,
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        asNeededFor: [{ text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000" }],
          _text: withPrimitiveTranslation(undefined, "en", "PainAtNight") }] };
      const native = importCanonicalCourse({ step: [{ component: [source] }] }), wire = projectCanonicalCourse(native);
      for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.text).toBe("PainAtNight");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("PainAtNight");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("PainAtNight");
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
    } finally { registerAdviceLocaleAdapter(original); }
  });
});


// Original C36/C40 public contracts: compatible concept wording precedes
// a parent Coding translation, while distinct regional names retain one scalar.
describe("033 C40 requested PRN language ownership", () => {
  function views(row: FhirDosage) {
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    return [row, native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  it("selects a compatible concept before a parent Coding translation", () => {
    const reason = { text: "Pain", _text: withPrimitiveTranslation(undefined, "en-GB", "severe pain"),
      coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain",
        _display: withPrimitiveTranslation(undefined, "en", "aching discomfort") }] };
    const row: FhirDosage = { asNeeded: true, asNeededFor: [reason],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    for (const input of views(row)) {
      const preview = (locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" });
      const labels = { en: preview("en"), gb: preview("en-GB"), us: preview("en-US") };
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      console.info("C40-PRN-language", JSON.stringify({ id: "compatible-concept", labels,
        reason: member.syntax?.prn?.reason }));
      expect(labels.en).toContain("severe pain");
      expect(labels.gb).toContain("severe pain");
      expect(labels.us).toContain("aching discomfort");
      expect(member.asNeeded).toBe(true);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });
  it.each([
    ["prn-regional-request", "en-GB", "clinic aching", "clinic pain"],
    ["prn-base-request", "en", "clinic pain", "clinic aching"]
  ] as const)("%s", (id, locale, selected, other) => {
    const element = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "clinic pain"),
      "en-GB", "clinic aching");
    const row: FhirDosage = {
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      asNeededFor: [{ text: "Pain", _text: element,
        coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }] }]
    };
    for (const input of views(row)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const labels = ["short", "long"].map(style =>
        formatSig(input, style as "short" | "long", { locale, realizationMode: "normalized" }));
      console.info("C40-PRN-language", JSON.stringify({ id, labels, reason: member.syntax?.prn?.reason }));
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toMatchObject({
        text: "Pain", i18n: { en: "clinic pain", "en-gb": "clinic aching" },
        coding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" }
      });
      for (const label of labels) {
        expect(label).toContain(selected);
        expect(label.split(selected)).toHaveLength(2);
        expect(label).not.toContain(other);
      }
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });
});


describe("033 C40 authored PRN language", () => {
  const system = "http://snomed.info/sct";
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const translated = (label: string, locale = "th") => withPrimitiveTranslation(undefined, locale, label);
  const fmt = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("distinguishes a coding translation from an authored Thai reason and a qualified companion", () => {
    for (const [text, code, display, label, expected] of [
      ["ปวดหัวไมเกรน", "37796009", "Migraine", "โรคไมเกรน", "มีอาการไมเกรน"],
      ["Headache", "25064002", undefined, "ปวดศีรษะร่วมกับคลื่นไส้", "ปวดศีรษะร่วมกับคลื่นไส้"]
    ] as const) {
      const row = { ...dose, asNeeded: true, asNeededFor: [{ text, coding: [{ system, code, display, _display: translated(label) }] }] };
      for (const input of [row, fresh(importCanonicalCourse(row))]) {
        console.info("C40-PRN-authored", JSON.stringify({ text, en: fmt(input, "en"), th: fmt(input, "th") }));
        expect(fmt(input, "th")).toContain(expected);
      }
      const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
      for (const input of [fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        console.info("C40-PRN-authored-fresh", JSON.stringify({ text, en: fmt(input, "en"), th: fmt(input, "th"),
          reason: member.syntax?.prn?.reason }));
        expect(fmt(input, "th")).toContain(expected);
        expect(member.asNeeded).toBe(true);
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system, code });
      }
    }
  });
});
