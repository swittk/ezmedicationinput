import { describe, expect, it } from "vitest";
import { buildActionExtension } from "../src/instruction-graph-fhir";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse, parseSig,
  projectCanonicalCourse, toDosageDetails, toFhirR5Dosages, nextDueDoses,
  calculateTotalUnits, hasUntranslatedText,
  type AdviceFrame, type CanonicalInstructionGraph, type FhirDosage,
  type FhirR6DosageInstruction, type FhirExtension
} from "../src/index";

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const translation = (locale: string, text: string) => ({
  extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: locale }, { url: "content", valueString: text }] }]
});
const language = (locale: string) => ({
  extension: [{ url: "http://hl7.org/fhir/StructureDefinition/language", valueCode: locale }]
});
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };
const doseRow = (graph?: CanonicalInstructionGraph): FhirDosage => ({
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  ...(graph ? { extension: [buildInstructionGraphExtension(graph)!] } : {})
});
function independentViews(input: FhirDosage[] | FhirR6DosageInstruction) {
  const native = importCanonicalCourse(input);
  const projected = projectCanonicalCourse(native);
  return [
    { view: "native", value: native },
    { view: "r5", value: copy(toFhirR5Dosages(projected.fhirNext)) },
    { view: "r6", value: copy(projected.fhirNext) }
  ];
}
function timingConditionInput(kind: "qualified" | "plain" | "contained") {
  const body = kind === "qualified" ? "dizziness while standing persists" : "dizziness persists";
  const conditionText = "If " + body;
  const source = conditionText + " after walking, call your doctor.";
  const callStart = source.indexOf("call"), timingStart = source.indexOf("after walking");
  const graph: CanonicalInstructionGraph = {
    sourceText: source, sourceLocale: "en",
    actions: [{ force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call",
      semanticClass: "communication" }, args: [
      { role: AdviceArgumentRole.Object, text: "your doctor", i18n: { th: "แพทย์ของคุณ" } }
    ], span: { start: callStart, end: source.length - 1 }, sourceText: "call your doctor" }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
      text: kind === "contained" ? source.slice(0, callStart - 2) : conditionText,
      span: { start: 0, end: kind === "contained" ? callStart - 2 : conditionText.length },
      condition: { role: AdviceArgumentRole.Condition, text: "dizziness", normalized: "dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        aspect: "persists", span: { start: 3, end: 12 } },
      conditionTiming: { role: AdviceArgumentRole.Activity, text: "walking", relation: AdviceRelation.After,
        i18n: { th: "เดิน" }, span: { start: timingStart, end: timingStart + 13 } }
    }]
  };
  return [doseRow(graph)];
}
function inlineConditionInput(kind: "explicit" | "inherited" | "same") {
  const first = kind === "same" ? "your clinician clears you" : "you develop a rash";
  const second = kind === "same" ? "your symptoms resolve" : "your clinician clears you";
  const source = kind === "same"
    ? "Do not take it unless " + first + " and " + second + "."
    : "If " + first + ", do not take it unless " + second + ".";
  const actionStart = source.toLowerCase().indexOf("do not");
  const graph: CanonicalInstructionGraph = {
    sourceText: source, sourceLocale: "en",
    actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      relation: kind === "same" ? AdviceRelation.Unless : AdviceRelation.If,
      predicate: { lemma: "take", semanticClass: "administration", display: "Take", i18n: { th: "รับประทาน" } },
      args: [
        { role: AdviceArgumentRole.Object, text: "it", i18n: { th: "ยานี้" } },
        { role: AdviceArgumentRole.Condition, text: first,
          ...(kind === "inherited" ? {} : { relation: kind === "same" ? AdviceRelation.Unless : AdviceRelation.If }),
          i18n: { th: kind === "same" ? "แพทย์อนุญาตให้ใช้ยา" : "มีผื่น" },
          span: { start: source.indexOf(first), end: source.indexOf(first) + first.length } },
        { role: AdviceArgumentRole.Condition, text: second,
          ...(kind === "same" ? {} : { relation: AdviceRelation.Unless }),
          i18n: { th: kind === "same" ? "อาการหายแล้ว" : "แพทย์อนุญาตให้ใช้ยา" },
          span: { start: source.indexOf(second), end: source.indexOf(second) + second.length } }
      ], span: { start: actionStart, end: source.length - 1 }, sourceText: source.slice(actionStart, -1) }]
  };
  return [doseRow(graph)];
}
function compoundConditionInput(operator: "all" | "any" | "not") {
  const text = operator === "not" ? "not dizzy" : operator === "all" ? "dizzy and nauseated" : "dizzy or nauseated";
  const source = "If " + text + ", call your doctor.";
  const action: AdviceFrame = { force: AdviceForce.Instruction,
    predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
    args: [{ role: AdviceArgumentRole.Object, text: "your doctor", i18n: { th: "แพทย์ของคุณ" } }],
    span: { start: source.indexOf("call"), end: source.length - 1 }, sourceText: "call your doctor" };
  const operands = operator === "not" ? ["dizzy"] : ["dizzy", "nauseated"];
  const companion = { id: "supplied-compound-text", ...translation("th", "ข้อความเงื่อนไขที่แพทย์กำหนด") };
  const condition: FhirExtension = { url: "condition", extension: [
    { url: "operator", valueCode: operator },
    { url: "text", valueString: text, _valueString: companion },
    { url: "spanStart", valueInteger: 3, _valueInteger: { id: "condition-start",
      extension: [{ url: "urn:clinic:source-boundary", valueString: "start" }] } },
    { url: "spanEnd", valueInteger: 3 + text.length, _valueInteger: { id: "condition-end",
      extension: [{ url: "urn:clinic:source-boundary", valueString: "end" }] } },
    ...operands.map(value => ({ url: "condition", extension: [
      { url: "role", valueCode: "condition" }, { url: "text", valueString: value }
    ] }))
  ] };
  const marker: FhirExtension = { url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
    extension: [{ url: "sourceText", valueString: source }, { url: "sourceLocale", valueCode: "en" },
      buildActionExtension(action),
      { url: "graphRelation", extension: [{ url: "kind", valueCode: "if" }, { url: "toActionIndex", valueInteger: 0 },
        { url: "text", valueString: "If " + text }, condition] }]
  };
  return [{ ...doseRow(), extension: [marker] }];
}
function activityWordingInput(equal: boolean) {
  const coding = { system: "urn:clinic:activities", code: "wound-cleaning", display: "wound cleaning" };
  const source = "Apply 1 g after wound cleaning";
  const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
    primaryOwnership: { administrationActionIndex: 0 }, actions: [{
      force: AdviceForce.Instruction,
      predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
        codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
      relation: AdviceRelation.After, args: [
        { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } },
        { role: AdviceArgumentRole.Activity, text: "wound cleaning", relation: AdviceRelation.After,
          coding, i18n: { en: "wound cleaning" } }
      ], span: { start: 0, end: source.length }, sourceText: source
    }]
  };
  const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
    method: { text: "Apply", coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
    timing: { repeat: { extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      extension: [{ url: "relation", valueCode: "after" },
        { url: "activity", valueCodeableConcept: { text: "wound cleaning", coding: [coding],
          _text: { extension: [...translation("en", equal ? "wound cleaning" : "cleaning").extension,
            ...translation("th", equal ? "การทำความสะอาดแผล" : "การทำความสะอาด").extension] } } }]
    }] } }, extension: [buildInstructionGraphExtension(graph)!] };
  return [row];
}
function routeInput(known: boolean, whole = false): FhirR6DosageInstruction {
  return { step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    route: { ...(whole ? { text: "Through the existing central line",
      _text: translation("th", "ผ่านสายสวนหลอดเลือดส่วนกลางเดิม") } : {}), coding: [known
      ? { system: "http://snomed.info/sct", code: "47625008", display: "Intravenous route",
          _display: translation("th", "เส้นเลือดที่กำหนด") }
      : { system: "urn:clinic:route", code: "existing-central-line", display: "Through the existing central line",
          _display: translation("th", "ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่") }] }
  }] }] };
}
function methodDisplayInput(authored: boolean): FhirR6DosageInstruction {
  const graph: CanonicalInstructionGraph = { sourceText: "Avoid alcohol", sourceLocale: "en", actions: [{
    force: AdviceForce.Warning, predicate: { lemma: "avoid", semanticClass: "avoidance", display: "Avoid", i18n: { th: "หลีกเลี่ยง" } },
    args: [{ role: AdviceArgumentRole.Object, text: "alcohol", i18n: { th: "แอลกอฮอล์" } }],
    span: { start: 0, end: 13 }, sourceText: "Avoid alcohol"
  }] };
  return { step: [{ component: [{ ...doseRow(graph), method: {
    ...(authored ? { text: "Use as instructed" } : {}),
    coding: [{ system: "urn:clinic:method", code: "prescribed-administration", display: "การให้ยาตามที่กำหนด",
      _display: language("th") }]
  } }] }] };
}
const fixtureFactories = [
  ...(["qualified", "plain", "contained"] as const).map(kind => ({ id: "timing-" + kind, input: () => timingConditionInput(kind) })),
  ...(["explicit", "inherited", "same"] as const).map(kind => ({ id: "inline-" + kind, input: () => inlineConditionInput(kind) })),
  ...(["all", "any", "not"] as const).map(kind => ({ id: "compound-" + kind, input: () => compoundConditionInput(kind) })),
  { id: "activity-different", input: () => activityWordingInput(false) },
  { id: "activity-identical", input: () => activityWordingInput(true) },
  { id: "route-local", input: () => routeInput(false) },
  { id: "route-whole-translation", input: () => routeInput(false, true) },
  { id: "route-known", input: () => routeInput(true) },
  { id: "method-display-th", input: () => methodDisplayInput(false) },
  { id: "method-authored-en", input: () => methodDisplayInput(true) }
];

describe("fresh graph wording ownership", () => {
  it.each(fixtureFactories)("$id preserves independently supplied wording and clinical facts", fixture => {
    const input = fixture.input(), before = JSON.stringify(input);
    for (const { value, view } of independentViews(input)) {
      const saved = JSON.stringify(value), course = importCanonicalCourse(value);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const administration = course.stages[0].administrations[0];
      const graph = administration.syntax?.instructionGraph;
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      const enShort = formatSig(value, "short", { locale: "en", realizationMode: "normalized" });
      const thShort = formatSig(value, "short", { locale: "th", realizationMode: "normalized" });
      expect(enShort).toContain("1");
      expect(thShort).toContain("1");
      const id = fixture.id;
      if (id.startsWith("timing-")) {
        expect(en).toContain("after walking");
        expect(en.match(/after walking/gu)).toHaveLength(1);
        expect(en).toMatch(/if [^.]*dizziness[^.]*after walking[^.]*call your doctor/iu);
        expect(en).toContain("call your doctor");
        expect(graph?.relations?.[0]).toMatchObject({
          kind: AdviceRelation.If, condition: { text: "dizziness", aspect: "persists" },
          conditionTiming: { role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, text: "walking" }
        });
        if (id === "timing-qualified") {
          expect(en).toContain("dizziness while standing persists");
          expect(th).toContain("while standing");
          expect(hasUntranslatedText(value, "th")).toBe(true);
          expect(hasUntranslatedText(value, "en")).toBe(false);
        } else {
          expect(en).toContain("dizziness persists");
          expect(th).toContain("หลังเดิน");
          expect(th.match(/หลังเดิน/gu)).toHaveLength(1);
        }
      } else if (id.startsWith("inline-")) {
        expect(en).toMatch(/do not take it/iu);
        expect(th).toContain("ห้ามรับประทานยานี้");
        if (id === "inline-same") {
          expect(en).toContain("unless your clinician clears you and your symptoms resolve");
          expect(en.match(/unless/gu)).toHaveLength(1);
          expect(th).toContain("เว้นแต่");
          // No complete translated Boolean group was supplied: retain its authored AND.
          expect(th).toContain("เว้นแต่your clinician clears you and your symptoms resolve");
          expect(hasUntranslatedText(value, "th")).toBe(true);
          expect(th.match(/เว้นแต่/gu)).toHaveLength(1);
        } else {
          expect(en).toMatch(/if you develop a rash/iu);
          expect(en).toContain("unless your clinician clears you");
          expect(en).not.toContain("if you develop a rash and your clinician clears you");
          expect(th).toContain("ถ้ามีผื่น");
          expect(th).toContain("เว้นแต่แพทย์อนุญาตให้ใช้ยา");
        }
        expect(graph?.actions[0].polarity).toBe(AdvicePolarity.Negate);
        const conditions = graph?.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Condition);
        expect(conditions).toHaveLength(2);
        expect(conditions?.[1].relation).toBe(id === "inline-same" ? undefined : AdviceRelation.Unless);
      } else if (id.startsWith("compound-")) {
        const operator = id.slice("compound-".length);
        expect(graph?.relations?.[0].condition).toMatchObject({ operator });
        expect(graph?.relations?.[0].condition?.sourceExtensions).toContainEqual(expect.objectContaining({
          url: "text", _valueString: {
            id: "supplied-compound-text", ...translation("th", "ข้อความเงื่อนไขที่แพทย์กำหนด")
          }
        }));
        const expectedOperands = operator === "not" ? ["dizzy"] : ["dizzy", "nauseated"];
        const importedCondition = graph!.relations![0].condition!;
        expect("operator" in importedCondition).toBe(true);
        if (!("operator" in importedCondition)) throw new Error("Expected a compound condition");
        expect(importedCondition.operands).toHaveLength(expectedOperands.length);
        expect(importedCondition.operands.map(operand => "operator" in operand ? operand.operator : operand.text))
          .toEqual(expectedOperands);
        const expectedText = operator === "not" ? "not dizzy" :
          operator === "all" ? "dizzy and nauseated" : "dizzy or nauseated";
        expect(importedCondition.span).toEqual({ start: 3, end: 3 + expectedText.length });
        for (const name of ["spanStart", "spanEnd"] as const) {
          const id = name === "spanStart" ? "start" : "end";
          expect(importedCondition.sourceExtensions).toContainEqual({
            url: name, valueInteger: name === "spanStart" ? 3 : 3 + expectedText.length,
            _valueInteger: { id: "condition-" + id,
              extension: [{ url: "urn:clinic:source-boundary", valueString: id }] }
          });
        }
        const projection = projectCanonicalCourse(course);
        for (const row of [projection.fhir[0], projection.fhirNext.step![0].component![0]]) {
          const marker = row.extension?.find(field =>
            field.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph");
          const relation = marker?.extension?.find(field => field.url === "graphRelation");
          const condition = relation?.extension?.find(field => field.url === "condition");
          const operands = condition?.extension?.filter(field => field.url === "condition");
          expect(operands, view).toHaveLength(expectedOperands.length);
          expect(operands?.map(operand => operand.extension?.find(field => field.url === "text")?.valueString), view)
            .toEqual(expectedOperands);
          for (const [name, value, id] of [
            ["spanStart", 3, "start"], ["spanEnd", 3 + expectedText.length, "end"]
          ] as const) {
            const span = condition?.extension?.find(field => field.url === name);
            expect(span?.valueInteger, view).toBe(value);
            expect(span?._valueInteger, view).toEqual({ id: "condition-" + id,
              extension: [{ url: "urn:clinic:source-boundary", valueString: id }] });
          }
          const text = condition?.extension?.find(field => field.url === "text");
          expect(text?.valueString, view).toBe(expectedText);
          expect(text?._valueString, view).toEqual({
            id: "supplied-compound-text", ...translation("th", "ข้อความเงื่อนไขที่แพทย์กำหนด")
          });
        }
      } else if (id.startsWith("activity-")) {
        expect(en).toContain("wound cleaning");
        expect(en.match(/wound cleaning/gu)).toHaveLength(1);
        if (id === "activity-different") {
          expect(en).toContain("after cleaning");
          expect(th).toContain("wound cleaning");
          expect(th).toContain("การทำความสะอาด");
        } else {
          expect(th).toContain("การทำความสะอาดแผล");
          expect(th.match(/การทำความสะอาดแผล/gu)).toHaveLength(1);
        }
        expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, text: "wound cleaning", i18n: { en: "wound cleaning" }
        }));
      } else if (id === "route-local") {
        expect(en).toContain("Through the existing central line");
        expect(th).toContain("ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่");
        expect(thShort).toContain("ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่");
        expect(th).not.toContain("Through the existing central line");
        expect(hasUntranslatedText(value, "th")).toBe(false);
      } else if (id === "route-whole-translation") {
        expect(en).toContain("Through the existing central line");
        expect(th).toContain("ผ่านสายสวนหลอดเลือดส่วนกลางเดิม");
        expect(thShort).toContain("ผ่านสายสวนหลอดเลือดส่วนกลางเดิม");
        expect(th).not.toContain("ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่");
        expect(hasUntranslatedText(value, "th")).toBe(false);
      } else if (id === "route-known") {
        expect(en).toContain("intravenously");
        expect(th).toContain("เข้าหลอดเลือดดำ");
        expect(th).toContain("เส้นเลือดที่กำหนด");
        expect(thShort).toContain("เส้นเลือดที่กำหนด");
        expect(hasUntranslatedText(value, "th")).toBe(false);
      } else if (id === "method-display-th") {
        expect(en).toContain("การให้ยาตามที่กำหนด");
        expect(en).toContain("Avoid alcohol");
        expect(hasUntranslatedText(value, "en")).toBe(true);
        expect(hasUntranslatedText(value, "th")).toBe(false);
      } else if (id === "method-authored-en") {
        expect(en).toContain("Use as instructed");
        expect(hasUntranslatedText(value, "en")).toBe(false);
        expect(hasUntranslatedText(value, "th")).toBe(true);
      }
      const unit = id.startsWith("activity-") ? "g" : id.startsWith("route-") ? "mL" : "tab";
      expect(administration.amounts).toHaveLength(1);
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      // These graph conditions remain counseling: they cannot alter the independent dosage.
      expect(administration.predicate).toBeUndefined();
      if (id.startsWith("activity-")) {
        expect(nextDueDoses(value, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: "d" }))
          .toThrowError(expect.objectContaining({ code: "timing-required" }));
      } else {
        expect(administration.schedule?.recurrence).toMatchObject({
          frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"]
        });
        expect(nextDueDoses(value, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit, quantityKind: "scheduled" });
      }
      expect(JSON.stringify(value)).toBe(saved);
    }
    expect(JSON.stringify(input)).toBe(before);
  });
});


describe("FULL621260 independent condition meaning", () => {
  const system = "http://snomed.info/sct";
  const dizziness = { system, code: "404640003", display: "Dizziness" };
  const nausea = { system, code: "422587007", display: "Nausea" };
  const callFrame = (source: string, start: number): AdviceFrame => ({
    force: AdviceForce.Instruction,
    predicate: { lemma: "call", semanticClass: "communicate", display: "Call",
      i18n: { th: "โทรติดต่อ" }, realizer: "object-duration" },
    args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
    span: { start, end: source.length }, sourceText: "call the clinic"
  });
  const leafCases = ([undefined, "persists", "worsens"] as const).flatMap(aspect =>
    [false, true].flatMap(qualified => [false, true].map(timingOwnsLead => ({
      aspect, qualified, timingOwnsLead,
      id: (aspect ?? "plain") + "/" + qualified + "/" + timingOwnsLead
    }))));
  it.each(leafCases)("retains complete timed leaf wording: $id", ({ aspect, qualified, timingOwnsLead }) => {
    const predicate = "dizziness" + (qualified ? " while standing" : "") +
      (aspect === "persists" ? " persists" : aspect === "worsens" ? " worsens" : qualified ? " occurs" : "");
    const relationText = "If " + predicate + " after breakfast";
    const source = relationText + ", call the clinic", callStart = relationText.length + 2;
    const timingStart = source.indexOf(timingOwnsLead ? "after breakfast" : "breakfast");
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [callFrame(source, callStart)],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: relationText,
        span: { start: 0, end: relationText.length },
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness",
          coding: dizziness, i18n: { en: "dizziness", th: "เวียนศีรษะ" },
          ...(aspect ? { aspect } : {}), span: { start: 3, end: 12 } },
        conditionTiming: { role: AdviceArgumentRole.Activity, text: "breakfast",
          relation: AdviceRelation.After, normalized: "CM",
          i18n: { en: "breakfast", th: "อาหารเช้า" },
          span: { start: timingStart, end: relationText.length } }
      }]
    };
    const input = [doseRow(graph)], original = JSON.stringify(input);
    for (const { value } of independentViews(input)) {
      const saved = JSON.stringify(value), course = importCanonicalCourse(value);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0])
        .toMatchObject({ text: relationText, condition: { text: "dizziness", ...(aspect ? { aspect } : {}) },
          conditionTiming: { text: "breakfast", relation: AdviceRelation.After } });
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(relationText);
      expect(en.match(/breakfast/gu)).toHaveLength(1);
      if (qualified) {
        expect(th).toContain(relationText);
        expect(th.match(/breakfast/gu)).toHaveLength(1);
        expect(hasUntranslatedText(value, "th")).toBe(true);
      } else {
        expect(th).toContain("เวียนศีรษะ");
        expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
        expect(th).not.toContain("dizziness");
        if (aspect === "persists") expect(th).toContain("ยัง");
        if (aspect === "worsens") expect(th).toContain("มากขึ้น");
      }
      expect(JSON.stringify(value)).toBe(saved);
    }
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(([undefined, "persists", "worsens"] as const).flatMap(aspect =>
    [false, true].map(omitSpan => ({ aspect, omitSpan, id: (aspect ?? "plain") + "/" + omitSpan }))))
  ("localizes a complete untimed leaf without requiring a source range: $id", ({ aspect, omitSpan }) => {
    const body = "dizziness" + (aspect === "persists" ? " persists" : aspect === "worsens" ? " worsens" : "");
    const relationText = "If " + body, source = relationText + ", call the clinic";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [callFrame(source, relationText.length + 2)],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: relationText,
        span: { start: 0, end: relationText.length },
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness", coding: dizziness,
          i18n: { en: "dizziness", th: "เวียนศีรษะ" }, ...(aspect ? { aspect } : {}),
          ...(omitSpan ? {} : { span: { start: 3, end: 12 } }) }
      }]
    };
    const input = [doseRow(graph)], original = JSON.stringify(input);
    for (const { value } of independentViews(input)) {
      const saved = JSON.stringify(value);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(relationText);
      expect(th).toContain("เวียนศีรษะ");
      expect(th).not.toContain("dizziness");
      if (aspect === "persists") expect(th).toContain("ยัง");
      if (aspect === "worsens") expect(th).toContain("มากขึ้น");
      expect(hasUntranslatedText(value, "th")).toBe(false);
      expect(JSON.stringify(value)).toBe(saved);
    }
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each([false, true])("shares untimed compound qualifier coverage with the audit: %s", qualified => {
    const body = "dizziness" + (qualified ? " while standing" : "") + " or nausea";
    const relationText = "If " + body, source = relationText + ", call the clinic";
    const nauseaStart = source.indexOf("nausea");
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [callFrame(source, relationText.length + 2)],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: relationText,
        span: { start: 0, end: relationText.length },
        condition: { operator: "any", text: "dizziness or nausea",
          span: { start: 3, end: relationText.length }, operands: [
            { role: AdviceArgumentRole.Condition, text: "dizziness", coding: dizziness,
              i18n: { en: "dizziness", th: "เวียนศีรษะ" }, span: { start: 3, end: 12 } },
            { role: AdviceArgumentRole.Condition, text: "nausea", coding: nausea,
              i18n: { en: "nausea", th: "คลื่นไส้" }, span: { start: nauseaStart, end: relationText.length } }
          ] }
      }]
    };
    const input = [doseRow(graph)], original = JSON.stringify(input);
    for (const { value } of independentViews(input)) {
      const saved = JSON.stringify(value);
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      if (qualified) {
        expect(th).toContain(relationText);
        expect(hasUntranslatedText(value, "th")).toBe(true);
      } else {
        expect(th).toContain("เวียนศีรษะ");
        expect(th).toContain("คลื่นไส้");
        expect(th).not.toContain("dizziness");
        expect(th).toMatch(/เวียนศีรษะ\s*หรือ\s*คลื่นไส้/u);
        expect(th).not.toMatch(/เวียนศีรษะ\s*และ\s*คลื่นไส้/u);
      }
      expect(JSON.stringify(value)).toBe(saved);
    }
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each([
    { id: "untyped OR", connector: "or", operator: undefined },
    { id: "untyped AND", connector: "and", operator: undefined },
    { id: "selected ANY", connector: "or", operator: "any" as const },
    { id: "selected ALL", connector: "and", operator: "all" as const },
    { id: "untyped OR without spans", connector: "or", operator: undefined },
    { id: "untyped AND without spans", connector: "and", operator: undefined },
    { id: "selected ANY without spans", connector: "or", operator: "any" as const },
    { id: "selected ALL without spans", connector: "and", operator: "all" as const },
    { id: "partial leaf OR", connector: "or", operator: undefined },
    { id: "partial leaf OR without spans", connector: "or", operator: undefined },
    { id: "untyped OR without graph source", connector: "or", operator: undefined },
    { id: "untyped OR without graph source without spans", connector: "or", operator: undefined },
    { id: "selected ANY without graph source", connector: "or", operator: "any" as const },
    { id: "untyped OR offset frame source", connector: "or", operator: undefined }
  ])("retains the selected or authored inline Boolean meaning: $id", ({ id, connector, operator }) => {
    const prefix = id.includes("offset frame source") ? "Earlier note. " : "";
    const body = "rash " + connector + " swelling", source = prefix + "Do not take it if " + body;
    const omitSpans = id.endsWith("without spans");
    const partialLeaf = id.startsWith("partial leaf");
    const omitGraphSource = id.includes("without graph source") || id.includes("offset frame source");
    const rashStart = source.indexOf("rash"), swellingStart = source.indexOf("swelling");
    const operands = [
      { role: AdviceArgumentRole.Condition, text: "rash", relation: AdviceRelation.If,
        i18n: { en: "rash", th: "ผื่น" }, ...(omitSpans ? {} : { span: { start: rashStart, end: rashStart + 4 } }) },
      { role: AdviceArgumentRole.Condition, text: "swelling", relation: AdviceRelation.If,
        i18n: { en: "swelling", th: "บวม" }, ...(omitSpans ? {} : { span: { start: swellingStart, end: source.length } }) }
    ];
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "take", semanticClass: "administration", display: "Take",
          i18n: { th: "รับประทาน" } },
        span: { start: prefix.length, end: source.length }, sourceText: source.slice(prefix.length),
        args: [{ role: AdviceArgumentRole.Object, text: "it", i18n: { th: "ยานี้" } }, ...operands] }],
      ...(operator || partialLeaf ? { relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        text: "if " + body, span: { start: source.indexOf("if "), end: source.length },
        condition: operator ? { operator, text: body, span: { start: rashStart, end: source.length }, operands }
          : operands[0]
      }] } : {})
    };
    const input = [doseRow(graph)];
    if (omitGraphSource) {
      const marker = input[0].extension!.find(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph")!;
      marker.extension = marker.extension!.filter(field => field.url !== "sourceText");
    }
    const original = JSON.stringify(input);
    for (const { value } of independentViews(input)) {
      const saved = JSON.stringify(value), course = importCanonicalCourse(value);
      const selected = course.stages[0].administrations[0].syntax?.instructionGraph;
      if (omitGraphSource) {
        expect(selected?.sourceText).toBe("");
        expect(selected?.actions[0].sourceText).toBe(source.slice(prefix.length));
      }
      expect(selected?.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Condition)
        .map(arg => arg.text)).toEqual(["rash", "swelling"]);
      if (operator) expect(selected?.relations?.[0].condition).toMatchObject({ operator });
      if (partialLeaf) expect(selected?.relations?.[0].condition).toMatchObject({ text: "rash" });
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("if " + body);
      expect(en.match(/\brash\b/gu)).toHaveLength(1);
      expect(en.match(/\bswelling\b/gu)).toHaveLength(1);
      if (connector === "or") expect(en).not.toContain("rash and swelling");
      if (operator) {
        expect(th).toContain(operator === "any" ? "หรือ" : "และ");
        expect(th.match(/ผื่น/gu)).toHaveLength(1);
        expect(th.match(/บวม/gu)).toHaveLength(1);
      } else {
        expect(th).toContain(body);
        expect(hasUntranslatedText(value, "th")).toBe(true);
      }
      expect(JSON.stringify(value)).toBe(saved);
    }
    expect(JSON.stringify(input)).toBe(original);
  });
});

function full621331GraphFixtures() {
  const A=AdviceArgumentRole,F=AdviceForce;
  const rows: Array<{ id: string; family: "amount" | "warnings"; kind: string; graph: CanonicalInstructionGraph; input: FhirDosage[] }> = [];
  for (const kind of ["shared","independent","unmeasured"]) {
    const source=kind==="independent"?"Apply 1 g from 2 g cream to left knee.":"Apply 1 g cream to left knee.";
    const amountStart=source.indexOf("1 g"),themeStart=kind==="shared"?amountStart:source.indexOf(kind==="independent"?"2 g":"cream");
    const themeEnd=source.indexOf("cream")+5,siteStart=source.indexOf("left knee");
    const graph: CanonicalInstructionGraph={sourceText:source,sourceLocale:"en",actions:[{
      force:F.Instruction,predicate:{lemma:"apply",display:"Apply",semanticClass:"application",realizer:"site-relation",i18n:{th:"ทา"}},
      args:[
        {role:A.Amount,codings:[],text:"1 g",normalized:"1 g",quantity:{value:1,unit:"g"},span:{start:amountStart,end:amountStart+3}},
        {role:A.Theme,codings:[],text:"cream",normalized:"cream",i18n:{th:"ครีม"},...(kind==="unmeasured"?{}:{quantity:{value:kind==="shared"?1:2,unit:"g"}}),span:{start:themeStart,end:themeEnd}},
        {role:A.Site,codings:[],text:"left knee",normalized:"left knee",i18n:{th:"เข่าซ้าย"},span:{start:siteStart,end:siteStart+9}}
      ],span:{start:0,end:source.length-1},sourceText:source.slice(0,-1)
    }]};
    rows.push({id:"site-relation-"+kind,family:"amount",kind,graph,input:[{extension:[buildInstructionGraphExtension(graph)!]}]});
  }
  for(const kind of ["disjunction","conjunction","sentence"] as const){
    const first="Call your doctor",second="go to urgent care";
    const between=kind==="disjunction"?" or ":kind==="conjunction"?" and ":". ";
    const source=first+between+second+".",start=first.length+between.length;
    const graph: CanonicalInstructionGraph={sourceText:source,sourceLocale:"en",actions:[
      {force:F.Warning,predicate:{lemma:"call",display:"Call",semanticClass:"communication",i18n:{th:"โทรหา"}},args:[{role:A.Object,codings:[],text:"your doctor",i18n:{th:"แพทย์ของคุณ"},span:{start:5,end:16}}],span:{start:0,end:first.length},sourceText:first},
      {force:F.Warning,predicate:{lemma:"go",display:"Go",semanticClass:"movement",i18n:{th:"ไป"}},args:[{role:A.Object,codings:[],text:"to urgent care",i18n:{th:"ห้องฉุกเฉิน"},span:{start:start+3,end:start+17}}],span:{start,end:source.length-1},sourceText:second}
    ],...(kind==="sentence"?{}:{connectorSpans:[{text:kind==="disjunction"?"or":"and",start:first.length+1,end:start-1,coordination:kind}]})};
    rows.push({id:"warning-pair-"+kind,family:"warnings",kind,graph,input:[{extension:[buildInstructionGraphExtension(graph)!]}]});
  }
  return rows;
}

describe("FULL621331 shared quantity and warning coordination", () => {
  it.each(full621331GraphFixtures())("preserves complete selected meaning: $id", fixture => {
    const original = JSON.stringify(fixture.input);
    for (const { value } of independentViews(fixture.input)) {
      const before = JSON.stringify(value), course = importCanonicalCourse(value);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.sourceText).toBe(fixture.graph.sourceText);
      expect(graph?.actions.map(action => ({ span: action.span, args: action.args })))
        .toEqual(fixture.graph.actions.map(action => ({ span: action.span, args: action.args })));
      expect(nextDueDoses(value, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow("The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply.");
      for (const locale of ["en", "th"]) for (const style of ["long"] as const) {
        const text = formatSig(value, style, { locale, realizationMode: "normalized" });
        if (fixture.family === "amount") {
          expect(text.match(/(?<![\d.])1\s*(?:g(?:rams?)?(?![a-z])|กรัม)/giu) ?? []).toHaveLength(1);
          expect(text.match(/(?<![\d.])2\s*(?:g(?:rams?)?(?![a-z])|กรัม)/giu) ?? [])
            .toHaveLength(fixture.kind === "independent" ? 1 : 0);
          expect(text).toContain(locale === "en" ? "cream" : "ครีม");
          expect(text).toContain(locale === "en" ? "left knee" : "เข่าซ้าย");
          if (fixture.kind === "independent") {
            expect(text).toMatch(locale === "en"
              ? /\bApply\s+1\s*(?:g(?:rams?)?)(?![a-z])/iu : /ทา\s*1\s*(?:g(?![a-z])|กรัม)/iu);
            expect(text).toMatch(locale === "en"
              ? /(?:2\s*g(?:rams?)?\s+cream|cream\s+2\s*g(?:rams?)?)(?![a-z])/iu
              : /(?:2\s*(?:g(?![a-z])|กรัม)\s*ครีม|ครีม\s*2\s*(?:g(?![a-z])|กรัม))/iu);
          }
        } else {
          expect(text).toContain(locale === "en" ? "your doctor" : "แพทย์ของคุณ");
          expect(text).toContain(locale === "en" ? "urgent care" : "ห้องฉุกเฉิน");
          if (fixture.kind === "disjunction") expect(text).toMatch(locale === "en"
            ? /doctor\s+or\s+go\s+to urgent care/iu : /แพทย์ของคุณ\s*หรือ\s*ไป\s*ห้องฉุกเฉิน/u);
          else {
            expect(text).not.toMatch(locale === "en" ? /\bor\b/iu : /หรือ/u);
            expect(text).toMatch(locale === "en" ? /doctor\.\s+Go/iu : /แพทย์ของคุณ\.\s*ไป/u);
          }
        }
      }
      expect(JSON.stringify(value)).toBe(before);
    }
    expect(JSON.stringify(fixture.input)).toBe(original);
  });
});


function full621331WeeklyViews(row: FhirDosage) {
  return [importCanonicalCourse(copy([row])), copy([row]), copy(toDosageDetails([copy(row)]))];
}

function expectPositiveWeekdays(en: string, th: string, style: "short" | "long") {
  const [days] = en.split(/\bexcept\b/iu), [thaiDays] = th.split("ยกเว้น");
  for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
    : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(days).toContain(day);
  for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(thaiDays).toContain(day);
  expect(days).not.toMatch(/\b(?:sat(?:urday)?|sun(?:day)?)s?\b/iu);
  expect(thaiDays).not.toMatch(/เสาร์|อาทิตย์/u);
}

function expectWeekendExclusion(en: string, th: string) {
  expect(en.split(/\bexcept\b/iu).slice(1)).toEqual([expect.stringMatching(/^\s*Saturday and Sunday\.?$/u)]);
  expect(th.split("ยกเว้น").slice(1)).toEqual([expect.stringMatching(/^\s*วันเสาร์\s*และ\s*วันอาทิตย์\.?$/u)]);
}

describe("FULL621331 weekly positions and daily complement", () => {
  it.each([undefined, 5] as const)("keeps weekly Monday-Friday positions with frequency %s", frequency => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...(frequency === undefined ? {} : { frequency }), period: 1, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday],
        timeOfDay: ["08:00:00"] } },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
        extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }]
    };
    for (const input of full621331WeeklyViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "wk", dayOfWeek: ["mon", "tue", "wed", "thu", "fri"] });
      expect(member.schedule?.recurrence?.frequency).toBe(frequency);
      expect(member.excludedWeekdays).toEqual(["sat", "sun"]);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
          : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(en).toContain(day);
        for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(th).toContain(day);
        expect(en).toContain("except"); expect(th).toContain("ยกเว้น");
        expect(en).toContain("except Saturday and Sunday");
        expect(th).toMatch(/ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์/u);
        expectPositiveWeekdays(en, th, style);
        expectWeekendExclusion(en, th);
        if (frequency === 5) {
          expect(en).toContain(style === "short" ? "5x/1wk" : "5 times weekly");
          expect(en).toMatch(style === "short" ? /08:00/u : /8:00 am/u);
          expect(th).toMatch(/สัปดาห์ละ\s*5\s*ครั้ง/u);
          expect(th).toContain("08:00");
          expect(en).not.toMatch(/(?:5|five) (?:times|doses) (?:daily|(?:each|per) day)|5x\/d/iu);
          expect(th).not.toMatch(/วันละ\s*5\s*ครั้ง/u);
        }
      }
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps the ordinary daily complement wording", () => {
    const source = "Take 1 tablet daily except Saturday and Sunday", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, copy(toFhirR5Dosages(parsed.fhir, parsed.course)), copy(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("daily"); expect(en).toContain("except Saturday and Sunday"); expect(en).not.toContain("Monday");
      expect(th).toContain("วันละครั้ง"); expect(th).toMatch(/ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์/u); expect(th).not.toContain("จันทร์");
      expectWeekendExclusion(en, th);
      expect(input).toStrictEqual(before);
    }
  });
});

import * as review624627 from "../src/index";

describe("FULL624627 Review complete Time measurement and condition siblings", () => {
  const fixtures: any[] = [
{"id":"clock-comma","finding":"I07","title":"retains the complete measured clock qualifier clock-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before 08:00, on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":true,"expectedEn":"15 minutes before 08:00, on dialysis days"},{"id":"clock-complete","finding":"I07","title":"retains the complete measured clock qualifier clock-complete","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"15 minutes before 08:00, on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":true,"expectedEn":"15 minutes before 08:00, on dialysis days"},{"id":"clock-no-comma","finding":"I07","title":"retains the complete measured clock qualifier clock-no-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before 08:00 on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":false,"expectedEn":"15 minutes before 08:00 on dialysis days"},{"id":"event-comma","finding":"I07","title":"retains the complete measured clock qualifier event-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"evening meal","normalized":"CV","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before the evening meal, on dialysis days","th":"15 นาทีก่อนอาหารเย็น เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"the evening meal","comma":true,"expectedEn":"15 minutes before the evening meal, on dialysis days"},
{"id":"measurement-inline","finding":"I08","title":"retains the full selected measurement measurement-inline","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"low blood pressure","th":"ความดันโลหิตต่ำ"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"}},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},
{"id":"measurement-complete-inline","finding":"I08","title":"retains the full selected measurement measurement-complete-inline","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"}},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},
{"id":"measurement-rendered","finding":"I08","title":"retains the full selected measurement measurement-rendered","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"low blood pressure","th":"ความดันโลหิตต่ำ"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},
{"id":"plain-inline","finding":"I08","kind":"inline-condition","title":"retains plain inline wording without added typed meaning","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness","th":"เวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}]}}]},"aspect":null,"completeInline":false,"case":"plain"},
{"id":"complete-persistence","finding":"I08","kind":"inline-condition","title":"retains already complete inline persistence once","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness persists","th":"ยังเวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}],"aspect":"persists"}}]},"aspect":"persists","completeInline":true,"case":"persistence"},
{"id":"unknown-separate","finding":"I09","title":"retains authored condition timing unknown-separate","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return, Contact the clinic after breakfast","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":36,"end":54}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return","span":{"start":0,"end":34},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":61,"end":70},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":true,"registered":false,"authored":"If your usual warning signs return"},
{"id":"unknown-contained","finding":"I09","title":"retains authored condition timing unknown-contained","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return after breakfast, Contact the clinic","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":52,"end":70}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return after breakfast","span":{"start":0,"end":50},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":41,"end":50},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":true,"timed":true,"registered":false,"authored":"If your usual warning signs return after breakfast"},
{"id":"unknown-no-time","finding":"I09","title":"retains authored condition timing unknown-no-time","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return, Contact the clinic","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":36,"end":54}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return","span":{"start":0,"end":34},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":false,"registered":false,"authored":"If your usual warning signs return"},
{"id":"registered-separate","finding":"I09","title":"retains authored condition timing registered-separate","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If dizziness, Contact the clinic after breakfast","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":14,"end":32}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","span":{"start":0,"end":12},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"i18n":{"th":"เวียนศีรษะ"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":39,"end":48},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":true,"registered":true,"authored":"If dizziness"}
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (fixture: any): unknown[] => {
    if (fixture.source) {
      const parsed = review624627.parseSig(fixture.source);
      return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
    }
    if (fixture.r6) {
      const wire = fresh(fixture.r6), saved = structuredClone(wire);
      const result = [review624627.importCanonicalCourse(wire), fresh(review624627.toFhirR5Dosages(wire)), fresh(wire)];
      expect(wire).toStrictEqual(saved);
      return result;
    }
    const row = fresh(fixture.r5);
    if (fixture.graph) (row.extension ??= []).push(review624627.buildInstructionGraphExtension(fresh(fixture.graph)));
    const saved = structuredClone(row), course = review624627.importCanonicalCourse(row);
    const projected = review624627.projectCanonicalCourse(course);
    expect(row).toStrictEqual(saved);
    return [course, fresh(row), fresh(projected.fhirNext)];
  };
  const exactPatchAmounts = (text: string): number[] =>
    Array.from(text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:patch(?:es)?\b|แผ่น(?:แปะ)?)/giu), match => Number(match[1]));
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.title, () => {
    const fixtureBefore = structuredClone(fixture);
    if (fixture.case === "patch") {
      const actions = review624627.parseInstructionActions(fixture.source), saved = structuredClone(actions);
      expect(actions).toHaveLength(1);
      expect(actions[0].args.filter(argument => argument.role === review624627.AdviceArgumentRole.Amount))
        .toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      expect(actions[0].args.filter(argument => argument.role === review624627.AdviceArgumentRole.Object)).toEqual([]);
      const graph = { sourceText: fixture.source, actions };
      for (const locale of ["en", "th"]) {
        const text = review624627.realizeInstructionGraph(graph, locale);
        expect(typeof text).toBe("string");
        expect(exactPatchAmounts(text!)).toStrictEqual([1]);
      }
      expect(actions).toStrictEqual(saved);
    }
    for (const input of views(fixture)) {
      const before = structuredClone(input), course = review624627.importCanonicalCourse(input as Parameters<typeof review624627.importCanonicalCourse>[0]);
      const courseBefore = structuredClone(course), member = course.stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      const text = (locale: string, style: "short" | "long" = "long") =>
        review624627.formatSig(input as Parameters<typeof review624627.formatSig>[0], style, { locale, realizationMode: "normalized" });
      if (fixture.case === "clock") {
        const time = graph!.actions.find(action => action.predicate.lemma === "call")!.args.find(argument => argument.role === review624627.AdviceArgumentRole.Time)!;
        expect(time).toMatchObject({ relation: "before", normalized: fixture.graph.actions[0].args[1].normalized, quantity: { value: 15, unit: "min" } });
        expect(time.sourceExtensions).toContainEqual({ url: "urn:clinic:review624627-note", valueString: "retain this source annotation" });
        const en = text("en"), th = text("th");
        expect(en.toLowerCase()).toContain(fixture.expectedEn);
        expect(en.match(/\b15\s+minutes\b/giu)).toHaveLength(1);
        expect(th.match(/15\s*นาที/gu)).toHaveLength(1);
        expect(th).toContain("เฉพาะวันที่ฟอกไต");
      } else if (fixture.case === "measurement") {
        const condition = graph!.relations![0].condition!;
        expect(condition).toMatchObject({ measurement: fixture.expectedMeasurement });
        expect(condition.sourceExtensions).toContainEqual({ url: "urn:clinic:review624627-note", valueString: "retain this source annotation" });
        for (const locale of ["en", "th"]) {
          const value = text(locale);
          expect(value).toMatch(/(?<!\d)90\s*mmHg\b/iu);
          if (fixture.id === "measurement-rendered") {
            const complete = "SBP < 90 mmHg (SBP below 90 mmHg)";
            expect(value).toContain(complete);
            expect(value.split(complete)).toHaveLength(2);
          } else expect(value.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
        }
        if (fixture.id !== "measurement-rendered") expect(text("th")).toContain("ความดันตัวบนต่ำกว่า 90 mmHg");
      } else if (fixture.case === "plain" || fixture.case === "persistence") {
        const condition = graph!.relations![0].condition!;
        expect(condition).toMatchObject({ text: "dizziness", ...(fixture.case === "persistence" ? { aspect: "persists" } : {}) });
        const en = text("en"), th = text("th");
        expect(en).toMatch(/do not drive/iu); expect(th).toContain("ห้ามขับรถ");
        expect(en).toContain("dizziness"); expect(th).toContain("เวียนศีรษะ");
        expect(en.match(/\bpersists\b/gu) ?? []).toHaveLength(fixture.case === "persistence" ? 1 : 0);
        expect(th.match(/ยัง/gu) ?? []).toHaveLength(fixture.case === "persistence" ? 1 : 0);
      } else if (fixture.case === "condition-time") {
        const relation = graph!.relations![0];
        expect(relation.text).toBe(fixture.authored);
        expect(relation.sourceExtensions).toContainEqual({ url: "urn:clinic:review624627-note", valueString: "retain this source annotation" });
        const en = text("en"), th = text("th");
        expect(en).toMatch(/contact the clinic/iu); expect(th).toContain("ติดต่อ");
        if (!fixture.registered) {
          expect(en).toContain(fixture.authored);
          expect(th).toContain(fixture.authored);
          expect(review624627.hasUntranslatedText(input as Parameters<typeof review624627.hasUntranslatedText>[0], "th")).toBe(true);
        }
        if (fixture.timed) {
          expect(relation.conditionTiming).toMatchObject({ relation: "after", normalized: "CM" });
          expect(en.toLowerCase().match(/after breakfast/gu)).toHaveLength(1);
          if (fixture.contained) {
            expect(th.match(/after breakfast/gu)).toHaveLength(1);
            expect(th).not.toContain("หลังอาหารเช้า");
          } else {
            expect(th.match(/หลังอาหารเช้า/gu)).toHaveLength(1);
          }
        } else {
          expect(relation.conditionTiming).toBeUndefined();
          expect(en.toLowerCase()).not.toContain("breakfast"); expect(th).not.toContain("อาหารเช้า");
        }
      } else if (fixture.case === "patch") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "patch" });
        expect(member.schedule?.recurrence).toBeUndefined();
        for (const locale of ["en", "th"]) expect(exactPatchAmounts(text(locale))).toStrictEqual([1]);
      } else if (fixture.case === "choice") {
        const members = course.stages[0].administrations;
        expect(members.filter(item => item.schedule?.recurrence?.sharedCount?.groupId === "shared-three")).toHaveLength(4);
        for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
          const value = text(locale, style);
          const prefix = locale === "en" ? (style === "short" ? "1 tab 1x/d " : "Take 1 tablet once daily at ")
            : (style === "short" ? "1 เม็ด วันละครั้ง " : "รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา ");
          const clocks = locale === "en" && style === "long" ? ["8:00 am", "9:00 am", "6:00 pm", "7:00 pm"] : ["08:00", "09:00", "18:00", "19:00"];
          for (const clock of clocks) expect(value.split("(1) " + prefix + clock)).toHaveLength(2);
          const noon = prefix + (locale === "en" && style === "long" ? "12:00 pm" : "12:00");
          expect(value).toContain((locale === "en" ? "or " : "หรือ ") + noon);
          expect(value).not.toContain("(1) " + noon);
          expect(value).toContain(locale === "en" ? "a total of 3 administrations: (1)" : "ให้ยา 3 ครั้งรวมทั้งชุด: (1)");
        }
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});


import * as review625031 from "../src/index";
import { buildConditionExtension as build625031Condition } from "../src/instruction-graph-fhir";
type Review625031Fixture = {
  id: string; finding: string; title: string;
  case: "time" | "measurement" | "aspect" | "weekday" | "rinse";
  kind?: string;
  r5: Parameters<typeof review625031.buildInstructionGraphExtension>[0] extends never ? never : import("../src").FhirDosage;
  graph?: Parameters<typeof review625031.buildInstructionGraphExtension>[0];
  expectedEn?: string; expectedTh?: string;
  expectedMeasurement?: { kind: string; name: string; operation: string; value: number; unit: string; text: string };
  expectedLabel?: { en: string; th: string };
  completeMeasurement?: boolean; unknownUnit?: boolean;
  expectedAspect?: import("../src").FhirExtension; annotated?: boolean;
  weekdayProvider?: { pattern: string; flags: string; day: import("../src").FhirDayOfWeek };
  qualified?: boolean; labelled?: boolean;
  query?: { from: string; orderedAt: string; timeZone: string; limit: number };
};
const review625031Fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function review625031Views(fixture: Review625031Fixture) {
  const row = review625031Fresh(fixture.r5);
  if (fixture.graph) (row.extension ??= []).push(review625031.buildInstructionGraphExtension(review625031Fresh(fixture.graph)));
  const before = structuredClone(row), native = review625031.importCanonicalCourse(row);
  const projection = review625031.projectCanonicalCourse(native);
  expect(row).toStrictEqual(before);
  return [native, review625031Fresh(row), review625031Fresh(projection.fhirNext)];
}

const review625031OmittedMeasurementText = {
  "id": "measurement-omitted-wire-text",
  "finding": "I05",
  "title": "I05 retains the typed threshold when fresh measurement wire text is omitted",
  "case": "measurement",
  "kind": "inline-condition",
  "r5": {
    "method": {
      "text": "Take"
    },
    "timing": {
      "repeat": {
        "frequency": 1,
        "period": 1,
        "periodUnit": "d",
        "timeOfDay": [
          "08:00:00"
        ]
      }
    },
    "doseAndRate": [
      {
        "doseQuantity": {
          "value": 1,
          "unit": "tab"
        }
      }
    ],
    "extension": [
      {
        "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
        "extension": [
          {
            "url": "sourceLocale",
            "valueCode": "en"
          },
          {
            "url": "action",
            "extension": [
              {
                "url": "force",
                "valueCode": "sequence"
              },
              {
                "url": "predicateLemma",
                "valueString": "call"
              },
              {
                "url": "predicateDisplay",
                "valueString": "Call"
              },
              {
                "url": "semanticClass",
                "valueString": "counsel"
              },
              {
                "url": "predicateTranslation",
                "extension": [
                  {
                    "url": "locale",
                    "valueCode": "th"
                  },
                  {
                    "url": "text",
                    "valueString": "โทร"
                  }
                ]
              },
              {
                "url": "spanStart",
                "valueInteger": 0
              },
              {
                "url": "spanEnd",
                "valueInteger": 0
              },
              {
                "url": "sourceText",
                "valueString": ""
              },
              {
                "url": "argument",
                "extension": [
                  {
                    "url": "role",
                    "valueCode": "object"
                  },
                  {
                    "url": "text",
                    "valueString": "the clinic"
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "en"
                      },
                      {
                        "url": "text",
                        "valueString": "the clinic"
                      }
                    ]
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "th"
                      },
                      {
                        "url": "text",
                        "valueString": "คลินิก"
                      }
                    ]
                  }
                ]
              },
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          {
            "url": "graphRelation",
            "extension": [
              {
                "url": "kindCoding",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "421803000",
                  "display": "If - dosing instruction fragment"
                }
              },
              {
                "url": "toActionIndex",
                "valueInteger": 0
              },
              {
                "url": "text",
                "valueString": "if low blood pressure"
              },
              {
                "url": "condition",
                "extension": [
                  {
                    "url": "role",
                    "valueCode": "condition"
                  },
                  {
                    "url": "text",
                    "valueString": "low blood pressure"
                  },
                  {
                    "url": "normalized",
                    "valueString": "low blood pressure"
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "en"
                      },
                      {
                        "url": "text",
                        "valueString": "low blood pressure"
                      }
                    ]
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "th"
                      },
                      {
                        "url": "text",
                        "valueString": "ความดันโลหิตต่ำ"
                      }
                    ]
                  },
                  {
                    "url": "urn:clinic:review625031-note",
                    "valueString": "retain the complete fresh selected source"
                  },
                  {
                    "url": "measurement",
                    "extension": [
                      {
                        "url": "name",
                        "valueString": "sbp"
                      },
                      {
                        "url": "operation",
                        "valueCode": "lt"
                      },
                      {
                        "url": "value",
                        "valueDecimal": 90
                      },
                      {
                        "url": "unit",
                        "valueString": "mmHg"
                      }
                    ]
                  }
                ],
                "id": "measurement-label"
              },
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          {
            "url": "urn:clinic:review625031-note",
            "valueString": "retain the complete fresh selected source"
          }
        ]
      }
    ]
  },
  "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "low blood pressure"
  },
  "expectedLabel": {
    "en": "low blood pressure",
    "th": "ความดันโลหิตต่ำ"
  },
  "completeMeasurement": false,
  "unknownUnit": false
} as unknown as Review625031Fixture;
describe("FULL6250313744 fresh optional measurement wording", () => {
  it("I05 retains the typed threshold when fresh measurement wire text is omitted", () => {
    const fixture = review625031OmittedMeasurementText, savedFixture = structuredClone(fixture);
    const retainedMeasurement = {
  "url": "measurement",
  "extension": [
    {
      "url": "name",
      "valueString": "sbp"
    },
    {
      "url": "operation",
      "valueCode": "lt"
    },
    {
      "url": "value",
      "valueDecimal": 90
    },
    {
      "url": "unit",
      "valueString": "mmHg"
    }
  ]
};
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), member = course.stages[0].administrations[0];
      const condition = member.syntax!.instructionGraph!.relations![0].condition!;
      expect("operator" in condition).toBe(false);
      if ("operator" in condition) throw new Error("Expected the fresh selected measurement leaf");
      expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
      expect(condition.i18n).toStrictEqual(fixture.expectedLabel);
      expect(condition.sourceExtensions).toContainEqual(retainedMeasurement);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Call the clinic if low blood pressure.");
      expect(th).toContain("ความดันโลหิตต่ำ");
      expect(th).toContain("SBP < 90 mmHg");
      expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
      expect(th).not.toContain("low blood pressure");
      expect(review625031.hasUntranslatedText(input, "th")).toBe(false);
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const savedOptions = structuredClone(options);
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(formIndex === 1
        ? { totalUnits: 2, unit: "tab" } : { totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(savedOptions);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});


const review625031ExplicitMeasurementText = {
  "id": "measurement-explicit-qualitative-wire-text",
  "finding": "I05",
  "title": "I05 retains the typed threshold when fresh measurement wire text is a qualitative label",
  "case": "measurement",
  "kind": "inline-condition",
  "r5": {
    "method": {
      "text": "Take"
    },
    "timing": {
      "repeat": {
        "frequency": 1,
        "period": 1,
        "periodUnit": "d",
        "timeOfDay": [
          "08:00:00"
        ]
      }
    },
    "doseAndRate": [
      {
        "doseQuantity": {
          "value": 1,
          "unit": "tab"
        }
      }
    ],
    "extension": [
      {
        "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
        "extension": [
          {
            "url": "sourceLocale",
            "valueCode": "en"
          },
          {
            "url": "action",
            "extension": [
              {
                "url": "force",
                "valueCode": "sequence"
              },
              {
                "url": "predicateLemma",
                "valueString": "call"
              },
              {
                "url": "predicateDisplay",
                "valueString": "Call"
              },
              {
                "url": "semanticClass",
                "valueString": "counsel"
              },
              {
                "url": "predicateTranslation",
                "extension": [
                  {
                    "url": "locale",
                    "valueCode": "th"
                  },
                  {
                    "url": "text",
                    "valueString": "โทร"
                  }
                ]
              },
              {
                "url": "spanStart",
                "valueInteger": 0
              },
              {
                "url": "spanEnd",
                "valueInteger": 0
              },
              {
                "url": "sourceText",
                "valueString": ""
              },
              {
                "url": "argument",
                "extension": [
                  {
                    "url": "role",
                    "valueCode": "object"
                  },
                  {
                    "url": "text",
                    "valueString": "the clinic"
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "en"
                      },
                      {
                        "url": "text",
                        "valueString": "the clinic"
                      }
                    ]
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "th"
                      },
                      {
                        "url": "text",
                        "valueString": "คลินิก"
                      }
                    ]
                  }
                ]
              },
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          {
            "url": "graphRelation",
            "extension": [
              {
                "url": "kindCoding",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "421803000",
                  "display": "If - dosing instruction fragment"
                }
              },
              {
                "url": "toActionIndex",
                "valueInteger": 0
              },
              {
                "url": "text",
                "valueString": "if low blood pressure"
              },
              {
                "url": "condition",
                "extension": [
                  {
                    "url": "role",
                    "valueCode": "condition"
                  },
                  {
                    "url": "text",
                    "valueString": "low blood pressure"
                  },
                  {
                    "url": "normalized",
                    "valueString": "low blood pressure"
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "en"
                      },
                      {
                        "url": "text",
                        "valueString": "low blood pressure"
                      }
                    ]
                  },
                  {
                    "url": "translation",
                    "extension": [
                      {
                        "url": "locale",
                        "valueCode": "th"
                      },
                      {
                        "url": "text",
                        "valueString": "ความดันโลหิตต่ำ"
                      }
                    ]
                  },
                  {
                    "url": "urn:clinic:review625031-note",
                    "valueString": "retain the complete fresh selected source"
                  },
                  {
                    "url": "measurement",
                    "extension": [
                      {
                        "url": "name",
                        "valueString": "sbp"
                      },
                      {
                        "url": "operation",
                        "valueCode": "lt"
                      },
                      {
                        "url": "value",
                        "valueDecimal": 90
                      },
                      {
                        "url": "text",
                        "valueString": "low blood pressure"
                      },
                      {
                        "url": "unit",
                        "valueString": "mmHg"
                      }
                    ]
                  }
                ],
                "id": "measurement-label"
              },
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          {
            "url": "urn:clinic:review625031-note",
            "valueString": "retain the complete fresh selected source"
          }
        ]
      }
    ]
  },
  "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "low blood pressure"
  },
  "expectedLabel": {
    "en": "low blood pressure",
    "th": "ความดันโลหิตต่ำ"
  },
  "completeMeasurement": false,
  "unknownUnit": false
} as unknown as Review625031Fixture;
describe("FULL6250313744 fresh optional measurement wording", () => {
  it("I05 retains the typed threshold when fresh measurement wire text is a qualitative label", () => {
    const fixture = review625031ExplicitMeasurementText, savedFixture = structuredClone(fixture);
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), member = course.stages[0].administrations[0];
      const condition = member.syntax!.instructionGraph!.relations![0].condition!;
      expect("operator" in condition).toBe(false);
      if ("operator" in condition) throw new Error("Expected the fresh selected measurement leaf");
      expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
      expect(condition.i18n).toStrictEqual(fixture.expectedLabel);
      expect(condition.sourceExtensions?.filter(field => field.url === "measurement") ?? []).toStrictEqual([]);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Call the clinic if low blood pressure.");
      expect(th).toContain("ความดันโลหิตต่ำ");
      expect(th).toContain("SBP < 90 mmHg");
      expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
      expect(th).not.toContain("low blood pressure");
      expect(review625031.hasUntranslatedText(input, "th")).toBe(false);
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const savedOptions = structuredClone(options);
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(formIndex === 1
        ? { totalUnits: 2, unit: "tab" } : { totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(savedOptions);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});


const review625031Fixtures = [
{
    "id": "measurement-label",
    "finding": "I05",
    "title": "I05 retains the typed threshold beside measurement label",
    "case": "measurement",
    "kind": "inline-condition",
    "r5": {
      "method": {
        "text": "Take"
      },
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "timeOfDay": [
            "08:00:00"
          ]
        }
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ]
    },
    "graph": {
      "sourceText": "",
      "sourceLocale": "en",
      "sourceExtensions": [
        {
          "url": "urn:clinic:review625031-note",
          "valueString": "retain the complete fresh selected source"
        }
      ],
      "actions": [
        {
          "force": "sequence",
          "predicate": {
            "lemma": "call",
            "display": "Call",
            "semanticClass": "counsel",
            "i18n": {
              "th": "โทร"
            }
          },
          "args": [
            {
              "role": "object",
              "text": "the clinic",
              "i18n": {
                "en": "the clinic",
                "th": "คลินิก"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 0
          },
          "sourceText": "",
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ],
      "relations": [
        {
          "kind": "if",
          "toActionIndex": 0,
          "text": "if low blood pressure",
          "condition": {
            "role": "condition",
            "text": "low blood pressure",
            "normalized": "low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "mmHg",
              "text": "SBP below 90 mmHg"
            },
            "i18n": {
              "en": "low blood pressure",
              "th": "ความดันโลหิตต่ำ"
            },
            "sourceId": "measurement-label",
            "sourceExtensions": [
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ]
    },
    "expectedMeasurement": {
      "kind": "measurement",
      "name": "sbp",
      "operation": "lt",
      "value": 90,
      "unit": "mmHg",
      "text": "SBP below 90 mmHg"
    },
    "expectedLabel": {
      "en": "low blood pressure",
      "th": "ความดันโลหิตต่ำ"
    },
    "completeMeasurement": false,
    "unknownUnit": false
  },
{
    "id": "measurement-complete",
    "finding": "I05",
    "title": "I05 retains the typed threshold beside measurement complete",
    "case": "measurement",
    "kind": "inline-condition",
    "r5": {
      "method": {
        "text": "Take"
      },
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "timeOfDay": [
            "08:00:00"
          ]
        }
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ]
    },
    "graph": {
      "sourceText": "",
      "sourceLocale": "en",
      "sourceExtensions": [
        {
          "url": "urn:clinic:review625031-note",
          "valueString": "retain the complete fresh selected source"
        }
      ],
      "actions": [
        {
          "force": "sequence",
          "predicate": {
            "lemma": "call",
            "display": "Call",
            "semanticClass": "counsel",
            "i18n": {
              "th": "โทร"
            }
          },
          "args": [
            {
              "role": "object",
              "text": "the clinic",
              "i18n": {
                "en": "the clinic",
                "th": "คลินิก"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 0
          },
          "sourceText": "",
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ],
      "relations": [
        {
          "kind": "if",
          "toActionIndex": 0,
          "text": "if low blood pressure",
          "condition": {
            "role": "condition",
            "text": "low blood pressure",
            "normalized": "low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "mmHg",
              "text": "SBP below 90 mmHg"
            },
            "i18n": {
              "en": "SBP < 90 mmHg",
              "th": "SBP < 90 mmHg"
            },
            "sourceId": "measurement-complete",
            "sourceExtensions": [
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ]
    },
    "expectedMeasurement": {
      "kind": "measurement",
      "name": "sbp",
      "operation": "lt",
      "value": 90,
      "unit": "mmHg",
      "text": "SBP below 90 mmHg"
    },
    "expectedLabel": {
      "en": "SBP < 90 mmHg",
      "th": "SBP < 90 mmHg"
    },
    "completeMeasurement": true,
    "unknownUnit": false
  },
{
    "id": "measurement-unknown-unit",
    "finding": "I05",
    "title": "I05 retains the typed threshold beside measurement unknown unit",
    "case": "measurement",
    "kind": "inline-condition",
    "r5": {
      "method": {
        "text": "Take"
      },
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "timeOfDay": [
            "08:00:00"
          ]
        }
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ]
    },
    "graph": {
      "sourceText": "",
      "sourceLocale": "en",
      "sourceExtensions": [
        {
          "url": "urn:clinic:review625031-note",
          "valueString": "retain the complete fresh selected source"
        }
      ],
      "actions": [
        {
          "force": "sequence",
          "predicate": {
            "lemma": "call",
            "display": "Call",
            "semanticClass": "counsel",
            "i18n": {
              "th": "โทร"
            }
          },
          "args": [
            {
              "role": "object",
              "text": "the clinic",
              "i18n": {
                "en": "the clinic",
                "th": "คลินิก"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 0
          },
          "sourceText": "",
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ],
      "relations": [
        {
          "kind": "if",
          "toActionIndex": 0,
          "text": "if low blood pressure",
          "condition": {
            "role": "condition",
            "text": "low blood pressure",
            "normalized": "low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "clinic-units",
              "text": "SBP below 90 clinic-units"
            },
            "i18n": {
              "en": "low blood pressure",
              "th": "ความดันโลหิตต่ำ"
            },
            "sourceId": "measurement-unknown-unit",
            "sourceExtensions": [
              {
                "url": "urn:clinic:review625031-note",
                "valueString": "retain the complete fresh selected source"
              }
            ]
          },
          "sourceExtensions": [
            {
              "url": "urn:clinic:review625031-note",
              "valueString": "retain the complete fresh selected source"
            }
          ]
        }
      ]
    },
    "expectedMeasurement": {
      "kind": "measurement",
      "name": "sbp",
      "operation": "lt",
      "value": 90,
      "unit": "clinic-units",
      "text": "SBP below 90 clinic-units"
    },
    "expectedLabel": {
      "en": "low blood pressure",
      "th": "ความดันโลหิตต่ำ"
    },
    "completeMeasurement": false,
    "unknownUnit": true
  }
] as unknown as Review625031Fixture[];
function review625031Provider(fixture: Review625031Fixture): () => void {
  if (!fixture.weekdayProvider) return () => {};
  const previous = review625031.getAdviceLocaleAdapter("en"), features = previous.medicationConditions!;
  review625031.registerAdviceLocaleAdapter({ ...previous, medicationConditions: { ...features,
    calendar: { ...features.calendar, weekdays: [...features.calendar.weekdays, {
      day: fixture.weekdayProvider.day,
      patterns: [new RegExp(fixture.weekdayProvider.pattern, fixture.weekdayProvider.flags)]
    }] }
  } });
  return () => review625031.registerAdviceLocaleAdapter(previous);
}
describe("FULL6250313744 fresh graph semantics and complete wording", () => {
  for (const fixture of review625031Fixtures) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture), restore = review625031Provider(fixture);
    try {
      for (const [formIndex, input] of review625031Views(fixture).entries()) {
        const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
        const beforeCourse = structuredClone(course), member = course.stages[0].administrations[0];
        const graph = member.syntax?.instructionGraph!;
        const text = (locale: string) => review625031.formatSig(input, "long", { locale, realizationMode: "normalized" });
        const en = text("en"), th = text("th");
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        if (fixture.case === "time") {
          const expected = fixture.graph!.actions[0].args.find(argument => argument.role === review625031.AdviceArgumentRole.Time)!;
          const time = graph.actions.find(action => action.predicate.lemma === "call")!.args.find(argument => argument.role === review625031.AdviceArgumentRole.Time)!;
          expect(time).toMatchObject({ text: expected.text, normalized: expected.normalized,
            relation: review625031.AdviceRelation.Before, quantity: { value: 15, unit: "min" },
            i18n: expected.i18n, sourceId: expected.sourceId, sourceExtensions: expected.sourceExtensions });
          expect(en.toLowerCase()).toContain(fixture.expectedEn!);
          expect(th).toContain(fixture.expectedTh!);
          expect(en.match(/\b15\s+minutes\b/giu)).toHaveLength(1);
          expect(th.match(/15\s*นาที/gu)).toHaveLength(1);
          expect(th.split(fixture.expectedTh!)).toHaveLength(2);
        } else if (fixture.case === "measurement") {
          const condition = graph.relations![0].condition!;
          expect("operator" in condition).toBe(false);
          if ("operator" in condition) throw new Error("Expected this fixture's complete leaf condition");
          expect(condition.measurement).toMatchObject(fixture.expectedMeasurement!);
          expect(condition.i18n).toStrictEqual(fixture.expectedLabel);
          expect(condition.sourceExtensions).toContainEqual({ url: "urn:clinic:review625031-note", valueString: "retain the complete fresh selected source" });
          // This non-negated relation retains its complete authored English wording.
          expect(en).toContain("Call the clinic if low blood pressure.");
          expect(th).toContain(fixture.expectedLabel!.th);
          expect(th).toContain("SBP < 90 " + fixture.expectedMeasurement!.unit);
          if (fixture.completeMeasurement) expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
          else expect(th).toContain(fixture.expectedMeasurement!.text);
          if (fixture.unknownUnit) expect(review625031.hasUntranslatedText(input, "th")).toBe(true);
        } else if (fixture.case === "aspect") {
          const condition = graph.relations![0].condition!;
          expect("operator" in condition).toBe(false);
          if ("operator" in condition) throw new Error("Expected this fixture's selected aspect leaf");
          expect(condition.aspect).toBe(fixture.expectedAspect!.valueCode);
          if (fixture.annotated) expect(condition.sourceExtensions).toContainEqual(fixture.expectedAspect);
          else expect(condition.sourceExtensions?.filter(field => field.url === "aspect") ?? []).toStrictEqual([]);
          const encoded = build625031Condition(condition);
          expect(encoded.extension?.filter(field => field.url === "aspect")).toStrictEqual([fixture.expectedAspect]);
          expect(condition.sourceExtensions).toContainEqual({ url: "urn:clinic:review625031-note", valueString: "retain the complete fresh selected source" });
        } else if (fixture.case === "weekday") {
          expect(member.excludedWeekdays).toStrictEqual([review625031.FhirDayOfWeek.Monday]);
          expect(graph.actions[0]).toMatchObject(fixture.graph!.actions[0]);
          if (fixture.qualified) {
            expect(en.toLowerCase()).toContain(fixture.graph!.sourceText.toLowerCase());
            expect(th).toContain("before travel");
          } else {
            expect(en.toLowerCase()).not.toContain("hold");
            expect(en).not.toContain("MoonClinic");
          }
        } else {
          const action = graph.actions.find(value => value.predicate.lemma === "rinse")!;
          expect(action.args).toMatchObject(fixture.graph!.actions[0].args);
          expect(en.match(/(?<!\d)10(?!\d)/gu)).toHaveLength(1);
          expect(th.match(/(?<!\d)10(?!\d)/gu)).toHaveLength(1);
          if (fixture.labelled) {
            expect(en).toContain("clinic rinse solution");
            expect(th).toContain("น้ำยาล้างของคลินิก");
            expect(th).toContain("10 มิลลิลิตร");
          } else {
            expect(en).toContain("10 mL of saline");
            expect(th).toContain("10 mL of saline");
          }
        }
        const options = fixture.query ?? { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
        const beforeOptions = structuredClone(options);
        expect(review625031.nextDueDoses(input, options)).toStrictEqual(fixture.case === "weekday"
          ? ["2027-01-05T08:00:00+00:00", "2027-01-06T08:00:00+00:00"]
          : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(formIndex === 1
          ? { totalUnits: fixture.case === "weekday" ? 1 : 2, unit: "tab" }
          : { totalUnits: fixture.case === "weekday" ? 1 : 2, unit: "tab", quantityKind: "scheduled" });
        expect(options).toStrictEqual(beforeOptions);
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(beforeCourse);
      }
    } finally { restore(); }
    expect(fixture).toStrictEqual(savedFixture);
  });
});



describe("Independent timing on a supplied conditional instruction", () => {
  const leading = "If you feel dizzy, call the clinic";
  const complete = "If you feel dizzy before breakfast, call the clinic";
  const trailing = "Call the clinic if you feel dizzy";
  const fixtures = [
    { id: "I12-before-breakfast-scopes-leading-guard", text: leading, supplied: leading,
      expected: leading + " (If you feel dizzy before breakfast)" },
    { id: "I12-complete-timed-translation", text: leading, supplied: complete, expected: complete },
    { id: "I12-terminal-guard-takes-trailing-time", text: trailing, supplied: trailing,
      expected: trailing + " before breakfast" }
  ];

  for (const { id, text, supplied, expected } of fixtures) it(id, () => {
    const guard = text === trailing ? "if you feel dizzy" : "If you feel dizzy";
    const call = text === trailing ? "Call the clinic" : "call the clinic";
    const span = (part: string) => ({ start: text.indexOf(part), end: text.indexOf(part) + part.length });
    const graph: CanonicalInstructionGraph = {
      sourceText: text, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call",
        semanticClass: "communication", i18n: { th: "โทรติดต่อ" } },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: span(call), sourceText: call }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: guard, span: span(guard),
        condition: { role: AdviceArgumentRole.Condition, text: "dizzy", normalized: "Dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizzy", th: "เวียนศีรษะ" }, span: span("dizzy") },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM",
          relation: AdviceRelation.Before, i18n: { en: "breakfast", th: "อาหารเช้า" },
          sourceId: "independent-time", sourceExtensions: [{ url: "urn:clinic:timing-owner", valueString: "retain" }] }
      }]
    };
    const row: FhirDosage = { method: { text: "Take" }, ...doseRow(),
      additionalInstruction: [{ id: "direct-warning", text,
        _text: { id: "direct-warning-text", ...translation("en", supplied) } }],
      extension: [buildInstructionGraphExtension(graph)!] };
    const native = importCanonicalCourse([row]);
    const projected = projectCanonicalCourse(native);
    for (const input of [native, copy([row]), copy(projected.fhirNext)]) {
      const before = copy(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph).toMatchObject(graph);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toBe("Take 1 tablet once daily at 8:00 am. " + expected + ".");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("ก่อนอาหารเช้า")).toHaveLength(2);
      expect(th.split("โทรติดต่อคลินิก")).toHaveLength(2);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      if (supplied === leading) for (const returned of ["", "Complete clinic wording."]) {
        let calls = 0;
        const output = formatSig(input, "long", { locale: "en", realizationMode: "normalized", i18n: {
          formatLong: function provider(this: { formatLong?: unknown }, context) {
            calls++;
            expect(arguments).toHaveLength(1);
            expect(this.formatLong).toBe(provider);
            expect(context.defaultText).toBe(en);
            expect(context.formatDefault("long")).toBe(en);
            expect(context.formatDefault("long")).toBe(en);
            return returned;
          }
        } });
        expect(output).toBe(returned);
        expect(calls).toBe(1);
      }
      expect(input).toEqual(before);
    }
  });
});

type Q223Api = typeof import("../src/index");
type Q223Fixture = {
  id: string; family: "weekday" | "guard" | "frame" | "boolean" | "amount";
  row: FhirDosage; graph?: CanonicalInstructionGraph;
  predicate?: import("../src").MedicationCondition; days?: import("../src").FhirDayOfWeek[];
  independent?: boolean; qualified?: boolean; operator?: "any" | "all"; value?: number; role?: string;
  conditionKey?: string;
};
export function q223Fixtures(M: Q223Api): Q223Fixture[] {
  const { AdviceArgumentRole: A, AdviceRelation: L, AdviceForce: F, FhirPeriodUnit: U } = M;
  const result: Q223Fixture[] = [];
  const row = (graph?: CanonicalInstructionGraph): FhirDosage => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: U.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    ...(graph ? { extension: [M.buildInstructionGraphExtension(graph)!] } : {})
  });
  for (const [role, value, id] of [
    ["ordered", undefined, "ordered-incomplete"], ["ordered", 0, "ordered-zero"],
    ["ordered", 2, "ordered-numeric"], ["calculated", undefined, "calculated-incomplete"]
  ] as const) {
    const input = row();
    input.doseAndRate = [{ type: { coding: [{
      system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: role
    }] }, doseQuantity: { ...(value === undefined ? {} : { value }), unit: "mg" } }];
    result.push({ id, family: "amount", row: input, value, role });
  }
  return result;
}
export function q223Native(f: Q223Fixture): import("../src").CanonicalCourse {
  const repeat = f.row.timing!.repeat!, source = f.graph?.sourceText ?? "";
  return { kind: "course", stages: [{ administrations: [{
    kind: "administration",
    amounts: f.row.doseAndRate!.map(amount => ({ quantity: structuredClone(amount.doseQuantity),
      ...(amount.type ? { role: structuredClone(amount.type) } : {}) })),
    schedule: { recurrence: { frequency: repeat.frequency, period: repeat.period,
      periodUnit: repeat.periodUnit, clocks: structuredClone(repeat.timeOfDay) } },
    ...(f.predicate ? { predicate: structuredClone(f.predicate) } : {}),
    ...(f.days ? { excludedWeekdays: [...f.days] } : {}),
    ...(f.graph ? { syntax: { kind: "administration" as const, rawText: source,
      raw: { text: source, start: 0, end: source.length }, leftovers: [], evidence: [], confidence: 1,
      instructionGraph: structuredClone(f.graph) } } : {})
  }] }] };
}
export function q223Views(M: Q223Api, f: Q223Fixture) {
  const native = q223Native(f), projection = M.projectCanonicalCourse(native);
  const fresh = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  return [
    { form: "native", input: native },
    { form: "directR5", input: fresh([f.row]) },
    { form: "directR6", input: fresh({ step: [{ component: [f.row] }] } as FhirR6DosageInstruction) },
    { form: "projectedR5", input: fresh(M.toFhirR5Dosages(projection.fhirNext)) },
    { form: "projectedR6", input: fresh(projection.fhirNext) }
  ];
}

import * as Q223 from "../src/index";
describe("FULL622223 complete authored instruction ownership", () => {
  it.each(q223Fixtures(Q223))("preserves complete selected clinical meaning: $id", fixture => {
    const original = structuredClone(fixture);
    for (const { form, input } of q223Views(Q223, fixture)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(member.amounts?.[0].quantity, form).toMatchObject(fixture.row.doseAndRate![0].doseQuantity!);
      expect(member.amounts?.[0].role, form).toEqual(fixture.row.doseAndRate![0].type);
      if (fixture.value === undefined) {
        expect(en, form).toContain((fixture.role === "ordered" ? "Ordered" : "Calculated") + " dose: unspecified mg");
        expect(member.amounts?.[0].quantity?.value, form).toBeUndefined();
      } else {
        expect(en, form).toContain("Use " + fixture.value + " mg");
        expect(en, form).not.toContain("Ordered dose:");
      }
      expect(input, form).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(original);
  });
});
