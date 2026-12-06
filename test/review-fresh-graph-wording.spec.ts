import { describe, expect, it } from "vitest";
import { buildActionExtension } from "../src/instruction-graph-fhir";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse,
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
          .toThrow(/no executable frequency or dosing time/iu);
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
