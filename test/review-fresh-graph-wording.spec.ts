import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse,
  projectCanonicalCourse, toDosageDetails, toFhirR5Dosages, nextDueDoses,
  calculateTotalUnits, hasUntranslatedText,
  type AdviceFrame, type CanonicalInstructionGraph, type FhirDosage,
  type FhirR6DosageInstruction, type FhirExtension
} from "../src/index";

import { setDosageCondition, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";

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
/** Thai needs a visible boundary next to digits and Latin letters. */
const gluedThai = /[\u0E00-\u0E7F][0-9A-Za-z]|[0-9A-Za-z][\u0E00-\u0E7F]/u;
/** "Call the clinic if low blood pressure (SBP < 90 mmHg)": one sentence with one label and one threshold. */
function expectLabelledThreshold(en: string, th: string) {
  for (const once of [/call the clinic/giu, /\bif\b/giu, /low blood pressure/giu, /(?<!\d)90 mmHg\b/gu, /(?<!\d)90(?!\d)/gu])
    expect(en.match(once)).toHaveLength(1);
  for (const once of [/โทร\S*\s*คลินิก/gu, /ถ้า/gu, /ความดันโลหิตต่ำ/gu, /(?<!\d)90 mmHg\b/gu, /(?<!\d)90(?!\d)/gu])
    expect(th.match(once)).toHaveLength(1);
  expect(en).toMatch(/if [^.]*(?:<|below)\s*90/iu);
  expect(th).toMatch(/ถ้า[^.]*(?:<|ต่ำกว่า|น้อยกว่า)\s*90/u);
  expect(th).not.toMatch(/\b(?:if|low|below|blood|pressure)\b/iu);
  expect(th).not.toMatch(gluedThai);
}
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
    extension: [...buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [action] })!.extension!,
      { url: "graphRelation", extension: [{ url: "kind", valueCode: "if" }, { url: "toActionIndex", valueInteger: 0 },
        { url: "text", valueString: "If " + text }, condition] }]
  };
  return [{ ...doseRow(), extension: [marker] }];
}
/** The clinic's names for its own coded activity: agreeing, incomplete ("wound" lost), or complete but different. */
const activityNames = {
  identical: { en: "wound cleaning", th: "การทำความสะอาดแผล" },
  different: { en: "cleaning", th: "การทำความสะอาด" },
  "two-names": { en: "cleaning the wound", th: "การล้างแผล" }
};
function activityWordingInput(kind: keyof typeof activityNames) {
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
          _text: { extension: [...translation("en", activityNames[kind].en).extension,
            ...translation("th", activityNames[kind].th).extension] } } }]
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
  { id: "activity-different", input: () => activityWordingInput("different") },
  { id: "activity-identical", input: () => activityWordingInput("identical") },
  { id: "route-local", input: () => routeInput(false) },
  { id: "route-whole-translation", input: () => routeInput(false, true) },
  { id: "route-known", input: () => routeInput(true) },
  { id: "method-display-th", input: () => methodDisplayInput(false) },
  { id: "method-authored-en", input: () => methodDisplayInput(true) },
  { id: "activity-two-names", input: () => activityWordingInput("two-names") }
];

const dailyTablet = { en: "Use 1 tablet once daily at 8:00 am. ", th: "ใช้ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00. " };
const tablet = (en: string, th: string) => ({ en: dailyTablet.en + en, th: dailyTablet.th + th });
const suppliedThaiGroup = "โทรติดต่อแพทย์ของคุณถ้าข้อความเงื่อนไขที่แพทย์กำหนด.";
const fixtureLabels: Record<string, { en: string; th: string }> = {
  // Two separate facts: the posture in which dizziness occurs, and the time after which it still persists.
  "timing-qualified": tablet("If dizziness while standing persists after walking, call your doctor.",
    "ถ้าหลังเดินแล้วยังเวียนศีรษะขณะยืน ให้โทรติดต่อแพทย์ของคุณ."),
  "timing-plain": tablet("If dizziness persists after walking, call your doctor.",
    "ถ้าหลังเดินแล้วยังเวียนศีรษะ ให้โทรติดต่อแพทย์ของคุณ."),
  "timing-contained": tablet("If dizziness persists after walking, call your doctor.",
    "ถ้าหลังเดินแล้วยังเวียนศีรษะ ให้โทรติดต่อแพทย์ของคุณ."),
  "inline-explicit": tablet("If you develop a rash, do not take it unless your clinician clears you.",
    "ถ้ามีผื่น ห้ามรับประทานยานี้เว้นแต่แพทย์อนุญาตให้ใช้ยา."),
  "inline-inherited": tablet("If you develop a rash, do not take it unless your clinician clears you.",
    "ถ้ามีผื่น ห้ามรับประทานยานี้เว้นแต่แพทย์อนุญาตให้ใช้ยา."),
  // Both exceptions have supplied Thai and the clinician wrote "and": one unless owns both, all in Thai.
  "inline-same": tablet("Do not take it unless your clinician clears you and your symptoms resolve.",
    "ห้ามรับประทานยานี้เว้นแต่แพทย์อนุญาตให้ใช้ยา และ อาการหายแล้ว."),
  "compound-all": tablet("Call your doctor if dizzy and nauseated.", suppliedThaiGroup),
  "compound-any": tablet("Call your doctor if dizzy or nauseated.", suppliedThaiGroup),
  "compound-not": tablet("Call your doctor if not dizzy.", suppliedThaiGroup),
  // One coded activity and one relation are one event, however many names were supplied for it. The clinic's
  // names omit "wound", but wound (แผล) and cleaning a wound are ordinary supported words, so the Thai is complete.
  "activity-different": { en: "Apply 1 g after wound cleaning.", th: "ทา 1 g หลังการทำความสะอาดแผล." },
  "activity-two-names": { en: "Apply 1 g after wound cleaning.", th: "ทา 1 g หลังการล้างแผล." },
  "activity-identical": { en: "Apply 1 g after wound cleaning.", th: "ทา 1 g หลังการทำความสะอาดแผล." },
  "route-local": { en: "Use 1 mL through the existing central line once daily at 8:00 am.",
    th: "ใช้ครั้งละ 1 มิลลิลิตร ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่ วันละครั้ง เวลา 08:00." },
  "route-whole-translation": { en: "Use 1 mL through the existing central line once daily at 8:00 am.",
    th: "ใช้ครั้งละ 1 มิลลิลิตร ผ่านสายสวนหลอดเลือดส่วนกลางเดิม วันละครั้ง เวลา 08:00." },
  // The Thai text translates the English route display; it is not extra information for an English reader.
  "route-known": { en: "Inject 1 mL intravenously (เส้นเลือดที่กำหนด) once daily at 8:00 am.",
    th: "ฉีดครั้งละ 1 มิลลิลิตร เข้าหลอดเลือดดำ (เส้นเลือดที่กำหนด) วันละครั้ง เวลา 08:00." },
  "method-display-th": { en: "การให้ยาตามที่กำหนด 1 tablet once daily at 8:00 am. Avoid alcohol.",
    th: "การให้ยาตามที่กำหนดครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00. หลีกเลี่ยงแอลกอฮอล์." },
  "method-authored-en": { en: "Use as instructed 1 tablet once daily at 8:00 am. Avoid alcohol.",
    th: "Use as instructed ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00. หลีกเลี่ยงแอลกอฮอล์." }
};
const untranslatedThai = ["method-authored-en"];

describe("fresh graph wording ownership", () => {
  it.each(fixtureFactories)("$id preserves independently supplied wording and clinical facts", fixture => {
    const input = fixture.input(), before = JSON.stringify(input), id = fixture.id;
    const unit = id.startsWith("activity-") ? "g" : id.startsWith("route-") ? "mL" : "tab";
    for (const { value, view } of independentViews(input)) {
      const saved = JSON.stringify(value), course = importCanonicalCourse(value);
      const label = (locale: string, style: "short" | "long") =>
        formatSig(value, style, { locale, realizationMode: "normalized" });
      expect({ en: label("en", "long"), th: label("th", "long") }, view).toEqual(fixtureLabels[id]);
      expect(label("en", "short"), view).toContain("1 " + unit);
      expect(label("th", "short"), view).toContain("1 " + { g: "g", mL: "มล.", tab: "เม็ด" }[unit]);
      expect(hasUntranslatedText(value, "th"), view).toBe(untranslatedThai.includes(id));
      // An unlabelled local route display has no declared language to check.
      if (id !== "route-local" && id !== "route-whole-translation")
        expect(hasUntranslatedText(value, "en"), view).toBe(id === "method-display-th" || id === "route-known");
      const projection = projectCanonicalCourse(course);
      expect(projection.fhir, view).toHaveLength(1);
      expect(projection.fhirNext.step, view).toHaveLength(1);
      expect(projection.fhirNext.step![0].component, view).toHaveLength(1);
      const rows = [projection.fhir[0], projection.fhirNext.step![0].component![0]];
      if (!id.startsWith("activity-")) for (const row of rows) expect(row.timing?.repeat, view).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"]
      });
      if (id.startsWith("compound-")) {
        // The exchanged condition keeps its logic and every supplied annotation.
        const suppliedCondition = (input as FhirDosage[])[0].extension![0].extension!
          .find(field => field.url === "graphRelation")!.extension!.find(field => field.url === "condition")!;
        for (const row of rows) {
          const condition = row.extension?.find(field => field.url === (input as FhirDosage[])[0].extension![0].url)
            ?.extension?.find(field => field.url === "graphRelation")?.extension?.find(field => field.url === "condition");
          expect(condition?.extension, view).toHaveLength(suppliedCondition.extension!.length);
          expect(condition?.extension, view).toEqual(expect.arrayContaining(suppliedCondition.extension!));
        }
      } else if (id.startsWith("inline-") || id.startsWith("timing-")) {
        // The action, its polarity and every supplied condition and time leave exactly as they arrived.
        for (const row of rows) expect(row.extension, view).toEqual((input as FhirDosage[])[0].extension);
      } else if (id.startsWith("activity-")) {
        expect(label("en", "short"), view).toBe("1 g after wound cleaning");
        expect(label("th", "short") + ".", view).toBe(fixtureLabels[id].th.replace("ทา ", ""));
        // The label names the event once; both supplied names stay on the exchanged dosage.
        const supplied = (input as FhirDosage[])[0];
        for (const row of rows) {
          expect(row.timing?.repeat?.extension, view).toEqual(supplied.timing!.repeat!.extension);
          expect(row.extension, view).toEqual(supplied.extension);
        }
      } else if (id.startsWith("route-")) {
        expect(label("th", "short"), view).toContain(id === "route-local" ? "ผ่านสายสวนหลอดเลือดดำส่วนกลางที่มีอยู่"
          : id === "route-known" ? "เส้นเลือดที่กำหนด" : "ผ่านสายสวนหลอดเลือดส่วนกลางเดิม");
        if (id === "route-known") expect(label("en", "short"), view).toBe("1 mL IV เส้นเลือดที่กำหนด 1x/d 08:00");
        else expect(label("en", "short").match(/through the existing central line/giu), view).toHaveLength(1);
        // The clinic's route code, display and translations leave exactly as they arrived.
        const suppliedRoute = (input as FhirR6DosageInstruction).step![0].component![0].route;
        for (const row of rows) expect(row.route, view).toEqual(suppliedRoute);
      } else if (id.startsWith("method-")) {
        // The method keeps its authored text, its code and the declared language of its display.
        const suppliedMethod = (input as FhirR6DosageInstruction).step![0].component![0].method;
        for (const row of rows) expect(row.method, view).toEqual(suppliedMethod);
      }
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const administration = course.stages[0].administrations[0];
      expect(administration.amounts).toHaveLength(1);
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      // These graph conditions remain counseling: they cannot alter the independent dosage.
      expect(administration.predicate).toBeUndefined();
      if (id.startsWith("activity-")) {
        expect(nextDueDoses(value, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: "d" }))
          .toThrow(/no executable frequency or dosing time/iu);
      } else {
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
    for (const { value, view } of independentViews(input)) {
      const saved = JSON.stringify(value), course = importCanonicalCourse(value);
      const label = (locale: string) => formatSig(value, "long", { locale, realizationMode: "normalized" });
      const en = label("en"), th = label("th");
      expect(en.startsWith(dailyTablet.en) && th.startsWith(dailyTablet.th), view).toBe(true);
      if (aspect) expect(en, view).toContain(relationText);
      else expect(en, view).toMatch(qualified
        ? /\bif (?:you (?:feel dizzy|have dizziness) while standing|dizziness while standing occurs) after breakfast\b/iu
        : /\bif (?:you (?:feel dizzy|have dizziness)|dizziness occurs) after breakfast\b/iu);
      for (const once of [/dizz(?:y|iness)/giu, /after/giu, /breakfast/giu, /call the clinic/giu]) expect(en.match(once), view).toHaveLength(1);
      // One Thai condition states symptom, posture, change and time, then the call; nothing stays in English.
      const guard = th.slice(dailyTablet.th.length);
      expect(guard, view).toMatch(/ถ้า[^.]*โทรติดต่อคลินิก/u);
      expect(guard, view).toContain(qualified ? "เวียนศีรษะขณะยืน" : "เวียนศีรษะ");
      expect(guard.match(/หลังอาหารเช้า/gu), view).toHaveLength(1);
      expect(guard.includes("ยัง"), view).toBe(aspect === "persists");
      expect(guard.includes("มากขึ้น"), view).toBe(aspect === "worsens");
      expect(guard, view).not.toMatch(/[A-Za-z]/u);
      for (const locale of ["en", "th"]) expect(hasUntranslatedText(value, locale), view + locale).toBe(false);
      const { fhir, fhirNext } = projectCanonicalCourse(course);
      for (const row of [fhir[0], fhirNext.step![0].component![0]])
        expect(row.extension, view).toEqual(input[0].extension);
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
      if (aspect) expect(en).toContain(relationText);
      else expect(en).toMatch(/\bif (?:you (?:feel dizzy|have dizziness)|dizziness occurs)\b/iu);
      expect(en.match(/dizz(?:y|iness)/giu)).toHaveLength(1);
      expect(en).toMatch(/call the clinic/iu);
      const guard = th.slice(dailyTablet.th.length);
      expect(en.startsWith(dailyTablet.en) && th.startsWith(dailyTablet.th)).toBe(true);
      expect(guard).toMatch(/ถ้า[^.]*โทรติดต่อคลินิก/u);
      expect(guard.match(/เวียนศีรษะ/gu)).toHaveLength(1);
      expect(guard).not.toMatch(/[A-Za-z]/u);
      expect(guard.includes("ยัง")).toBe(aspect === "persists");
      expect(guard.includes("มากขึ้น")).toBe(aspect === "worsens");
      for (const locale of ["en", "th"]) expect(hasUntranslatedText(value, locale)).toBe(false);
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(value));
      for (const row of [fhir[0], fhirNext.step![0].component![0]]) expect(row.extension).toEqual(input[0].extension);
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
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.startsWith(dailyTablet.en) && th.startsWith(dailyTablet.th)).toBe(true);
      expect(en).toContain(relationText);
      for (const once of [/dizziness/giu, /nausea/giu, /call the clinic/giu]) expect(en.match(once)).toHaveLength(1);
      // Either symptom is enough; the posture belongs to the dizziness only.
      const guard = th.slice(dailyTablet.th.length);
      expect(guard).toMatch(qualified ? /ถ้าเวียนศีรษะขณะยืน\s*หรือ\s*คลื่นไส้[^.]*โทรติดต่อคลินิก/u
        : /ถ้าเวียนศีรษะ\s*หรือ\s*คลื่นไส้[^.]*โทรติดต่อคลินิก/u);
      expect(guard).not.toMatch(/[A-Za-z]/u);
      for (const locale of ["en", "th"]) expect(hasUntranslatedText(value, locale)).toBe(false);
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(value));
      for (const row of [fhir[0], fhirNext.step![0].component![0]]) expect(row.extension).toEqual(input[0].extension);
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
      const saved = JSON.stringify(value);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.startsWith(dailyTablet.en) && th.startsWith(dailyTablet.th)).toBe(true);
      expect(en.toLowerCase()).toContain("do not take it if " + body);
      for (const once of [/\brash\b/gu, /\bswelling\b/gu]) expect(en.match(once)).toHaveLength(1);
      // Both symptoms have supplied Thai and the clinician's connector is known, typed or not.
      const warning = th.slice(dailyTablet.th.length);
      expect(warning).toContain("ห้ามรับประทานยานี้");
      expect(warning).toMatch(connector === "or" ? /ถ้า(?:มี)?ผื่น\s*หรือ\s*(?:มี)?(?:อาการ)?บวม/u
        : /ถ้า(?:มี)?ผื่น\s*และ\s*(?:มี)?(?:อาการ)?บวม/u);
      for (const once of [/ผื่น/gu, /บวม/gu]) expect(warning.match(once)).toHaveLength(1);
      expect(warning).not.toMatch(/[A-Za-z]/u);
      for (const locale of ["en", "th"]) expect(hasUntranslatedText(value, locale)).toBe(false);
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(value));
      for (const row of [fhir[0], fhirNext.step![0].component![0]]) expect(row.extension).toEqual(input[0].extension);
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
      const { fhir, fhirNext } = projectCanonicalCourse(course);
      for (const row of [fhir[0], fhirNext.step![0].component![0]])
        expect(row.extension).toEqual(fixture.input[0].extension);
      expect(nextDueDoses(value, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow("The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply.");
      for (const locale of ["en", "th"]) for (const style of ["long"] as const) {
        const text = formatSig(value, style, { locale, realizationMode: "normalized" });
        if (fixture.family === "amount") {
          expect(text.match(/(?<![\d.])1\s*(?:g(?:rams?)?(?![a-z])|กรัม)/giu) ?? []).toHaveLength(1);
          expect(text.match(/(?<![\d.])2\s*(?:g(?:rams?)?(?![a-z])|กรัม)/giu) ?? [])
            .toHaveLength(fixture.kind === "independent" ? 1 : 0);
          expect(text).toContain(locale === "en" ? "cream" : "ครีม");
          // The product, its amount and where it goes read as one direction with separated words.
          expect(text).toMatch(locale === "en" ? /cream to (?:the )?left knee/iu : /(?:บริเวณ|ที่)\s*เข่าซ้าย/u);
          expect(text).not.toMatch(gluedThai);
          expect(hasUntranslatedText(value, locale)).toBe(false);
          if (fixture.kind === "independent") {
            expect(text).toMatch(locale === "en"
              ? /\bApply\s+1\s*(?:g(?:rams?)?)(?![a-z])/iu : /ทา\s*1\s*(?:g(?![a-z])|กรัม)/iu);
            expect(text).toMatch(locale === "en"
              ? /(?:2\s*g(?:rams?)?\s+cream|cream\s+2\s*g(?:rams?)?)(?![a-z])/iu
              : /(?:2\s*(?:g(?![a-z])|กรัม)\s*ครีม|ครีม\s*2\s*(?:g(?![a-z])|กรัม))/iu);
            // Two bare amounts in a row would leave the dose unclear: 1 g is taken from the 2 g.
            expect(text).toMatch(locale === "en" ? /1\s*g(?:rams?)? from /iu : /1\s*(?:g|กรัม)\s*จาก/iu);
          }
        } else {
          expect(text).toMatch(locale === "en" ? /^Call your doctor/u : /^โทรหา\s*แพทย์ของคุณ/u);
          expect(text).toContain(locale === "en" ? "urgent care" : "ห้องฉุกเฉิน");
          expect(hasUntranslatedText(value, locale)).toBe(false);
          if (fixture.kind === "disjunction") expect(text).toMatch(locale === "en"
            ? /doctor\s+or\s+go\s+to urgent care/iu : /แพทย์ของคุณ\s*หรือ\s*ไป\s*ห้องฉุกเฉิน/u);
          else {
            expect(text).not.toMatch(locale === "en" ? /\bor\b/iu : /หรือ/u);
            // Both actions are required; "and" and two sentences say the same.
            expect(text).toMatch(locale === "en" ? /doctor(?:\.|,? and)\s+go to urgent care/iu
              : /แพทย์ของคุณ(?:\.|\s*และ)\s*ไป\s*ห้องฉุกเฉิน/u);
          }
        }
      }
      expect(JSON.stringify(value)).toBe(before);
    }
    expect(JSON.stringify(fixture.input)).toBe(original);
  });
});

type Review621511Case = {
  id: string;
  family: "withholding" | "measurement" | "boolean" | "worsening";
  input: FhirDosage[];
  retainWarning?: boolean;
  relationWord?: string;
  operator?: "all" | "any";
  omitWorsening?: boolean;
};
function review621511WarningGraph(kind: AdviceRelation, body: string,
  condition?: NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"]): CanonicalInstructionGraph {
  const text = kind + " " + body;
  return {
    sourceText: "Hold " + text, sourceLocale: "en",
    actions: [{ force: AdviceForce.Warning,
      predicate: { lemma: "hold", semanticClass: "withhold-administration", display: "Hold" },
      args: [], span: { start: 0, end: 4 }, sourceText: "Hold" }],
    relations: [{ kind, toActionIndex: 0, text, span: { start: 5, end: 5 + text.length },
      ...(condition === undefined ? {} : { condition }) }]
  };
}
function review621511Cases(): Review621511Case[] {
  const result: Review621511Case[] = [];
  for (const [kind, selected, retainWarning] of [
    [AdviceRelation.Before, true, true], [AdviceRelation.After, true, true],
    [AdviceRelation.Until, true, true], [AdviceRelation.While, true, true],
    [AdviceRelation.If, true, false], [AdviceRelation.When, true, false],
    [AdviceRelation.When, false, true]
  ] as const) {
    const condition = selected ? { role: AdviceArgumentRole.Condition, text: "vomiting",
      normalized: "vomiting", i18n: { en: "vomiting", th: "อาเจียน" } } : undefined;
    const row = doseRow(review621511WarningGraph(kind, "vomiting", condition));
    setDosageCondition(row, { kind: "not", condition: {
      kind: "state", name: "vomiting", text: "vomiting", expected: true
    } });
    result.push({ id: "withholding/" + kind + "/" + selected, family: "withholding",
      input: [row], retainWarning, relationWord: kind });
  }
  for (const selection of ["qualitative", "identical", "different"] as const) {
    const measurement = { kind: "measurement" as const, name: "sbp", operation: "lt" as const,
      value: 90, unit: "mmHg", text: "low blood pressure" };
    const condition = selection === "qualitative" ? undefined : {
      role: AdviceArgumentRole.Condition, text: "low blood pressure",
      measurement: { ...measurement, value: selection === "identical" ? 90 : 80 }
    };
    const row = doseRow(review621511WarningGraph(AdviceRelation.If, "low blood pressure", condition));
    setDosageCondition(row, { kind: "not", condition: measurement });
    result.push({ id: "measurement/" + selection, family: "measurement",
      input: [row], retainWarning: selection !== "identical" });
  }
  for (const operator of ["any", "all"] as const) {
    const operands = [
      { role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: "rash",
        i18n: { en: "rash", th: "ผื่น" } },
      { role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: "swelling",
        i18n: { en: "swelling", th: "บวม" } }
    ];
    const graph: CanonicalInstructionGraph = {
      sourceText: "", sourceLocale: "en",
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "take", semanticClass: "administration", display: "Take",
          i18n: { th: "รับประทาน" } },
        span: { start: 0, end: 14 }, sourceText: "Do not take it",
        args: [{ role: AdviceArgumentRole.Object, text: "it", i18n: { th: "ยานี้" } },
          ...operands, { role: AdviceArgumentRole.Condition, relation: AdviceRelation.Unless,
            text: "your clinician clears you", i18n: { th: "แพทย์อนุญาตให้ใช้ยา" } }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { operator, operands } }]
    };
    result.push({ id: "boolean/" + operator, family: "boolean", operator, input: [doseRow(graph)] });
  }
  for (const omitWorsening of [false, true]) {
    const graph: CanonicalInstructionGraph = {
      sourceText: "", sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "contact", semanticClass: "communication", display: "Contact",
          realizer: "object-duration", i18n: { th: "ติดต่อ" } },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start: 0, end: 18 }, sourceText: "Contact the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: "เวียนศีรษะ" }, aspect: "worsens" } }]
    };
    result.push({ id: "worsening/" + omitWorsening, family: "worsening", omitWorsening, input: [doseRow(graph)] });
  }
  return result;
}

describe("FULL621511 graph condition semantics", () => {
  it.each(review621511Cases())("preserves the selected clinical relation: $id", fixture => {
    const original = JSON.stringify(fixture.input);
    const adapter = getInstructionActionLocaleAdapter("th");
    if (fixture.omitWorsening)
      registerInstructionActionLocaleAdapter({ ...adapter, renderConditionWorsening: undefined });
    try {
      for (const { value } of independentViews(fixture.input)) {
        const before = JSON.stringify(value), course = importCanonicalCourse(value);
        const member = course.stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        expect(graph.relations).toHaveLength(1);
        const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
        if (fixture.family === "withholding") {
          expect(member.predicate).toMatchObject({ kind: "not",
            condition: { kind: "state", name: "vomiting", expected: true } });
          expect(graph.relations![0].kind).toBe(fixture.relationWord);
          if (fixture.retainWarning) {
            expect(en).toMatch(new RegExp("\\b" + fixture.relationWord + " (?:you are )?vomiting\\b", "iu"));
            expect(en).toMatch(/\bhold\b/iu);
          } else {
            expect(en.match(/vomiting/giu)).toHaveLength(1);
            expect(en).not.toMatch(/\bhold\b/iu);
          }
        } else if (fixture.family === "measurement") {
          expect(member.predicate).toMatchObject({ kind: "not", condition: {
            kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg"
          } });
          if (fixture.retainWarning) {
            expect(en).toMatch(/\bhold\b/iu);
            expect(en).toMatch(/\bif (?:you have )?low blood pressure\b/iu);
            if (fixture.id === "measurement/different") expect(graph.relations![0].condition).toMatchObject({
              measurement: { name: "sbp", operation: "lt", value: 80, unit: "mmHg" }
            });
          } else expect(en).not.toMatch(/\bhold\b/iu);
        } else if (fixture.family === "boolean") {
          expect(graph.relations![0].condition).toMatchObject({ operator: fixture.operator });
          expect(en).toMatch(new RegExp("\\bif (?:you have (?:a )?)?rash " + (fixture.operator === "any" ? "or" : "and") + " swelling\\b", "iu"));
          expect(en.match(/\brash\b/giu)).toHaveLength(1);
          expect(en.match(/\bswelling\b/giu)).toHaveLength(1);
          if (fixture.operator === "any") expect(en.toLowerCase()).not.toContain("rash and swelling");
          expect(en.toLowerCase()).toContain("unless your clinician clears you");
          expect(th).toContain(fixture.operator === "any" ? "หรือ" : "และ");
          expect(th.match(/ผื่น/gu)).toHaveLength(1);
          expect(th.match(/บวม/gu)).toHaveLength(1);
          expect(th).toContain("เว้นแต่");
          expect.soft(th).toMatch(/เว้นแต่\s*แพทย์อนุญาตให้ใช้ยา/u);
        } else {
          expect(graph.relations![0].condition).toMatchObject({ text: "dizziness", aspect: "worsens" });
          expect(en.toLowerCase()).toContain("if dizziness worsens");
          if (fixture.omitWorsening) {
            expect(th.toLowerCase()).toContain("if dizziness worsens");
            expect(hasUntranslatedText(value, "th")).toBe(true);
          } else {
            expect(th).toContain("เวียนศีรษะ");
            expect(th).toContain("มากขึ้น");
          }
        }
        expect(JSON.stringify(value)).toBe(before);
      }
    } finally { registerInstructionActionLocaleAdapter(adapter); }
    expect(JSON.stringify(fixture.input)).toBe(original);
  });
});

import type { MedicationCondition } from "../src/index";
function review621511AspectAuditCases() {
  const shared: MedicationCondition[] = [
  {
    "kind": "any",
    "conditions": [
    {
    "kind": "state",
    "name": "rash",
    "expected": true,
    "text": "rash",
    "finding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    },
    "wording": {
    "role": "condition",
    "text": "rash",
    "normalized": "Rash",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    },
    "codings": [
    {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    ],
    "i18n": {
    "th": "มีผื่น"
    },
    "aspect": "persists",
    "components": [
    {
    "role": "qualifier",
    "text": "Persistence (finding)",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "130965009",
    "display": "Persistence (finding)"
    }
    }
    ]
    }
    },
    {
    "kind": "state",
    "name": "itching persists",
    "expected": true,
    "text": "itching persists",
    "wording": {
    "role": "condition",
    "text": "itching persists",
    "normalized": "Itching",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "418363000",
    "display": "Itching of skin",
    "i18n": {
    "en": "itching",
    "th": "คัน"
    }
    },
    "codings": [
    {
    "system": "http://snomed.info/sct",
    "code": "418363000",
    "display": "Itching of skin",
    "i18n": {
    "en": "itching",
    "th": "คัน"
    }
    }
    ],
    "i18n": {
    "en": "itching",
    "th": "คัน"
    },
    "aspect": "persists",
    "components": [
    {
    "role": "qualifier",
    "text": "Persistence (finding)",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "130965009",
    "display": "Persistence (finding)"
    }
    }
    ]
    }
    }
    ]
  },
  {
    "kind": "any",
    "conditions": [
    {
    "kind": "state",
    "name": "rash",
    "expected": true,
    "text": "rash",
    "finding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    },
    "wording": {
    "role": "condition",
    "text": "rash",
    "normalized": "Rash",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    },
    "codings": [
    {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    ],
    "i18n": {
    "th": "มีผื่น"
    },
    "aspect": "worsens",
    "components": [
    {
    "role": "qualifier",
    "text": "Worsening (qualifier value)",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "230993007",
    "display": "Worsening (qualifier value)"
    }
    }
    ]
    }
    },
    {
    "kind": "state",
    "name": "itching worsens",
    "expected": true,
    "text": "itching worsens",
    "wording": {
    "role": "condition",
    "text": "itching worsens",
    "normalized": "Itching",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "418363000",
    "display": "Itching of skin",
    "i18n": {
    "en": "itching",
    "th": "คัน"
    }
    },
    "codings": [
    {
    "system": "http://snomed.info/sct",
    "code": "418363000",
    "display": "Itching of skin",
    "i18n": {
    "en": "itching",
    "th": "คัน"
    }
    }
    ],
    "i18n": {
    "en": "itching",
    "th": "คัน"
    },
    "aspect": "worsens",
    "components": [
    {
    "role": "qualifier",
    "text": "Worsening (qualifier value)",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "230993007",
    "display": "Worsening (qualifier value)"
    }
    }
    ]
    }
    }
    ]
  }
];
  const cases = shared.map((predicate, index) => ({
    id: index === 0 ? "registered persists" : "registered worsens",
    predicate, expectedAudit: false, retainedText: index === 0 ? "rash persists" : "rash worsens"
  }));
  for (const label of ["éruption cutanée", "ผื่น", "rash from the blue bottle"]) {
    const predicate = copy(shared[0]);
    if (predicate.kind !== "any") throw new Error("expected shared state alternatives");
    const first = predicate.conditions[0];
    if (first.kind !== "state" || !first.wording) throw new Error("expected retained rash wording");
    first.wording.text = label;
    first.wording.normalized = label;
    cases.push({ id: "retained " + label, predicate, expectedAudit: true, retainedText: label });
  }
  return cases.map(item => {
    const row = doseRow();
    setDosageCondition(row, item.predicate);
    return { ...item, input: [row] };
  });
}

import { serialize as serializeAspectAudit, deserialize as deserializeAspectAudit } from "node:v8";
describe("FULL621511 registered English aspect audit", () => {
  for (const fixture of review621511AspectAuditCases()) {
    it(fixture.id, () => {
      const rawBefore = copy(fixture.input);
      for (const { value } of independentViews(fixture.input)) {
        const before = deserializeAspectAudit(serializeAspectAudit(value));
        expect(hasUntranslatedText(value, "en")).toBe(fixture.expectedAudit);
        expect(hasUntranslatedText(value, "th")).toBe(false);
        expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain(fixture.retainedText);
        expect(value).toStrictEqual(before);
      }
      expect(fixture.input).toStrictEqual(rawBefore);
    });
  }
});


describe("FULL621621 graph timing and inherited Boolean relations", () => {
  it.each(["typed", "typed-contained", "authored-contained"] as const)("retains both parts of measured condition timing: %s", kind => {
    const phrase = "If dizziness 30 minutes after breakfast";
    const timing = { role: AdviceArgumentRole.Activity, text: "breakfast", normalized: "CM",
      relation: AdviceRelation.After, quantity: { value: 30, unit: "min" },
      i18n: { en: "breakfast", th: "อาหารเช้า" },
      ...(kind !== "typed" ? { span: { start: 13, end: phrase.length } } : {}) };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }],
        span: { start: 0, end: 0 }, sourceText: "" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        ...(kind !== "typed" ? { span: { start: 0, end: phrase.length } } : {}),
        ...(kind === "authored-contained" ? { text: phrase } : {}),
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness", normalized: "dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: "เวียนศีรษะ" } },
        conditionTiming: timing }]
    };
    const input = [doseRow(graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const saved = structuredClone(value), member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.relations![0].conditionTiming).toMatchObject(timing);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      // Typed facts need a finite clause; the clinician's own contained wording may be echoed.
      expect(en).toMatch(kind === "authored-contained" ? /30 minutes after breakfast/iu
        : /\bif (?:you (?:feel dizzy|have dizziness)|dizziness occurs) 30 minutes after breakfast\b/iu);
      expect(en.match(/breakfast/gu)).toHaveLength(1);
      if (kind === "authored-contained") {
        expect(th).toContain("ถ้าเวียนศีรษะ 30 นาทีหลังอาหารเช้า");
        expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
        expect(hasUntranslatedText(value, "th")).toBe(false);
      } else {
        expect(th).toContain("30 นาทีหลังอาหารเช้า");
        expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
      }
      expect(nextDueDoses(value, query)).toHaveLength(2);
      expect(value).toStrictEqual(saved);
    }
    expect(input).toStrictEqual(original);
  });

  it.each(["all", "any"] as const)("matches the inherited edge relation without losing an explicit Unless: %s", operator => {
    const rash = { role: AdviceArgumentRole.Condition, text: "rash", i18n: { en: "rash", th: "มีผื่น" } };
    const swelling = { role: AdviceArgumentRole.Condition, text: "swelling", i18n: { en: "swelling", th: "มีอาการบวม" } };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en",
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        args: [{ role: AdviceArgumentRole.Object, text: "it", i18n: { en: "it", th: "ยานี้" } },
          { ...rash, relation: AdviceRelation.If }, { ...swelling, relation: AdviceRelation.If },
          { role: AdviceArgumentRole.Condition, text: "your clinician clears you", relation: AdviceRelation.Unless,
            i18n: { en: "your clinician clears you", th: "แพทย์อนุญาตให้ใช้ยา" } }],
        span: { start: 0, end: 0 }, sourceText: "" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: { operator, operands: [rash, swelling] } }]
    };
    const input = [doseRow(graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const saved = structuredClone(value), member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.relations![0].condition).toMatchObject({ operator, operands: [rash, swelling] });
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(new RegExp("\\bif (?:you have (?:a )?)?rash " + (operator === "any" ? "or" : "and") + " swelling\\b", "u"));
      expect(en.match(/\brash\b/gu)).toHaveLength(1);
      expect(en.match(/\bswelling\b/gu)).toHaveLength(1);
      expect(en).toContain("unless your clinician clears you");
      if (operator === "any") expect(en).not.toContain("rash and swelling");
      expect(th).toContain(operator === "any" ? "หรือ" : "และ");
      expect(th.match(/ผื่น/gu)).toHaveLength(1);
      expect(th.match(/บวม/gu)).toHaveLength(1);
      expect(th).toContain("เว้นแต่");
      expect.soft(th).toMatch(/เว้นแต่\s*แพทย์อนุญาตให้ใช้ยา/u);
      expect(value).toStrictEqual(saved);
    }
    expect(input).toStrictEqual(original);
  });
});


describe("FULL621755 typed condition timing and authored Boolean coverage", () => {
  it.each(["separate", "contained"] as const)("retains the Activity anchor in a measured condition: %s", kind => {
    const source = "If dizzy 30 minutes after cleaning, call the clinic.";
    const timingStart = source.indexOf("30"), callStart = source.indexOf("call");
    const timing = { role: AdviceArgumentRole.Activity, text: "cleaning", normalized: "cleaning",
      relation: AdviceRelation.After, quantity: { value: 30, unit: "min" },
      i18n: { en: "cleaning", th: "ทำความสะอาด" },
      span: { start: timingStart, end: source.indexOf(",") } };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }],
        span: { start: callStart, end: source.length - 1 }, sourceText: "call the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        span: { start: 0, end: kind === "contained" ? source.indexOf(",") : "If dizzy".length },
        condition: { role: AdviceArgumentRole.Condition, text: "dizzy", normalized: "dizzy",
          i18n: { en: "dizzy", th: "เวียนศีรษะ" }, span: { start: 3, end: 8 } },
        conditionTiming: timing }]
    };
    const input = [doseRow(graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const before = structuredClone(value), member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.relations![0].conditionTiming).toMatchObject(timing);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/\bif (?:you (?:are|feel) )?dizzy 30 minutes after cleaning\b/iu);
      expect(th).toMatch(/ถ้า\s*เวียนศีรษะ\s*30\s*นาที\s*หลัง\s*ทำความสะอาด/u);
      expect(en.match(/\b30\b/gu)).toHaveLength(1);
      expect(th.match(/\b30\b/gu)).toHaveLength(1);
      expect(en.match(/\bcleaning\b/gu)).toHaveLength(1);
      expect(th.match(/ทำความสะอาด/gu)).toHaveLength(1);
      expect(nextDueDoses(value, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(value).toStrictEqual(before);
    }
    expect(input).toStrictEqual(original);
  });

  it.each([
    ["complete-any", "or", "any", false],
    ["complete-all", "and", "all", false],
    ["partial-any", "or", "any", true],
    ["opposite-operator", "or", "all", false]
  ] as const)("accounts for the whole authored condition before covering it: %s", (id, connector, operator, partial) => {
    const source = "Do not take it if rash " + connector + " swelling" +
      (partial ? " or fever" : "") + " unless your clinician clears you.";
    const rash = { role: AdviceArgumentRole.Condition, text: "rash", i18n: { en: "rash", th: "มีผื่น" },
      span: { start: source.indexOf("rash"), end: source.indexOf("rash") + 4 } };
    const swelling = { role: AdviceArgumentRole.Condition, text: "swelling", i18n: { en: "swelling", th: "มีอาการบวม" },
      span: { start: source.indexOf("swelling"), end: source.indexOf("swelling") + 8 } };
    const clearanceText = "your clinician clears you";
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        args: [{ role: AdviceArgumentRole.Object, text: "it", i18n: { en: "it", th: "ยานี้" } },
          { ...rash, relation: AdviceRelation.If }, { ...swelling, relation: AdviceRelation.If },
          ...(partial ? [{ role: AdviceArgumentRole.Condition, text: "fever", relation: AdviceRelation.If,
            i18n: { en: "fever", th: "มีไข้" }, span: { start: source.indexOf("fever"), end: source.indexOf("fever") + 5 } }] : []),
          { role: AdviceArgumentRole.Condition, text: clearanceText, relation: AdviceRelation.Unless,
            i18n: { en: clearanceText, th: "แพทย์อนุญาตให้ใช้ยา" },
            span: { start: source.indexOf(clearanceText), end: source.indexOf(clearanceText) + clearanceText.length } }],
        span: { start: 0, end: source.length }, sourceText: source }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { operator, operands: [rash, swelling] } }]
    };
    const input = [doseRow(graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const before = structuredClone(value);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(new RegExp("\\bif (?:you have (?:a )?)?rash " + connector + " swelling\\b", "u"));
      if (partial) expect(en).toMatch(/\bif (?:you have (?:a )?)?rash or swelling or fever\b/u);
      if (partial) expect(th).toMatch(/rash\s+or\s+swelling\s+or\s+fever|มีผื่น\s*หรือ\s*มีอาการบวม\s*หรือ\s*มีไข้/u);
      expect(en).toContain("unless your clinician clears you");
      expect(th).toMatch(/เว้นแต่\s*แพทย์อนุญาตให้ใช้ยา/u);
      if (id.startsWith("complete-")) {
        expect(en.match(/\brash\b/gu)).toHaveLength(1);
        expect(en.match(/\bswelling\b/gu)).toHaveLength(1);
        expect(th.match(/ผื่น/gu)).toHaveLength(1);
        expect(th.match(/บวม/gu)).toHaveLength(1);
        expect(th).toContain(operator === "any" ? "หรือ" : "และ");
      }
      expect(value).toStrictEqual(before);
    }
    expect(input).toStrictEqual(original);
  });
});


describe("FULL621755 selected Activity concept offset followthrough", () => {
  it.each(["separate", "contained"] as const)("keeps a selected Activity concept separate from its measured offset: %s", kind => {
    const source = "If dizzy 30 minutes after cleaning, call the clinic.";
    const timingStart = source.indexOf("30"), callStart = source.indexOf("call");
    const timing = { role: AdviceArgumentRole.Activity, conceptId: "cleaning", text: "cleaning", normalized: "cleaning",
      relation: AdviceRelation.After, quantity: { value: 30, unit: "min" },
      i18n: { en: "cleaning", th: "ทำความสะอาด" },
      span: { start: timingStart, end: source.indexOf(",") } };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }],
        span: { start: callStart, end: source.length - 1 }, sourceText: "call the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        span: { start: 0, end: kind === "contained" ? source.indexOf(",") : "If dizzy".length },
        condition: { role: AdviceArgumentRole.Condition, text: "dizzy", normalized: "dizzy",
          i18n: { en: "dizzy", th: "เวียนศีรษะ" }, span: { start: 3, end: 8 } },
        conditionTiming: timing }]
    };
    const input = [doseRow(graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const before = structuredClone(value), member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.relations![0].conditionTiming).toMatchObject(timing);
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/\bif (?:you (?:are|feel) )?dizzy 30 minutes after cleaning\b/iu);
      expect(th).toMatch(/ถ้า\s*เวียนศีรษะ\s*30\s*นาที\s*หลัง\s*ทำความสะอาด/u);
      expect(en.match(/\b30\b/gu)).toHaveLength(1);
      expect(th.match(/\b30\b/gu)).toHaveLength(1);
      expect(en.match(/\bcleaning\b/gu)).toHaveLength(1);
      expect(th.match(/ทำความสะอาด/gu)).toHaveLength(1);
      expect(nextDueDoses(value, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(value).toStrictEqual(before);
    }
    expect(input).toStrictEqual(original);
  });
});


type Q954Api = typeof import("../src");
type Q954Fixture = {
  id: string; family: "timing" | "theme" | "finding" | "preparation";
  graph: CanonicalInstructionGraph; row: FhirDosage;
  predicate?: import("../src").MedicationCondition;
  keep?: boolean; contained?: boolean; concentration?: boolean;
};
export function q954Fixtures(M: Q954Api): Q954Fixture[] {
  const { AdviceArgumentRole: A, AdviceRelation: L, AdviceForce: F,
    AdvicePolarity: P, FhirPeriodUnit: U, buildInstructionGraphExtension: build,
    setDosageCondition: setCondition } = M;
  const rows: Q954Fixture[] = [];
  const daily = (graph: CanonicalInstructionGraph, value = 1, unit = "tab"): FhirDosage => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: U.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value, unit } }], extension: [build(graph)!]
  });
  for (const role of [A.Time, A.Activity]) for (const contained of [false, true]) {
    const source = "If dizziness 30 minutes after breakfast, contact the clinic.";
    const timingStart = source.indexOf("30"), actionStart = source.indexOf("contact");
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en",
      actions: [{ force: F.Instruction, predicate: { lemma: "contact", display: "Contact",
        semanticClass: "communication", i18n: { th: "ติดต่อ" } },
        args: [{ role: A.Object, text: "the clinic", codings: [], i18n: { th: "คลินิก" } }],
        span: { start: actionStart, end: source.length - 1 }, sourceText: "contact the clinic" }],
      relations: [{ kind: L.If, toActionIndex: 0,
        ...(contained ? { span: { start: 0, end: source.indexOf(",") } } : {}),
        condition: { role: A.Condition, text: "dizziness", normalized: "dizziness", codings: [],
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { th: "เวียนศีรษะ" }, span: { start: 3, end: 12 } },
        conditionTiming: { role, text: "breakfast", normalized: "CM", relation: L.After, codings: [],
          quantity: { value: 30, unit: "min" }, i18n: { en: "breakfast", th: "อาหารเช้า" },
          sourceId: "selected-condition-time", sourceExtensions: [
            { url: "urn:clinic:condition-time-note", valueString: "original adjunct metadata" }
          ], span: { start: timingStart, end: source.indexOf(",") } } }]
    };
    rows.push({ id: "condition-" + role + "-" + (contained ? "contained" : "separate"),
      family: "timing", graph, row: daily(graph), contained });
  }
  for (const kind of ["spanless", "disjoint", "contained"] as const) {
    const concentration = kind !== "contained";
    const themeText = concentration ? "cream (1 g per 100 g)" : "1 g cream";
    const source = concentration ? "Apply 1 g cream (1 g per 100 g) to left knee." : "Apply 1 g cream to left knee.";
    const amountStart = source.indexOf("1 g"), themeStart = concentration ? source.indexOf("cream") : amountStart;
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
      force: F.Instruction, predicate: { lemma: "apply", display: "Apply", semanticClass: "application",
        realizer: "site-relation", i18n: { th: "ทา" } },
      args: [
        { role: A.Amount, text: "1 g", normalized: "1 g", codings: [], quantity: { value: 1, unit: "g" },
          ...(kind === "spanless" ? {} : { span: { start: amountStart, end: amountStart + 3 } }) },
        { role: A.Theme, text: themeText, codings: [],
          ...(kind === "spanless" ? {} : { span: { start: themeStart, end: themeStart + themeText.length } }) },
        { role: A.Site, text: "left knee", normalized: "left knee", codings: [], i18n: { th: "เข่าซ้าย" },
          span: { start: source.indexOf("left knee"), end: source.indexOf("left knee") + 9 } }
      ], span: { start: 0, end: source.length - 1 }, sourceText: source.slice(0, -1)
    }] };
    rows.push({ id: "theme-" + kind, family: "theme", graph, row: { extension: [build(graph)!] }, concentration });
  }
  const coding = { system: "urn:clinic:findings", code: "rash-one", display: "Rash" };
  const other = { system: "urn:clinic:findings", code: "rash-two", display: "Different rash finding" };
  const cases = [
    { id: "singular-uncoded", selected: { coding, codings: [] }, codedGuard: false, keep: true },
    { id: "repeated-uncoded", selected: { codings: [coding] }, codedGuard: false, keep: true },
    { id: "repeated-matching", selected: { codings: [coding] }, codedGuard: true, keep: false },
    { id: "both-disagree", selected: { coding, codings: [other] }, codedGuard: true, keep: true },
    { id: "repeated-disagree", selected: { codings: [coding, other] }, codedGuard: true, keep: true }
  ];
  for (const c of cases) {
    const source = "Do not swallow if rash";
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: F.Warning, polarity: P.Negate,
        predicate: { lemma: "swallow", display: "Swallow", semanticClass: "ingest" },
        args: [], sourceText: "Do not swallow", span: { start: 0, end: 14 } }],
      relations: [{ kind: L.If, toActionIndex: 0, text: "if rash", span: { start: 15, end: source.length },
        condition: { role: A.Condition, text: "rash", normalized: "rash", ...c.selected } }]
    };
    const row: FhirDosage = { ...daily(graph, 10, "mL"),
      method: { text: "swallow", coding: [{ system: "http://snomed.info/sct", code: "738995006", display: "swallow" }] } };
    const predicate: import("../src").MedicationCondition = { kind: "not", condition: {
      kind: "state", name: "rash", text: "rash", expected: true, ...(c.codedGuard ? { finding: coding } : {})
    } };
    setCondition(row, predicate);
    rows.push({ id: "finding-" + c.id, family: "finding", graph, row, predicate, keep: c.keep });
  }
  const source = "Apply 1 g daily after cleaning the wound and after changing the dressing.";
  const first = "cleaning the wound", second = "changing the dressing";
  const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
    primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
    actions: [{ force: F.Instruction, predicate: { lemma: "apply", display: "Apply",
      semanticClass: "administration", i18n: { th: "ทา" },
      codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
      args: [
        { role: A.Amount, text: "1 g", quantity: { value: 1, unit: "g" }, codings: [],
          span: { start: 6, end: 9 } },
        { role: A.Activity, text: first, relation: L.After, codings: [], i18n: { th: "ทำความสะอาดแผล" },
          span: { start: source.indexOf(first), end: source.indexOf(first) + first.length } },
        { role: A.Activity, text: second, relation: L.After, codings: [], i18n: { th: "เปลี่ยนผ้าปิดแผล" },
          span: { start: source.indexOf(second), end: source.indexOf(second) + second.length } }
      ], span: { start: 0, end: source.length - 1 }, sourceText: source.slice(0, -1) }]
  };
  rows.push({ id: "preparation-pair", family: "preparation", graph,
    row: { ...daily(graph, 1, "g"), method: { text: "Apply",
      coding: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] } } });
  return rows;
}
export function q954Native(fixture: Q954Fixture): import("../src").CanonicalCourse {
  const row = fixture.row, repeat = row.timing?.repeat, source = fixture.graph.sourceText ?? "";
  return { kind: "course", stages: [{ administrations: [{
    kind: "administration",
    ...(row.doseAndRate ? { amounts: row.doseAndRate.map(amount => ({ quantity: structuredClone(amount.doseQuantity) })) } : {}),
    ...(repeat ? { schedule: { recurrence: { frequency: repeat.frequency, period: repeat.period,
      periodUnit: repeat.periodUnit, clocks: structuredClone(repeat.timeOfDay) } } } : {}),
    ...(row.method ? { method: structuredClone(row.method) } : {}),
    ...(fixture.predicate ? { predicate: structuredClone(fixture.predicate) } : {}),
    syntax: { kind: "administration", rawText: source, raw: { text: source, start: 0, end: source.length },
      leftovers: [], evidence: [], confidence: 1, instructionGraph: structuredClone(fixture.graph) }
  }] }] };
}
export function q954Views(M: Q954Api, fixture: Q954Fixture) {
  const native = q954Native(fixture), projected = M.projectCanonicalCourse(native);
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  return [
    { form: "native", input: native },
    { form: "directR5", input: fresh([fixture.row]) },
    { form: "directR6", input: fresh({ step: [{ component: [fixture.row] }] }) },
    { form: "projectedR5", input: fresh(M.toFhirR5Dosages(projected.fhirNext)) },
    { form: "projectedR6", input: fresh(projected.fhirNext) }
  ];
}


import * as Q954 from "../src";
describe("FULL621954 typed graph adjunct and occurrence ownership", () => {
  it.each(q954Fixtures(Q954))("preserves complete independent graph meaning: $id", fixture => {
    const original = structuredClone(fixture);
    for (const { form, input } of q954Views(Q954, fixture)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const selected = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(selected.sourceText).toBe(fixture.graph.sourceText);
      if (fixture.family === "timing") {
        expect(selected.relations![0].conditionTiming).toMatchObject(fixture.graph.relations![0].conditionTiming!);
        expect(en).toMatch(/30\s*minutes?\s*after\s*breakfast/i);
        expect(th).toMatch(/30\s*นาที\s*หลัง\s*อาหารเช้า/u);
        expect(en).toMatch(/contact\s+the clinic/i);
        expect(th).toContain("คลินิก");
      } else if (fixture.family === "theme") {
        expect(selected.actions[0].args).toEqual(fixture.graph.actions[0].args);
        if (fixture.concentration) {
          expect(en).toContain("cream (1 g per 100 g)");
          expect(th).toContain("cream (1 g per 100 g)");
          expect(en).toMatch(/\bApply\s+1\s*(?:g|gram)\b/i);
          expect(th).toBe(fixture.graph.sourceText);
          expect(hasUntranslatedText(input, "th")).toBe(true);
        } else {
          expect(en.match(/(?<![\d.])1\s*g(?:rams?)?\b/giu)).toHaveLength(1);
          expect(en).toContain("cream");
        }
      } else if (fixture.family === "finding") {
        expect(selected.relations![0].condition).toMatchObject(fixture.graph.relations![0].condition!);
        if (fixture.keep) expect(en).toMatch(/do not swallow if rash/i);
        else {
          expect(en).not.toMatch(/do not swallow if rash/i);
          expect(en).toMatch(/unless rash|if not rash/i);
        }
      } else {
        expect(selected.actions[0].args).toHaveLength(fixture.graph.actions[0].args.length);
        expect(selected.actions[0].args).toMatchObject(fixture.graph.actions[0].args);
        if (form !== "native") for (const argument of selected.actions[0].args.slice(1))
          expect(argument.sourceRelationCoding).toEqual({ system: "http://snomed.info/sct", code: "255234002", display: "After" });
        expect(en).toMatch(/after cleaning the wound\s+and\s+after changing the dressing/i);
        expect(th).toMatch(/หลัง\s*ทำความสะอาดแผล\s*และ\s*หลัง\s*เปลี่ยนผ้าปิดแผล/u);
        expect(en).toMatch(/once daily at 8:00 am[\s\S]*after cleaning the wound/i);
        expect(th).toMatch(/เวลา\s*08:00[\s\S]*หลัง\s*ทำความสะอาดแผล/u);
      }
      if (fixture.family === "theme") {
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow("The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply.");
      } else {
        const values = fixture.family === "finding" ? [false, true] : [false];
        for (const rash of values) {
          const options = { ...query, ...(fixture.family === "finding" ? {
            evaluateCondition: (condition: import("../src").MedicationCondition) => Q954.evaluateMedicationCondition(condition, { rash })
          } : {}) };
          expect(nextDueDoses(input, options)).toEqual(rash ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: rash ? 0 : fixture.family === "finding" ? 20 : 2,
              unit: fixture.family === "finding" ? "mL" : fixture.family === "preparation" ? "g" : "tab" });
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(original);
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
  for (const mode of ["plain", "qualified", "qualified-spanless"] as const) {
    const qualified = mode !== "plain", body = "Mondays" + (qualified ? " and on the day of your blood test" : "");
    const source = "Skip on " + body;
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [{
        force: F.Instruction, predicate: { lemma: "skip", display: "Skip", semanticClass: "withhold-administration" },
        sourceText: source, span: { start: 0, end: source.length }, args: [{
          role: A.Time, text: body, normalized: "mon", relation: L.On,
          ...(mode === "qualified-spanless" ? {} : { span: { start: 8, end: source.length } })
        }]
      }]
    };
    const input = row(graph); M.setDosageExcludedWeekdays(input, [M.FhirDayOfWeek.Monday]);
    result.push({ id: "weekday-" + mode, family: "weekday", row: input, graph,
      days: [M.FhirDayOfWeek.Monday], qualified });
  }
  const system = "http://snomed.info/sct";
  const left = { system, code: "22253000:363698007=1290031003", display: "left eye pain" };
  const right = { system, code: "22253000:363698007=1290032005", display: "right eye pain" };
  for (const mode of ["untyped-coded", "typed-same", "typed-other", "uncoded"] as const) {
    const source = "If eye pain, skip this dose", start = source.indexOf("skip");
    const selectedCoding = mode === "typed-same" ? left : mode === "typed-other" ? right : undefined;
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [{
        force: F.Instruction, predicate: { lemma: "skip", display: "Skip", semanticClass: "withhold-administration" },
        sourceText: "skip this dose", span: { start, end: source.length },
        args: [{ role: A.Object, text: "this dose", span: { start: start + 5, end: source.length } }]
      }], relations: [{
        kind: L.If, toActionIndex: 0, text: "If eye pain", span: { start: 0, end: 11 }, targetBindingComplete: true,
        ...(selectedCoding ? { condition: { role: A.Condition, text: "eye pain", coding: selectedCoding,
          i18n: { en: selectedCoding.display }, span: { start: 3, end: 11 } } } : {})
      }]
    };
    const predicate: import("../src").MedicationCondition = { kind: "not", condition: { kind: "state",
      name: "eye pain", text: "eye pain", expected: true, ...(mode === "uncoded" ? {} : { finding: left }) } };
    const input = row(graph); M.setDosageCondition(input, predicate);
    result.push({ id: "guard-" + mode, family: "guard", row: input, graph, predicate,
      independent: mode === "untyped-coded" || mode === "typed-other", conditionKey: "eye pain" });
  }
  for (const extra of [false, true]) {
    const action = "Skip this dose" + (extra ? " and sit down" : ""), source = "If dizzy, " + action, start = 10;
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [{
        force: F.Instruction, predicate: { lemma: "skip", display: "Skip", semanticClass: "withhold-administration" },
        sourceText: action, span: { start, end: source.length },
        args: [{ role: A.Object, text: "this dose", span: { start: start + 5, end: start + 14 } }]
      }], relations: [{ kind: L.If, toActionIndex: 0, text: "If dizzy", span: { start: 0, end: 8 },
        targetBindingComplete: true }]
    };
    const predicate: import("../src").MedicationCondition = { kind: "not",
      condition: { kind: "state", name: "dizzy", text: "dizzy", expected: true } };
    const input = row(graph); M.setDosageCondition(input, predicate);
    result.push({ id: "frame-" + (extra ? "extra-direction" : "plain-hold"), family: "frame",
      row: input, graph, predicate, independent: extra, conditionKey: "dizzy" });
  }
  for (const operator of ["any", "all"] as const) for (const qualified of [false, true]) {
    const join = operator === "any" ? " or " : " and ";
    const body = "dizziness" + (qualified ? " while standing" : "") + join + "nausea";
    const relationText = "If " + body, source = relationText + ", call the clinic";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", actions: [{
        force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทรหา" } },
        args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        sourceText: "call the clinic", span: { start: relationText.length + 2, end: source.length }
      }], relations: [{ kind: L.If, toActionIndex: 0, text: relationText, span: { start: 0, end: relationText.length },
        condition: { operator, text: "dizziness" + join + "nausea", operands: [
          { role: A.Condition, text: "dizziness", coding: { system, code: "404640003", display: "Dizziness" },
            i18n: { en: "dizziness", th: "เวียนศีรษะ" }, span: { start: 3, end: 12 } },
          { role: A.Condition, text: "nausea", coding: { system, code: "422587007", display: "Nausea" },
            i18n: { en: "nausea", th: "คลื่นไส้" }, span: { start: source.indexOf("nausea"), end: relationText.length } }
        ] }
      }]
    };
    result.push({ id: "boolean-" + operator + (qualified ? "-qualified" : "-complete"),
      family: "boolean", row: row(graph), graph, qualified, operator });
  }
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
      if (fixture.graph) expect(member.syntax?.instructionGraph?.sourceText, form).toBe(fixture.graph.sourceText);
      if (fixture.predicate) expect(member.predicate, form).toEqual(fixture.predicate);
      if (fixture.family === "weekday") {
        expect(member.excludedWeekdays, form).toEqual(fixture.days);
        if (fixture.qualified) {
          expect(en.toLowerCase(), form).toContain(fixture.graph!.sourceText!.toLowerCase());
          expect(th, form).toContain("the day of your blood test");
          expect(hasUntranslatedText(input, "th"), form).toBe(true);
        } else {
          expect(en.toLowerCase().match(/monday/gu), form).toHaveLength(1);
          expect(en.toLowerCase(), form).not.toContain("skip");
        }
      } else if (fixture.family === "guard" || fixture.family === "frame") {
        if (fixture.independent) {
          expect(en.toLowerCase(), form).toContain("skip this dose");
          if (fixture.family === "frame") {
            expect(en.toLowerCase(), form).toContain("skip this dose and sit down");
            expect(th.toLowerCase(), form).toContain("sit down");
            expect(hasUntranslatedText(input, "th"), form).toBe(true);
          } else expect(en.toLowerCase(), form).toContain("eye pain");
        } else expect(en.toLowerCase(), form).not.toContain("skip");
        const rows = form === "projectedR5" ? input as FhirDosage[]
          : form === "projectedR6" ? (input as FhirR6DosageInstruction).step!.flatMap(step => step.component!)
          : undefined;
        if (rows) {
          expect(rows, form).toHaveLength(1);
          for (const row of rows) for (const advice of row.additionalInstruction ?? []) {
            for (const label of [advice.text, ...(advice.coding ?? []).map(coding => coding.display)]) {
              if (label) expect(label, form).not.toMatch(/^\s*skip\s+this\s+dose\s*[.!]?\s*$/iu);
            }
          }
        }
      } else if (fixture.family === "boolean") {
        expect(member.syntax?.instructionGraph?.relations?.[0].condition, form)
          .toMatchObject({ operator: fixture.operator, operands: [{ text: "dizziness" }, { text: "nausea" }] });
        if (fixture.qualified) {
          expect(th, form).toContain(`ถ้าเวียนศีรษะขณะยืน ${fixture.operator === "any" ? "หรือ" : "และ"} คลื่นไส้`);
          expect(hasUntranslatedText(input, "th"), form).toBe(false);
        } else {
          expect(th, form).toContain("เวียนศีรษะ");
          expect(th, form).toContain("คลื่นไส้");
          expect(th, form).not.toContain("dizziness");
          expect(th, form).toContain(fixture.operator === "any" ? "หรือ" : "และ");
          expect(hasUntranslatedText(input, "th"), form).toBe(false);
        }
      } else {
        // The exchanged dose keeps its role, unit and any value, and gains none.
        const { fhir, fhirNext } = projectCanonicalCourse(course);
        for (const row of [fhir[0], fhirNext.step![0].component![0]])
          expect(row.doseAndRate, form).toEqual(fixture.row.doseAndRate);
        const missing = fixture.value === undefined;
        for (const locale of ["en", "th"]) expect(hasUntranslatedText(input, locale), form + locale).toBe(false);
        if (missing) {
          expect(en, form).toContain((fixture.role === "ordered" ? "Ordered" : "Calculated") + " dose: unspecified mg");
          expect(th, form).toMatch(fixture.role === "ordered" ? /ขนาดยาที่สั่ง[^;.]*ไม่ระบุ/u : /ขนาดยาที่คำนวณ[^;.]*ไม่ระบุ/u);
          for (const label of [en, th]) expect(label, form).not.toMatch(/\d\s*(?:mg|มก)/u);
        } else {
          expect(en, form).toContain("Use " + fixture.value + " mg");
          expect(en, form).not.toContain("Ordered dose:");
          expect(th, form).toMatch(new RegExp("ใช้[^.]*(?<![\\d.])" + fixture.value + "\\s*(?:mg|มก|มิลลิกรัม)", "u"));
        }
      }
      expect(input, form).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(original);
  });
});


type Q223MetadataSourceFixture = {
  id: string; body: string; qualified: boolean;
  row: FhirDosage; native: import("../src").CanonicalCourse;
  sourceField: import("../src/types").FhirExtension;
};
export function q223MetadataSourceFixtures(M: Q223Api): Q223MetadataSourceFixture[] {
  return ["qualified", "plain", "code-only"].map(mode => {
    const body = mode === "qualified" ? "Mondays and on the day of your blood test" : mode === "plain" ? "Mondays" : "";
    const end = ("Skip on " + body).length;
    const sourceField: import("../src/types").FhirExtension = { url: "sourceText", _valueString: {
      id: "withholding-source-value", extension: [
        { url: "urn:clinic:source-note", valueString: "retain source metadata" }
      ]
    } };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: M.AdviceForce.Instruction,
      predicate: { lemma: "skip", display: "Skip", semanticClass: "withhold-administration" },
      sourceText: "", span: { start: 0, end }, sourceExtensions: [structuredClone(sourceField)],
      args: [{ role: M.AdviceArgumentRole.Time, text: body, normalized: "mon", relation: M.AdviceRelation.On,
        ...(body ? { span: { start: 8, end } } : {}) }]
    }] };
    const argument: import("../src/types").FhirExtension = { url: "argument", extension: [
      { url: "role", valueCode: "time" }, { url: "normalized", valueString: "mon" },
      { url: "relation", valueCode: "on" },
      ...(body ? [{ url: "text", valueString: body }, { url: "spanStart", valueInteger: 8 },
        { url: "spanEnd", valueInteger: end }] : [])
    ] };
    const row: FhirDosage = {
      timing: { repeat: { frequency: 1, period: 1, periodUnit: M.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [
        { url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph", extension: [
          { url: "sourceLocale", valueCode: "en" }, { url: "action", extension: [
            { url: "force", valueCode: "instruction" }, { url: "predicateLemma", valueString: "skip" },
            { url: "predicateDisplay", valueString: "Skip" },
            { url: "semanticClass", valueString: "withhold-administration" },
            { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: end },
            structuredClone(sourceField), argument
          ] }
        ] },
        { url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
          extension: [{ url: "day", valueCode: "mon" }] }
      ]
    };
    return { id: "weekday-metadata-source-" + mode, body, qualified: mode === "qualified", row, sourceField,
      native: q223Native({ id: mode, family: "weekday", row, graph, days: [M.FhirDayOfWeek.Monday] }) };
  });
}

describe("FULL622223 metadata-only withholding source ownership", () => {
  it.each(q223MetadataSourceFixtures(Q223).filter(fixture => fixture.body))(
    "retains the complete typed weekday meaning: $id", fixture => {
      const original = structuredClone(fixture);
      const views = [
        { form: "native", input: fixture.native },
        { form: "directR5", input: structuredClone([fixture.row]) },
        { form: "directR6", input: structuredClone({ step: [{ component: [fixture.row] }] } as FhirR6DosageInstruction) }
      ];
      for (const { form, input } of views) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0], graph = member.syntax?.instructionGraph;
        expect.soft(member.amounts?.[0].quantity, form).toMatchObject({ value: 1, unit: "tab" });
        expect.soft(member.excludedWeekdays, form).toEqual([Q223.FhirDayOfWeek.Monday]);
        expect.soft(graph?.actions[0].sourceText, form).toBe("");
        expect.soft(graph?.actions[0].args[0], form).toMatchObject({
          role: Q223.AdviceArgumentRole.Time, text: fixture.body, normalized: "mon", relation: Q223.AdviceRelation.On
        });
        expect.soft(graph?.actions[0].sourceExtensions, form).toContainEqual(fixture.sourceField);
        const projected = projectCanonicalCourse(course);
        for (const emitted of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
          const projectedGraph = emitted.extension?.find(e =>
            e.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph");
          const projectedSource = projectedGraph?.extension?.find(e => e.url === "action")?.extension?.find(e => e.url === "sourceText");
          expect.soft(projectedSource?._valueString, form).toStrictEqual(fixture.sourceField._valueString);
          expect.soft(projectedSource?.valueString, form).toBeUndefined();
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (fixture.qualified) {
          expect.soft(en.toLowerCase(), form).toContain("skip on mondays and on the day of your blood test");
          expect.soft(en.toLowerCase(), form).not.toContain("on on mondays");
          expect.soft(th, form).toContain("Mondays and on the day of your blood test");
          expect.soft(hasUntranslatedText(input, "th"), form).toBe(true);
        } else {
          expect.soft(en.toLowerCase().match(/monday/gu), form).toHaveLength(1);
          expect.soft(en.toLowerCase(), form).not.toContain("skip");
        }
        const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };
        expect.soft(Q223.nextDueDoses(input, options), form).toEqual([
          "2027-01-05T08:00:00+00:00", "2027-01-06T08:00:00+00:00", "2027-01-07T08:00:00+00:00"
        ]);
        expect.soft(Q223.calculateTotalUnits({ dosage: input, ...options,
          durationValue: 7, durationUnit: Q223.FhirPeriodUnit.Day }), form)
          .toMatchObject({ totalUnits: 6, unit: "tab", quantityKind: "scheduled" });
        expect.soft(input, form).toStrictEqual(before);
      }
      expect(fixture).toStrictEqual(original);
    }
  );
});


describe("FULL622223 qualified temporal Coding wording", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const base = () => ({
    route: { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }]
  });
  const fixtures: Array<{ name: string; code: string; system: string; display: string;
    text?: string; translations?: Record<string, string>; en: string; th: string;
    inline: boolean; excluded?: string }> = [
  {
    "name": "qualified usual-time Coding display",
    "code": "usual-regimen-time",
    "system": "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
    "display": "If you miss a dose, resume at the usual time the next day.",
    "en": "If you miss a dose, resume at the usual time the next day.",
    "th": "If you miss a dose, resume at the usual time the next day.",
    "inline": false
  },
  {
    "name": "qualified bedtime Coding display",
    "code": "21029003",
    "system": "http://snomed.info/sct",
    "display": "30 minutes before bedtime",
    "en": "30 minutes before bedtime",
    "th": "30 minutes before bedtime",
    "inline": false
  },
  {
    "name": "bare registered Coding display",
    "code": "usual-regimen-time",
    "system": "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
    "display": "the usual time",
    "en": "at the usual time",
    "th": "ตามเวลาปกติ",
    "inline": true
  },
  {
    "name": "governed registered Coding display",
    "code": "21029003",
    "system": "http://snomed.info/sct",
    "display": "at bedtime",
    "en": "at bedtime",
    "th": "ก่อนนอน",
    "inline": true
  },
  {
    "name": "whole text before qualified Coding display",
    "code": "usual-regimen-time",
    "system": "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
    "display": "If you miss a dose, resume at the usual time the next day.",
    "text": "At the usual time on non-dialysis days",
    "en": "At the usual time on non-dialysis days",
    "th": "At the usual time on non-dialysis days",
    "inline": false,
    "excluded": "If you miss a dose, resume at the usual time the next day."
  },
  {
    "name": "selected whole translation before qualified Coding display",
    "code": "usual-regimen-time",
    "system": "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
    "display": "If you miss a dose, resume at the usual time the next day.",
    "translations": {
    "en": "If a dose is missed, resume the following day at the clinic's scheduled time.",
    "th": "หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป"
    },
    "en": "If a dose is missed, resume the following day at the clinic's scheduled time.",
    "th": "หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป",
    "inline": false,
    "excluded": "If you miss a dose, resume at the usual time the next day."
  }
];
  it.each(fixtures)("retains the selected complete temporal wording: $name", fixture => {
    const coding = { system: fixture.system, code: fixture.code, display: fixture.display,
      version: "clinic-2026", extension: [{ url: "urn:clinic:temporal-proof", valueString: "retain" }] };
    const instruction = { id: "supplied-time", coding: [coding],
      ...(fixture.text === undefined ? {} : { text: fixture.text }),
      ...(fixture.translations ? { _text: { extension: Object.entries(fixture.translations).map(([lang,content]) => ({
        url: "http://hl7.org/fhir/StructureDefinition/translation",
        extension: [{ url: "lang", valueCode: lang }, { url: "content", valueString: content }]
      })) } } : {}) };
    const r5: FhirDosage[] = [{ ...base(), additionalInstruction: [fresh(instruction)] }];
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ ...base(),
      additionalInstruction: [fresh(instruction)] }] }] };
    const originals = structuredClone({ r5, r6 });
    for (const input of [importCanonicalCourse(fresh(r5)), fresh(r5), fresh(r6)]) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tablet" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.asNeeded).not.toBe(true);
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction?.[0]).toMatchObject(instruction);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(fixture[locale]);
        expect(text.split(fixture[locale])).toHaveLength(2);
        if (fixture.excluded) expect(text).not.toContain(fixture.excluded);
        if (locale === "en" && fixture.inline)
          expect(text).toBe("Take 1 tablet orally once daily " + fixture.en + ".");
      }
      expect(input).toStrictEqual(saved);
    }
    expect({ r5, r6 }).toStrictEqual(originals);
  });
});


describe("FULL622901 registered condition hook fallbacks", () => {
  const cases: Array<{
    id: string; locale: string; worseningHook: boolean; measurementHook: boolean;
    expected: string; graph: CanonicalInstructionGraph; clauseLocalization?: boolean;
  }> = [
  {
    "id": "worsening-leaf",
    "locale": "qca",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qca",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qca": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qca": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness worsens",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qca": "dizziness"
            },
            "aspect": "worsens"
          }
        }
      ]
    }
  },
  {
    "id": "worsening-boolean",
    "locale": "qcb",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens or rash worsens",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qcb",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qcb": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qcb": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "operator": "any",
            "operands": [
              {
                "role": AdviceArgumentRole.Condition,
                "text": "dizziness worsens",
                "normalized": "dizziness",
                "coding": {
                  "system": "http://snomed.info/sct",
                  "code": "404640003",
                  "display": "Dizziness"
                },
                "i18n": {
                  "en": "dizziness",
                  "th": "เวียนศีรษะ",
                  "qcb": "dizziness"
                },
                "aspect": "worsens"
              },
              {
                "role": AdviceArgumentRole.Condition,
                "text": "rash worsens",
                "normalized": "rash",
                "coding": {
                  "system": "http://snomed.info/sct",
                  "code": "271807003",
                  "display": "Eruption of skin"
                },
                "i18n": {
                  "en": "rash",
                  "th": "ผื่น",
                  "qcb": "rash"
                },
                "aspect": "worsens"
              }
            ]
          }
        }
      ]
    }
  },
  {
    "id": "worsening-authored-relation",
    "locale": "qcc",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens while standing",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qcc",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qcc": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qcc": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qcc": "dizziness"
            },
            "aspect": "worsens"
          },
          "text": "If dizziness worsens while standing"
        }
      ]
    }
  },
  {
    "id": "worsening-hook",
    "locale": "qcd",
    "worseningHook": true,
    "measurementHook": false,
    "expected": "if dizziness becomes more severe",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qcd",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qcd": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qcd": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qcd": "dizziness"
            },
            "aspect": "worsens"
          }
        }
      ]
    }
  },
  {
    "id": "measurement-missing-hook",
    "clauseLocalization": true,
    "locale": "qce",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if sbp below 90 mmhg",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qce",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qce": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qce": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "Low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "mmHg",
              "text": "SBP below 90 mmHg"
            }
          }
        }
      ]
    }
  },
  {
    "id": "measurement-hook",
    "clauseLocalization": true,
    "locale": "qcf",
    "worseningHook": false,
    "measurementHook": true,
    "expected": "",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qcf",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qcf": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qcf": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "Low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "mmHg",
              "text": "SBP below 90 mmHg"
            }
          }
        }
      ]
    }
  },
  {
    "id": "measurement-selected-translation",
    "clauseLocalization": true,
    "locale": "qcg",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if clinic threshold: sbp below 90 mmhg",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qcg",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qcg": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qcg": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "Low blood pressure",
            "measurement": {
              "kind": "measurement",
              "name": "sbp",
              "operation": "lt",
              "value": 90,
              "unit": "mmHg",
              "text": "SBP below 90 mmHg"
            },
            "i18n": {
              "qcg": "Clinic threshold: SBP below 90 mmHg"
            }
          }
        }
      ]
    }
  }
];
  it.each(cases)("preserves the selected condition with $id", fixture => {
    const english = getInstructionActionLocaleAdapter("en");
    const provider = { ...english, locale: fixture.locale };
    if (!fixture.worseningHook) delete provider.renderConditionWorsening;
    else provider.renderConditionWorsening = (body: string) => body + " becomes more severe";
    if (!fixture.measurementHook) delete provider.renderConditionMeasurement;
    registerInstructionActionLocaleAdapter(provider);
    if (fixture.clauseLocalization) {
      reviewRegisterClauseLocale622901({ locale: fixture.locale });
      expect(reviewResolveClauseLocale622901(fixture.locale)?.locale).toBe(fixture.locale);
    }
    const input = [doseRow(fixture.graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const before = structuredClone(value);
      const graph = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.relations).toHaveLength(1);
      expect(graph.relations![0].kind).toBe(AdviceRelation.If);
      expect(graph.relations![0].condition).toMatchObject(fixture.graph.relations![0].condition!);
      const text = formatSig(value, "long", { locale: fixture.locale, realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain("contact the clinic");
      if (fixture.id === "measurement-hook")
        expect(text).toMatch(/\bif\s+SBP\s*<\s*(?<![\d.])90(?!\d|\.\d)\s*mmHg\b/iu);
      else expect(text.toLowerCase()).toContain(fixture.expected);
      expect(nextDueDoses(value, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(value).toStrictEqual(before);
    }
    expect(input).toStrictEqual(original);
  });
});


// FULL622901 companions: the clause locale and action adapter are independently registered.
import {
  registerSigLocalization as reviewRegisterClauseLocale622901,
  resolveSigLocalization as reviewResolveClauseLocale622901
} from "../src/index";

describe("FULL622901 registered clause locale worsening companions", () => {
  const cases: Array<{
    id: string; locale: string; worseningHook: boolean; measurementHook: boolean;
    expected: string; graph: CanonicalInstructionGraph; clauseLocalization: boolean;
  }> = [
  {
    "id": "registered-worsening-leaf",
    "locale": "qra",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qra",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qra": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qra": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness worsens",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qra": "dizziness"
            },
            "aspect": "worsens"
          }
        }
      ]
    },
    "clauseLocalization": true
  },
  {
    "id": "registered-worsening-boolean",
    "locale": "qrb",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens or rash worsens",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qrb",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qrb": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qrb": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "operator": "any",
            "operands": [
              {
                "role": AdviceArgumentRole.Condition,
                "text": "dizziness worsens",
                "normalized": "dizziness",
                "coding": {
                  "system": "http://snomed.info/sct",
                  "code": "404640003",
                  "display": "Dizziness"
                },
                "i18n": {
                  "en": "dizziness",
                  "th": "เวียนศีรษะ",
                  "qrb": "dizziness"
                },
                "aspect": "worsens"
              },
              {
                "role": AdviceArgumentRole.Condition,
                "text": "rash worsens",
                "normalized": "rash",
                "coding": {
                  "system": "http://snomed.info/sct",
                  "code": "271807003",
                  "display": "Eruption of skin"
                },
                "i18n": {
                  "en": "rash",
                  "th": "ผื่น",
                  "qrb": "rash"
                },
                "aspect": "worsens"
              }
            ]
          }
        }
      ]
    },
    "clauseLocalization": true
  },
  {
    "id": "registered-worsening-authored-relation",
    "locale": "qrc",
    "worseningHook": false,
    "measurementHook": false,
    "expected": "if dizziness worsens while standing",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qrc",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qrc": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qrc": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qrc": "dizziness"
            },
            "aspect": "worsens"
          },
          "text": "If dizziness worsens while standing"
        }
      ]
    },
    "clauseLocalization": true
  },
  {
    "id": "registered-worsening-hook",
    "locale": "qrd",
    "worseningHook": true,
    "measurementHook": false,
    "expected": "if dizziness becomes more severe",
    "graph": {
      "sourceText": "",
      "sourceLocale": "qrd",
      "actions": [
        {
          "force": AdviceForce.Instruction,
          "predicate": {
            "lemma": "contact",
            "semanticClass": "communication",
            "display": "Contact",
            "realizer": "object-duration",
            "i18n": {
              "th": "ติดต่อ",
              "qrd": "Contact"
            }
          },
          "args": [
            {
              "role": AdviceArgumentRole.Object,
              "text": "the clinic",
              "i18n": {
                "th": "คลินิก",
                "qrd": "the clinic"
              }
            }
          ],
          "span": {
            "start": 0,
            "end": 18
          },
          "sourceText": "Contact the clinic"
        }
      ],
      "relations": [
        {
          "kind": AdviceRelation.If,
          "toActionIndex": 0,
          "condition": {
            "role": AdviceArgumentRole.Condition,
            "text": "dizziness",
            "normalized": "dizziness",
            "coding": {
              "system": "http://snomed.info/sct",
              "code": "404640003",
              "display": "Dizziness"
            },
            "i18n": {
              "en": "dizziness",
              "th": "เวียนศีรษะ",
              "qrd": "dizziness"
            },
            "aspect": "worsens"
          }
        }
      ]
    },
    "clauseLocalization": true
  }
];
  for (const fixture of cases) it("retains the trigger through " + fixture.id, () => {
    const english = getInstructionActionLocaleAdapter("en");
    const provider = { ...english, locale: fixture.locale };
    if (!fixture.worseningHook) delete provider.renderConditionWorsening;
    else provider.renderConditionWorsening = (body: string) => body + " becomes more severe";
    if (!fixture.measurementHook) delete provider.renderConditionMeasurement;
    registerInstructionActionLocaleAdapter(provider);
    reviewRegisterClauseLocale622901({ locale: fixture.locale });
    expect(reviewResolveClauseLocale622901(fixture.locale)?.locale).toBe(fixture.locale);
    expect(typeof getInstructionActionLocaleAdapter(fixture.locale).renderConditionWorsening === "function")
      .toBe(fixture.worseningHook);
    const input = [doseRow(fixture.graph)], original = structuredClone(input);
    for (const { value } of independentViews(input)) {
      const before = structuredClone(value);
      const graph = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.relations).toHaveLength(1);
      expect(graph.relations![0].kind).toBe(AdviceRelation.If);
      expect(graph.relations![0].condition).toMatchObject(fixture.graph.relations![0].condition!);
      const text = formatSig(value, "long", { locale: fixture.locale, realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain("contact the clinic");
      expect(text.toLowerCase()).toContain(fixture.expected);
      expect(nextDueDoses(value, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(value).toStrictEqual(before);
    }
    expect(input).toStrictEqual(original);
  });
});


import { parseSig as review623425Parse } from "../src/index";
import { parseConditionExtension as review623425ParseCondition, buildConditionExtension as review623425BuildCondition } from "../src/instruction-graph-fhir";

describe("FULL623425 complete Time and compound condition source", () => {
  const fixtures: any[] = [
    {"id":"before-relation-event","finding":"I03","kind":"time","title":"preserves measured event meaning before-relation-event","expectedEn":"15 minutes before the evening meal","expectedThai":"15 นาทีก่อนอาหารเย็น","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"before","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อนอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อนอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"after-relation-event","finding":"I03","kind":"time","title":"preserves measured event meaning after-relation-event","expectedEn":"15 minutes after the evening meal","expectedThai":"15 นาทีหลังอาหารเย็น","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"after","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"after the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลังอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"after the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลังอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"before-complete-wording","finding":"I03","kind":"time","title":"preserves measured event meaning before-complete-wording","expectedEn":"15 minutes before the evening meal","expectedThai":"15 นาทีก่อนอาหารเย็น","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"before","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาทีก่อนอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาทีก่อนอาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"before-event-only","finding":"I03","kind":"time","title":"preserves measured event meaning before-event-only","expectedEn":"15 minutes before the evening meal","expectedThai":"15 นาทีก่อนอาหารเย็น","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"before","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"อาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"evening meal"},{"url":"normalized","valueString":"CV"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the evening meal"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"อาหารเย็น"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"negated-duration-only","finding":"I04","kind":"time","title":"preserves negated measured Time negated-duration-only","expectedEn":"after 15 minutes","expectedThai":"หลัง 15 นาที","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"after","negative":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"negated-complete-after","finding":"I04","kind":"time","title":"preserves negated measured Time negated-complete-after","expectedEn":"after 15 minutes","expectedThai":null,"expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"after","negative":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"negated-complete-first-dose","finding":"I04","kind":"time","title":"preserves negated measured Time negated-complete-first-dose","expectedEn":"15 minutes after the first dose","expectedThai":null,"expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"after","negative":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes after the first dose"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes after the first dose"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"compound-all","finding":"B02","kind":"compound","title":"retains compound condition Element ids all","wireCondition":{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-all"},"expectedIds":{"operator":"all","present":true,"value":"hold-criteria-all","children":[{"operator":"not","present":true,"value":"nested-not","children":[null]},null]},"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-all"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-all"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"compound-any","finding":"B02","kind":"compound","title":"retains compound condition Element ids any","wireCondition":{"url":"condition","extension":[{"url":"operator","valueCode":"any"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-any"},"expectedIds":{"operator":"any","present":true,"value":"hold-criteria-any","children":[null,{"operator":"not","present":true,"value":"nested-not","children":[null]}]},"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"any"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-any"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"any"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-not"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-any"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"compound-not","finding":"B02","kind":"compound","title":"retains compound condition Element ids not","wireCondition":{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-all"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-not"},"expectedIds":{"operator":"not","present":true,"value":"hold-criteria-not","children":[{"operator":"all","present":true,"value":"nested-all","children":[null,null]}]},"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-all"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-not"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"not"},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"nested-all"},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}],"id":"hold-criteria-not"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"compound-idless","finding":"B02","kind":"compound","title":"retains compound condition Element ids idless","wireCondition":{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"expectedIds":{"operator":"all","present":false,"value":null,"children":[null,null]},"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","extension":[{"url":"operator","valueCode":"all"},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"until-clock","finding":"B13","kind":"until","title":"checks the complete Until morning clock clock","source":"Take 1 tablet until 8 am","endpoint":"8 am","weekday":false,"followed":false},
    {"id":"until-clock-weekday","finding":"B13","kind":"until","title":"checks the complete Until morning clock clock-weekday","source":"Take 1 tablet until 8 am on Monday","endpoint":"8 am on Monday","weekday":true,"followed":false},
    {"id":"until-clock-weekday-then-call","finding":"B13","kind":"until","title":"checks the complete Until morning clock clock-weekday-then-call","source":"Take 1 tablet until 8 am on Monday; then call your doctor.","endpoint":"8 am on Monday","weekday":true,"followed":true}
  ];
  const ids = (node: any): any => node && "operator" in node ? {
    operator: node.operator, present: Object.prototype.hasOwnProperty.call(node, "sourceId"),
    value: node.sourceId ?? null, children: node.operands.map(ids)
  } : null;
  for (const fixture of fixtures) it(fixture.title, () => {
    const fixtureBefore = structuredClone(fixture);
    const parsed = fixture.kind === "until" ? review623425Parse(fixture.source) : undefined;
    const inputs = parsed ? [parsed.meta.canonical.course!, copy(parsed.fhir), copy(parsed.fhirNext)]
      : [importCanonicalCourse(copy(fixture.r5)), copy(fixture.r5), copy(fixture.r6)];
    if (fixture.kind === "compound") {
      const condition = review623425ParseCondition(copy(fixture.wireCondition))!;
      expect(ids(condition)).toStrictEqual(fixture.expectedIds);
      expect(review623425BuildCondition(condition)).toStrictEqual(fixture.wireCondition);
    }
    for (const input of inputs) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.kind === "time") {
        const frame = graph!.actions.find(action => action.predicate.lemma === "call")!;
        const time = frame.args.find(argument => argument.role === AdviceArgumentRole.Time)!;
        expect(time.relation).toBe(fixture.expectedRelation);
        expect(time.quantity).toMatchObject(fixture.expectedQuantity);
        expect(en.toLowerCase()).toContain(fixture.expectedEn);
        expect(en.toLowerCase().match(/15 minutes/gu)).toHaveLength(1);
        if (fixture.negative) expect(en.toLowerCase()).toContain("do not call the clinic");
        if (fixture.expectedThai) expect(th).toContain(fixture.expectedThai);
      } else if (fixture.kind === "compound") {
        expect(ids(graph!.relations![0].condition)).toStrictEqual(fixture.expectedIds);
        expect(graph!.relations![0].condition).toMatchObject({ sourceExtensions: [
          { url: "urn:clinic:condition-note", valueString: "retain compound note" }
        ] });
      } else {
        const take = graph!.actions.find(action => action.predicate.lemma === "take")!;
        const endpoints = take.args.filter(argument => argument.relation === AdviceRelation.Until);
        expect(endpoints).toHaveLength(1); expect(endpoints[0].text).toBe(fixture.endpoint);
        const until = en.match(/\buntil\b([^.;]*)/iu);
        expect(until).not.toBeNull();
        const clock = fixture.weekday
          ? /^\s*(?:08:00(?::00)?|8(?::00)?\s*am)\s+(?:on\s+)?monday(?:\s+orally)?\s*$/iu
          : /^\s*(?:08:00(?::00)?|8(?::00)?\s*am)(?:\s+orally)?\s*$/iu;
        expect(until![1]).toMatch(clock);
        if (fixture.followed) expect(en).toMatch(/\bcall\b[^.;]*doctor/iu);
      }
      if (fixture.kind !== "until") {
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});


import * as B10CodecAPI from "../src/index";
describe("FULL623425 modeled R6 condition logic and retained source", () => {
  const fixtures = [
  {
    "id": "known-state-wording",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "finding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": true,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "known-measurement",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "measurement"
    },
    {
    "url": "name",
    "valueString": "SBP"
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
    },
    {
    "url": "text",
    "valueString": "SBP below 90 mmHg"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "measurement"
    },
    {
    "url": "name",
    "valueString": "SBP"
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
    },
    {
    "url": "text",
    "valueString": "SBP below 90 mmHg"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": true,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "nested-unknown",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    },
    {
    "url": "urn:clinic:note",
    "valueString": "A"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    },
    {
    "url": "urn:clinic:note",
    "valueString": "B"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "primitive-annotation",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists",
    "_valueString": {
    "extension": [
    {
    "url": "urn:clinic:note",
    "valueString": "A"
    }
    ]
    }
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists",
    "_valueString": {
    "extension": [
    {
    "url": "urn:clinic:note",
    "valueString": "B"
    }
    ]
    }
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "coding-annotation",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "extension": [
    {
    "url": "urn:clinic:note",
    "valueString": "A"
    }
    ]
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "extension": [
    {
    "url": "urn:clinic:note",
    "valueString": "B"
    }
    ]
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "quantity-annotation",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    },
    {
    "url": "quantity",
    "extension": [
    {
    "url": "value",
    "valueDecimal": 2,
    "id": "A"
    },
    {
    "url": "unit",
    "valueString": "dose"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    },
    {
    "url": "quantity",
    "extension": [
    {
    "url": "value",
    "valueDecimal": 2,
    "id": "B"
    },
    {
    "url": "unit",
    "valueString": "dose"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "duplicate-predicate-field",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    },
    {
    "url": "kind",
    "valueCode": "state"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    },
    {
    "url": "kind",
    "valueCode": "state"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "second-logic-occurrence",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    },
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    },
    {
    "url": "urn:clinic:future",
    "valueString": "A"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    },
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    },
    {
    "url": "urn:clinic:future",
    "valueString": "B"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    1
    ],
    "ownUndefined": false
  },
  {
    "id": "malformed-missing-expected",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "own-undefined-annotation",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": true
  },
  {
    "id": "known-translated-wording",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "finding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "มีผื่น"
    }
    ]
    }
    ]
    }
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "มีผื่น"
    }
    ]
    }
    ]
    }
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": true,
    "exact": "equivalent",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  },
  {
    "id": "translated-unknown-sibling",
    "left": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "finding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin"
    }
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "มีผื่น"
    }
    ]
    },
    {
    "url": "urn:clinic:translation-note",
    "valueString": "A"
    }
    ]
    }
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "right": {
    "step": [
    {
    "component": [
    {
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
    "unit": "tablet",
    "system": "http://standardterms.edqm.eu",
    "code": "15054000"
    }
    }
    ],
    "condition": [
    {
    "text": "rash persists",
    "extension": [
    {
    "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
    "extension": [
    {
    "url": "predicate",
    "extension": [
    {
    "url": "kind",
    "valueCode": "state"
    },
    {
    "url": "name",
    "valueString": "rash persists"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "expected",
    "valueBoolean": true
    },
    {
    "url": "wording",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "rash persists"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "271807003",
    "display": "Eruption of skin",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "มีผื่น"
    }
    ]
    },
    {
    "url": "urn:clinic:translation-note",
    "valueString": "B"
    }
    ]
    }
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "known": false,
    "exact": "different",
    "unknownIndices": [
    0
    ],
    "ownUndefined": false
  }
];
  for (const fixture of fixtures) it("preserves the complete condition policy: " + fixture.id, () => {
    const left = structuredClone(fixture.left) as B10CodecAPI.FhirR6DosageInstruction;
    const right = structuredClone(fixture.right) as B10CodecAPI.FhirR6DosageInstruction;
    if (fixture.ownUndefined) for (const input of [left, right])
      input.step![0].component![0].condition![0].extension![0].id = undefined;
    const before = structuredClone([left, right]);
    const clinical = B10CodecAPI.compareDosages(left, right, { mode: "clinical" });
    if (fixture.known) expect(clinical).toStrictEqual({ status: "equivalent", differences: [] });
    else {
      expect(clinical.status).toBe("indeterminate");
      const opaque = clinical.differences.find(value => value.path === "stages[0].administrations[0].condition[0].extension");
      expect(opaque?.reason).toBe("unknown-content");
      expect(opaque?.primary).toStrictEqual(fixture.unknownIndices.map(index => left.step![0].component![0].condition![0].extension![index]));
      expect(opaque?.other).toStrictEqual(fixture.unknownIndices.map(index => right.step![0].component![0].condition![0].extension![index]));
    }
    expect(B10CodecAPI.compareDosages(left, right, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe(fixture.exact);
    expect(B10CodecAPI.compareDosages(left, right, { mode: "custom", policy: { unknownContent: "ignore" } })).toStrictEqual({ status: "equivalent", differences: [] });
    expect(B10CodecAPI.compareDosages(left, structuredClone(left), { mode: "structural" })).toStrictEqual({ status: "equivalent", differences: [] });
    expect([left, right]).toStrictEqual(before);
  });
});


import * as review623589 from "../src/index";
import { parseConditionExtension as review623589ParseCondition,
  buildConditionExtension as review623589BuildCondition } from "../src/instruction-graph-fhir";

describe("FULL623589 review cycle role and condition preservation", () => {
  const fixtures: any[] = [
    {"id":"cycle-ordinary","finding":"I01","kind":"cycle","title":"I01 preserves the ordinary tablet cycle pause","r6":{"repeatCycle":{"value":14,"unit":"d","code":"d"},"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab","code":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","boundsDuration":{"value":1,"unit":"d","code":"d"},"timeOfDay":["08:00:00"]}}}]}]},"marked":false,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":1,"eventClock":{"HS":"23:30"}},"expectedDue":["2027-01-01T08:00:00+00:00"],"totalDuration":2},
    {"id":"qualified-rate","finding":"I02","kind":"rate","title":"I02 retains qualified-rate on its own rate","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered"}],"text":"Ordered for the loading dose only","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"}]}]}},"rateQuantity":{"value":25,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"}},{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"calculated","display":"Calculated"}],"text":"Calculated"},"rateQuantity":{"value":20,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}}}]}]},"qualified":true,"expectedEn":"Ordered for the loading dose only","expectedTh":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"},
    {"id":"qualified-rate-range","finding":"I02","kind":"rate","title":"I02 retains qualified-rate-range on its own rate","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered"}],"text":"Ordered for the loading dose only","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"}]}]}},"rateRange":{"low":{"value":25,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"},"high":{"value":50,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"}}},{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"calculated","display":"Calculated"}],"text":"Calculated"},"rateQuantity":{"value":20,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}}}]}]},"qualified":true,"expectedEn":"Ordered for the loading dose only","expectedTh":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"},
    {"id":"ordinary-rate","finding":"I02","kind":"rate","title":"I02 retains ordinary-rate on its own rate","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered"}],"text":"Ordered"},"rateQuantity":{"value":25,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}}}]}]},"qualified":false,"expectedEn":"Ordered","expectedTh":null},
    {"id":"all-spanStart","finding":"B05","kind":"compound","title":"B05 retains all spanStart without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-all-spanStart","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-all-spanStart","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"all-spanEnd","finding":"B05","kind":"compound","title":"B05 retains all spanEnd without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-all-spanEnd","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-all-spanEnd","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"any-spanStart","finding":"B05","kind":"compound","title":"B05 retains any spanStart without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-any-spanStart","extension":[{"url":"operator","valueCode":"any"},{"url":"text","valueString":"rash or itching"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-any-spanStart","extension":[{"url":"operator","valueCode":"any"},{"url":"text","valueString":"rash or itching"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"any-spanEnd","finding":"B05","kind":"compound","title":"B05 retains any spanEnd without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-any-spanEnd","extension":[{"url":"operator","valueCode":"any"},{"url":"text","valueString":"rash or itching"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-any-spanEnd","extension":[{"url":"operator","valueCode":"any"},{"url":"text","valueString":"rash or itching"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"not-spanStart","finding":"B05","kind":"compound","title":"B05 retains not spanStart without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-not-spanStart","extension":[{"url":"operator","valueCode":"not"},{"url":"text","valueString":"not rash"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-not-spanStart","extension":[{"url":"operator","valueCode":"not"},{"url":"text","valueString":"not rash"},{"url":"spanStart","valueInteger":3},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"not-spanEnd","finding":"B05","kind":"compound","title":"B05 retains not spanEnd without inventing the other endpoint","wireCondition":{"url":"condition","id":"source-not-spanEnd","extension":[{"url":"operator","valueCode":"not"},{"url":"text","valueString":"not rash"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"source-not-spanEnd","extension":[{"url":"operator","valueCode":"not"},{"url":"text","valueString":"not rash"},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"span-complete","finding":"B05","kind":"compound","title":"B05 preserves the complete span control","wireCondition":{"url":"condition","id":"span-control-complete","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"span-control-complete","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3},{"url":"spanEnd","valueInteger":18},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":true},
    {"id":"span-annotated","finding":"B05","kind":"compound","title":"B05 preserves the annotated span control","wireCondition":{"url":"condition","id":"span-control-annotated","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3,"id":"retained-span-id","_valueInteger":{"id":"retained-primitive","extension":[{"url":"urn:clinic:source-confidence","valueString":"charted"}]}},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]},"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]},{"url":"graphRelation","extension":[{"url":"kind","valueCode":"if"},{"url":"toActionIndex","valueInteger":0},{"url":"condition","id":"span-control-annotated","extension":[{"url":"operator","valueCode":"all"},{"url":"text","valueString":"rash and itching"},{"url":"spanStart","valueInteger":3,"id":"retained-span-id","_valueInteger":{"id":"retained-primitive","extension":[{"url":"urn:clinic:source-confidence","valueString":"charted"}]}},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"rash"}]},{"url":"condition","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching"}]},{"url":"urn:clinic:condition-note","valueString":"retain compound note"}]}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"complete":false},
    {"id":"positive-gargle-if","finding":"B16","kind":"parse","title":"B16 keeps the positive pain trigger on the measured Gargle instruction","source":"Gargle 10 mL BID for 30 seconds if pain"},
    {"id":"negative-call-after","finding":"B19","kind":"negative","title":"B19 keeps Thai prohibition and duration on the same Call instruction","expectedEn":"after 15 minutes","expectedThai":"หลัง 15 นาที","expectedQuantity":{"value":15,"unit":"min"},"expectedRelation":"after","negative":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}}
  ];
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2 };
  for (const fixture of fixtures) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source ? review623589.parseSig(fixture.source) : undefined;
    const initial = parsed ? undefined : copy(fixture.r6);
    const originalInitial = structuredClone(initial);
    const native = parsed?.meta.canonical.course ?? importCanonicalCourse(initial);
    const inputs = parsed ? [native, copy(parsed.fhir), copy(parsed.fhirNext)]
      : [native, copy(review623589.toFhirR5Dosages(initial)), copy(initial)];
    const savedParsed = structuredClone(parsed);
    if (fixture.kind === "compound") {
      const condition = review623589ParseCondition(copy(fixture.wireCondition))!;
      if (fixture.complete) expect(condition.span).toStrictEqual({ start: 3, end: 18 });
      else expect(condition.span).toBeUndefined();
      const rebuilt = review623589BuildCondition(condition);
      const endpoints = (node: FhirExtension) => node.extension?.filter(field =>
        field.url === "spanStart" || field.url === "spanEnd");
      expect(endpoints(rebuilt)).toStrictEqual(endpoints(fixture.wireCondition));
      expect(rebuilt.extension).toContainEqual({ url: "urn:clinic:condition-note", valueString: "retain compound note" });
      expect(condition.sourceId).toBe(fixture.wireCondition.id);
    }
    for (const input of inputs) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.kind === "cycle") {

        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, fixture.query)).toStrictEqual(fixture.expectedDue);
        expect(review623589.nextDueDosesDetailed(input, fixture.query).map(row => row.time)).toStrictEqual(fixture.expectedDue);
        expect(calculateTotalUnits({ dosage: input, ...fixture.query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
        if (fixture.marked) {
          expect(en).not.toMatch(/(?:stop|no doses)[^.]*13 days/iu);
          expect(th).not.toContain("เว้นยา 13 วัน");
        } else {
          expect(en).toContain("Then stop for 13 days");
          expect(th).toContain("จากนั้นเว้นยา 13 วัน");
        }
      } else if (fixture.kind === "rate") {
        expect(member.amounts).toHaveLength(fixture.qualified ? 2 : 1);
        if (fixture.qualified) {
          const calculated = member.amounts![1];
          expect(calculated.role?.coding).toContainEqual({
            system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "calculated", display: "Calculated"
          });
          expect(calculated.rate).toMatchObject({
            value: 20, unit: "mL/h", code: "mL/h", system: "http://unitsofmeasure.org"
          });
          expect(calculated.rateRange).toBeUndefined();
        }
        const amount = member.amounts![0];
        expect(amount.role?.text).toBe(fixture.expectedEn);
        expect(amount.role?.coding).toContainEqual({ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
          code: "ordered", display: "Ordered" });
        expect(amount.rate ?? amount.rateRange?.low).toMatchObject({ value: 25, unit: "mL/h", code: "mL/h" });
        if (fixture.id === "qualified-rate-range") expect(amount.rateRange?.high)
          .toMatchObject({ value: 50, unit: "mL/h", code: "mL/h" });
        for (const style of ["short", "long"] as const) {
          const english = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
          const thai = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          if (fixture.qualified) {
            expect(english).toMatch(/Ordered for the loading dose only[^.;]*25/u);
            expect(thai).toMatch(/อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น[^.;]*25/u);
          } else {
            expect(english).toContain("Ordered rate: 25 mL/h");
            expect(thai).toContain("อัตราการให้ยาที่สั่ง: 25 mL/h");
          }
        }
      } else if (fixture.kind === "compound") {
        const condition = member.syntax?.instructionGraph?.relations?.[0].condition!;
        expect(condition.sourceId).toBe(fixture.wireCondition.id);
        if (fixture.complete) expect(condition.span).toStrictEqual({ start: 3, end: 18 });
        else expect(condition.span).toBeUndefined();
        const rebuilt = review623589BuildCondition(condition);
        const endpoints = (node: FhirExtension) => node.extension?.filter(field =>
          field.url === "spanStart" || field.url === "spanEnd");
        expect(endpoints(rebuilt)).toStrictEqual(endpoints(fixture.wireCondition));
        expect(rebuilt.extension).toContainEqual({ url: "urn:clinic:condition-note", valueString: "retain compound note" });
      } else if (fixture.kind === "parse") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        expect(en).toMatch(/\b(?:if|as needed for)\s+pain\b/iu);
        expect(en).not.toMatch(/\bunless[^.]*pain\b/iu);
      } else {
        const call = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "call")!;
        const time = call.args.find(argument => argument.role === AdviceArgumentRole.Time)!;
        expect(call.polarity).toBe(AdvicePolarity.Negate);
        expect(time.relation).toBe(AdviceRelation.After);
        expect(time.quantity).toMatchObject({ value: 15, unit: "min" });
        expect(en).toContain("Do not call the clinic after 15 minutes");
        expect(th).toMatch(/ห้ามโทรติดต่อคลินิกหลัง\s*15 นาที/u);
        expect(nextDueDoses(input, query)).toStrictEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(input).toStrictEqual(saved);
    }
    expect(initial).toStrictEqual(originalInitial); expect(parsed).toStrictEqual(savedParsed);
    expect(fixture).toStrictEqual(savedFixture);
  });
});

// FULL623865 Review siblings: original fixtures and assertions above stay intact.
import * as review623865 from "../src";
type Review623865Fixture = {
  id: string; finding: string; kind: string; title: string;
  source?: string; r5?: FhirDosage; r6?: FhirR6DosageInstruction; graph?: CanonicalInstructionGraph;
  predicate?: Parameters<typeof setDosageCondition>[1]; otherPredicate?: Parameters<typeof setDosageCondition>[1];
  expectedStatus?: string; observations?: Record<string, boolean>[]; globalLabel?: boolean; sharedMembers?: number;
  aspect?: "persists" | "worsens" | null; completeInline?: boolean;
  locales?: string[]; expectedUnit?: string; translated?: boolean; range?: boolean;
  lead?: string; negative?: boolean; material?: string; code?: string; english?: string; thai?: string;
  query?: Parameters<typeof nextDueDoses>[1];
};
const review623865Fixtures: Review623865Fixture[] =
[{"id":"different-state-keys","finding":"I02","kind":"comparison","title":"distinguishes wording-coded states with different observation keys","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"predicate":{"kind":"state","name":"rash develops","expected":true,"text":"rash develops","wording":{"role":"condition","text":"rash develops","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}}},"otherPredicate":{"kind":"state","name":"rash","expected":true,"text":"rash","wording":{"role":"condition","text":"rash","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}}},"expectedStatus":"different","observations":[{"rash develops":true,"rash":false},{"rash develops":false,"rash":true}]},{"id":"same-state-key","finding":"I02","kind":"comparison","title":"retains typed wording equivalence for the same observation key","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"predicate":{"kind":"state","name":"rash","expected":true,"text":"rash","wording":{"role":"condition","text":"rash","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}}},"otherPredicate":{"kind":"state","name":"rash","expected":true,"text":"Rash","wording":{"role":"condition","text":"Rash","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}}},"expectedStatus":"equivalent","observations":[{"rash":true},{"rash":false}]},{"id":"explicit-finding-priority","finding":"I02","kind":"comparison","title":"preserves explicit finding priority over shared wording coding","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"predicate":{"kind":"state","name":"rash","expected":true,"text":"rash","wording":{"role":"condition","text":"rash","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}},"finding":{"system":"urn:clinic:finding","code":"A"}},"otherPredicate":{"kind":"state","name":"rash","expected":true,"text":"rash","wording":{"role":"condition","text":"rash","normalized":"Rash","coding":{"system":"http://snomed.info/sct","code":"271807003","display":"Rash"}},"finding":{"system":"urn:clinic:finding","code":"B"}},"expectedStatus":"different","observations":[{"rash":true},{"rash":false}]},{"id":"independent-nested","finding":"I03","kind":"choice","title":"shows one shared allowance across independently selected nested choices","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"morning-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"morning"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["09:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"morning-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"morning"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["18:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["19:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["12:00:00"],"count":1}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"independent-plan","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"B"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]}]},"globalLabel":true,"sharedMembers":4,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":3,"alternativeChoices":{"plan":"A","morning":"one","evening":"one","one-choice":"one","a-choice":"one","b-choice":"one"}}},{"id":"single-exclusive","finding":"I03","kind":"choice","title":"preserves one mutually exclusive choice wording","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"first","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"one-choice"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["18:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"second","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"one-choice"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]}]},"globalLabel":false,"sharedMembers":2,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":3,"alternativeChoices":{"plan":"A","morning":"one","evening":"one","one-choice":"one","a-choice":"one","b-choice":"one"}}},{"id":"nested-exclusive","finding":"I03","kind":"choice","title":"preserves nested mutually exclusive choice wording","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"a-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"a-choice"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["09:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"a-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"a-choice"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["18:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"b-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"B"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"b-choice"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["19:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"b-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"B"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"b-choice"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]}]}]},"globalLabel":false,"sharedMembers":4,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":3,"alternativeChoices":{"plan":"A","morning":"one","evening":"one","one-choice":"one","a-choice":"one","b-choice":"one"}}},{"id":"ancestor-only","finding":"I03","kind":"choice","title":"preserves ancestor-only shared membership wording","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"always-in-A","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["18:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["19:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["12:00:00"],"count":1}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"independent-plan","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"B"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]}]},"globalLabel":false,"sharedMembers":3,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":3,"alternativeChoices":{"plan":"A","morning":"one","evening":"one","one-choice":"one","a-choice":"one","b-choice":"one"}}},{"id":"inline-persists","finding":"I11","kind":"inline-condition","title":"retains typed persistence with inline wording","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness","th":"เวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}],"aspect":"persists"}}]},"aspect":"persists","completeInline":false},{"id":"inline-complete-persists","finding":"I11","kind":"inline-condition","title":"retains already realized persistence once","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness persists","th":"ยังเวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}],"aspect":"persists"}}]},"aspect":"persists","completeInline":true},{"id":"inline-plain","finding":"I11","kind":"inline-condition","title":"retains unqualified inline wording","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness","th":"เวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}]}}]},"aspect":null,"completeInline":false},{"id":"calculated-translated","finding":"B05","kind":"unit","title":"preserves selected regional scalar unit wording","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"calculated","display":"Calculated"}]},"doseQuantity":{"value":1,"unit":"unit-dose vial","system":"http://unitsofmeasure.org","code":"{vial}","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"single-dose vial"}]}]}}}]}]}]},"locales":["en","th","en-GB"],"expectedUnit":"single-dose vial","translated":true},{"id":"calculated-raw","finding":"B05","kind":"unit","title":"preserves raw scalar unit wording without translation","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"calculated","display":"Calculated"}]},"doseQuantity":{"value":1,"unit":"unit-dose vial","system":"http://unitsofmeasure.org","code":"{vial}"}}]}]}]},"locales":["en","th","en-GB"],"expectedUnit":"unit-dose vial","translated":false},{"id":"qualified-range-complete","finding":"B08","kind":"rate","title":"retains the full qualified rate range","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered"}],"text":"Ordered for the loading dose only","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"}]}]}},"rateRange":{"low":{"value":25,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"},"high":{"value":50,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"}}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}}}]}]},"range":true},{"id":"qualified-scalar-control","finding":"B08","kind":"rate","title":"retains the full qualified scalar rate","r6":{"step":[{"component":[{"doseAndRate":[{"type":{"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered"}],"text":"Ordered for the loading dose only","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น"}]}]}},"rateQuantity":{"value":25,"unit":"mL/h","code":"mL/h","system":"http://unitsofmeasure.org"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}}}]}]},"range":false},{"id":"gargle-if","finding":"B10","kind":"gargle","title":"retains the 30-second procedure under if","source":"Gargle 10 mL BID for 30 seconds if pain","lead":"if"},{"id":"gargle-unless","finding":"B10","kind":"gargle","title":"retains the 30-second procedure under unless","source":"Gargle 10 mL BID for 30 seconds unless pain","lead":"unless"},{"id":"preparation-without","finding":"B12","kind":"accompaniment","title":"keeps accompaniment polarity attached to its own material: without added sugar","source":"Sprinkle the granules with breakfast, in applesauce without added sugar","negative":true,"material":"added sugar"},{"id":"preparation-with","finding":"B12","kind":"accompaniment","title":"keeps accompaniment polarity attached to its own material: with a little water","source":"Sprinkle the granules with breakfast, in applesauce with a little water","negative":false,"material":"a little water"},{"id":"guarded-eye-alternatives","finding":"B17","kind":"eye","title":"keeps each full timing phrase beside its right-eye exception","source":"Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye."},{"id":"negative-hold-271939006","finding":"B21","kind":"hold","title":"does not add positive conditional administration for vaginal discharge","source":"Take 1 tablet daily; do not take if you have vaginal discharge","code":"271939006","english":"vaginal discharge","thai":"ตกขาว"},{"id":"negative-hold-34363003","finding":"B21","kind":"hold","title":"does not add positive conditional administration for vaginal itching","source":"Take 1 tablet daily; do not take if you have vaginal itching","code":"34363003","english":"vaginal itching","thai":"คันช่องคลอด"},{"id":"negative-hold-301822002","finding":"B21","kind":"hold","title":"does not add positive conditional administration for abnormal vaginal bleeding","source":"Take 1 tablet daily; do not take if you have abnormal vaginal bleeding","code":"301822002","english":"abnormal vaginal bleeding","thai":"เลือดออกผิดปกติทางช่องคลอด"}];

function review623865Inputs(f: Review623865Fixture, other = false) {
  if (f.source) {
    const parsed = review623865.parseSig(f.source);
    return { parsed, inputs: [parsed.meta.canonical.course!, copy(parsed.fhir), copy(parsed.fhirNext)] };
  }
  if (f.r6) {
    const wire = copy(f.r6), before = structuredClone(wire);
    const native = importCanonicalCourse(wire), r5 = toFhirR5Dosages(wire);
    expect(wire).toStrictEqual(before);
    return { parsed: undefined, inputs: [native, copy(r5), copy(wire)] };
  }
  const row = copy(f.r5!);
  if (f.graph) (row.extension ??= []).push(buildInstructionGraphExtension(copy(f.graph))!);
  const condition = other ? f.otherPredicate : f.predicate;
  if (condition) setDosageCondition(row, copy(condition));
  const before = structuredClone(row), native = importCanonicalCourse(row), projection = projectCanonicalCourse(native);
  expect(row).toStrictEqual(before);
  return { parsed: undefined, inputs: [native, copy(row), copy(projection.fhirNext)] };
}

describe("FULL623865 Review complete semantic and preview siblings", () => {
  for (const fixture of review623865Fixtures) it(fixture.finding + " " + fixture.title, () => {
    const fixtureBefore = structuredClone(fixture), built = review623865Inputs(fixture);
    const parsedBefore = structuredClone(built.parsed);
    const other = fixture.kind === "comparison" ? review623865Inputs(fixture, true) : undefined;
    for (let form = 0; form < built.inputs.length; form++) {
      const input = built.inputs[form], before = structuredClone(input);
      const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0];
      const text = (locale: string, style: "short" | "long" = "long") =>
        formatSig(input, style, { locale, realizationMode: "normalized" });
      if (fixture.kind === "comparison") {
        const otherInput = other!.inputs[form], otherBefore = structuredClone(otherInput);
        const otherCourse = importCanonicalCourse(otherInput);
        expect(member.predicate).toMatchObject(fixture.predicate!);
        expect(otherCourse.stages[0].administrations[0].predicate).toMatchObject(fixture.otherPredicate!);
        expect(review623865.compareDosages(input, otherInput).status).toBe(fixture.expectedStatus);
        if (fixture.expectedStatus === "equivalent")
          expect(review623865.compareDosages(input, otherInput)).toStrictEqual({ status: "equivalent", differences: [] });
        const observed = fixture.observations!;
        expect(observed.map(value => review623865.evaluateMedicationCondition(member.predicate!, value)))
          .toStrictEqual([true, false]);
        expect(observed.map(value => review623865.evaluateMedicationCondition(otherCourse.stages[0].administrations[0].predicate!, value)))
          .toStrictEqual(fixture.id === "different-state-keys" ? [false, true] : [true, false]);
        expect(otherInput).toStrictEqual(otherBefore);
      } else if (fixture.kind === "choice") {
        const members = course.stages[0].administrations;
        expect(members.filter(item => item.schedule?.recurrence?.sharedCount?.groupId === "shared-three"))
          .toHaveLength(fixture.sharedMembers!);
        for (const item of members.filter(item => item.schedule?.recurrence?.sharedCount))
          expect(item.schedule!.recurrence!.sharedCount).toStrictEqual({ groupId: "shared-three", count: 3 });
        for (const style of ["short", "long"] as const) {
          const en = text("en", style), th = text("th", style);
          expect(en).toContain("A total of 3 administrations");
          expect(th).toContain("ให้ยา 3 ครั้งรวมทั้งชุด");
          if (fixture.id === "nested-exclusive") {
            const enPlans = en.match(/\([^()]+\)/gu) ?? [];
            const thPlans = th.match(/\([^()]+\)/gu) ?? [];
            expect(enPlans).toHaveLength(2);
            expect(thPlans).toHaveLength(2);
            expect(en).toContain(enPlans.join(" or "));
            expect(th).toContain(thPlans.join(" หรือ "));
            expect(enPlans[0]).toMatch(style === "short" ? /08:00.*\bor\b.*09:00/u : /8:00 am.*\bor\b.*9:00 am/u);
            expect(enPlans[1]).toMatch(style === "short" ? /18:00.*\bor\b.*19:00/u : /6:00 pm.*\bor\b.*7:00 pm/u);
            expect(thPlans[0]).toMatch(/08:00.*หรือ.*09:00/u);
            expect(thPlans[1]).toMatch(/18:00.*หรือ.*19:00/u);
            for (const plan of enPlans) expect(plan.match(/\bor\b/gu)).toHaveLength(1);
            for (const plan of thPlans) expect(plan.match(/หรือ/gu)).toHaveLength(1);
          }
          if (fixture.globalLabel) {
            for (const [preview, clocks, alternative] of [
              [en, style === "short" ? ["08:00","09:00","18:00","19:00"] : ["8:00 am","9:00 am","6:00 pm","7:00 pm"], /\bor\b/iu],
              [th, ["08:00","09:00","18:00","19:00"], /หรือ/u]
            ] as const) {
              const [a,b,c,d] = clocks.map(clock => preview.indexOf(clock));
              expect(a).toBeGreaterThanOrEqual(0);
              expect(a).toBeLessThan(b);
              expect(b).toBeLessThan(c);
              expect(c).toBeLessThan(d);
              expect(preview.slice(a,b)).toMatch(alternative);
              expect(preview.slice(b,c)).not.toMatch(alternative);
              expect(preview.slice(c,d)).toMatch(alternative);
              // The noon option is outside the group containing both inner choices.
              const outer = preview.match(/\(((?:[^()]|\(1\))+)\)\s+(or|หรือ)\s+([^()]+)$/u);
              expect(outer?.[1]).toContain(preview.slice(a, d + clocks[3].length));
              expect(outer?.[2]).toMatch(alternative);
              expect(outer?.[3]).toMatch(/(?:^|\s)12:00(?: pm)?\s+(?:x1|once only|ครั้งเดียว)\.?$/u);
            }
            expect(en.match(/A total of 3 administrations/g)).toHaveLength(1);
            expect(th.match(/ให้ยา 3 ครั้งรวมทั้งชุด/g)).toHaveLength(1);
            expect(en.match(/\(1\)/g)).toHaveLength(5);
            expect(th.match(/\(1\)/g)).toHaveLength(5);
            expect(en).toContain(style === "short" ? "x1" : "once only");
            expect(th).toContain(style === "short" ? "x1" : "ครั้งเดียว");
          }
        }
      } else if (fixture.kind === "inline-condition") {
        const condition = member.syntax!.instructionGraph!.relations![0].condition!;
        expect(condition).toMatchObject({ text: "dizziness", ...(fixture.aspect ? { aspect: fixture.aspect } : {}) });
        expect(condition.sourceExtensions).toContainEqual({ url: "urn:clinic:condition-note", valueString: "retain all condition metadata" });
        expect(text("en", "short")).toBe("1 tab 1x/d 08:00");
        expect(text("th", "short")).toBe("1 เม็ด วันละครั้ง 08:00");
        for (const style of ["long"] as const) {
          const en = text("en", style), th = text("th", style);
          expect(en).toMatch(/do not drive/iu); expect(th).toContain("ห้ามขับรถ");
          expect(en).toContain("dizziness"); expect(th).toContain("เวียนศีรษะ");
          expect(en.match(/\bpersists\b/gu) ?? []).toHaveLength(fixture.aspect ? 1 : 0);
          expect(th.match(/ยัง/gu) ?? []).toHaveLength(fixture.aspect ? 1 : 0);
        }
      } else if (fixture.kind === "unit") {
        expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "unit-dose vial", code: "{vial}" });
        for (const style of ["short", "long"] as const) {
          expect(text("en-GB", style)).toContain("1 " + fixture.expectedUnit!);
          if (fixture.translated) expect(text("en-GB", style)).not.toContain("unit-dose vial");
        }
      } else if (fixture.kind === "rate") {
        const amount = member.amounts![0];
        expect(amount.role!.text).toBe("Ordered for the loading dose only");
        if (fixture.range) expect(amount.rateRange).toMatchObject({
          low: { value: 25, unit: "mL/h", code: "mL/h" }, high: { value: 50, unit: "mL/h", code: "mL/h" }
        });
        else expect(amount.rate).toMatchObject({ value: 25, unit: "mL/h", code: "mL/h" });
        for (const style of ["short", "long"] as const) {
          const en = text("en", style), th = text("th", style);
          if (fixture.range) {
            expect(en).toMatch(/Ordered for the loading dose only; Ordered rate range:\s*25\s*[–-]\s*50\s*mL\/h/u);
            expect(th).toMatch(/อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น; ช่วงอัตราการให้ยาที่สั่ง:\s*25\s*[–-]\s*50\s*mL\/h/u);
          } else {
            expect(en).toMatch(/Ordered for the loading dose only; Ordered rate:\s*25\s*mL\/h/u);
            expect(th).toMatch(/อัตราที่สั่งสำหรับขนาดเริ่มต้นเท่านั้น; อัตราการให้ยาที่สั่ง:\s*25\s*mL\/h/u);
            expect(en).not.toContain("50"); expect(th).not.toContain("50");
          }
        }
      } else if (fixture.kind === "gargle") {
        expect(member.amounts![0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule!.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule!.recurrence!.courseLength).toBeUndefined();
        expect(text("en")).toMatch(/\bGargle\b[^.;]*(?<![\d.,])30\s+seconds\b/iu);
        const th = text("th");
        expect(th).toMatch(/^กลั้วคอ\s*10\s*มิลลิลิตร[^.;]*(?<![\d.,])30\s*วินาที/u);
        expect(th).toMatch(/^กลั้วคอ[^.;\n]*วันละ\s*2\s*ครั้ง/u);
        if (fixture.lead === "unless") {
          expect(text("en")).toMatch(/^Gargle 10 mL for 30 seconds twice daily unless you have pain\b/iu);
          expect(text("th")).toMatch(/(?:กลั้ว|บ้วน)[^.;]*(?<![\d.,])30\s*วินาที[^.;]*เว้นแต่[^.;]*ปวด/u);
        } else {
          expect(text("th")).toMatch(/(?:กลั้ว|บ้วน)[^.;]*(?:ถ้า|หาก|เมื่อ)(?:มีอาการ|มี|รู้สึก)?\s*(?:ปวด|เจ็บ|pain)/iu);
          expect(text("th")).not.toContain("เว้นแต่");
        }
      } else if (fixture.kind === "accompaniment") {
        const action = member.syntax!.instructionGraph!.actions[0];
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Material)).toMatchObject([
          { text: "applesauce", relation: AdviceRelation.In },
          { text: fixture.material, relation: fixture.negative ? AdviceRelation.Without : AdviceRelation.With }
        ]);
        const en = text("en"), th = text("th");
        expect(en).toContain(fixture.negative ? "without added sugar" : "with a little water");
        if (fixture.negative) expect(th).toMatch(/(?:without|โดยไม่(?:ใช้|มี|เติม)?)\s*added sugar/iu);
        else {
          expect(th).toContain("a little water");
          expect(th).not.toMatch(/(?:without|โดยไม่(?:ใช้|มี|เติม)?)\s*a little water/iu);
        }
      } else if (fixture.kind === "eye") {
        for (const locale of ["en", "th"] as const) {
          const full = text(locale), prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
          expect(full.split(prefix)).toHaveLength(2);
          const options = full.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
          expect(options).toHaveLength(2);
          expect(options[0]).toMatch(locale === "en" ? /30\s+minutes\s+before\s+breakfast/iu :
            /(?:30\s*นาที\s*ก่อนอาหารเช้า|ก่อนอาหารเช้า\s*30\s*นาที)/u);
          expect(options[1]).toMatch(locale === "en" ? /(?:60\s+minutes|1\s+hour)\s+after\s+breakfast/iu :
            /(?:(?:60\s*นาที|1\s*ชั่วโมง)\s*หลังอาหารเช้า|หลังอาหารเช้า\s*(?:60\s*นาที|1\s*ชั่วโมง))/u);
          for (const option of options) {
            expect(option).toContain(locale === "en" ? "left eye" : "ตาซ้าย");
            expect(option).toMatch(locale === "en" ? /right eye[^.;\n]*\bunless you have eye pain\b/iu :
              /ตาขวา[^.;\n]*เว้นแต่\s*ปวดตา/u);
          }
        }
      } else if (fixture.kind === "hold") {
        const en = text("en"), th = text("th"), escaped = fixture.english!.replace(/[.*+?^\u0024{}()|[\]\\]/g, "\\$&");
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", expected: true,
          finding: { system: "http://snomed.info/sct", code: fixture.code } } });
        expect(en).toMatch(new RegExp("(?:unless|do not[^.]*if)[^.]*" + escaped, "iu"));
        expect(en).not.toMatch(new RegExp("(?:^|[.;\\n])\\s*Take\\b(?:(?!\\b(?:not|unless)\\b)[^.;\\n])*\\b(?:if|when)\\b[^.;\\n]*" + escaped, "iu"));
        expect(th).toContain(fixture.thai!);
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(built.parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

import * as review624627 from "../src/index";

describe("FULL624627 Review complete Time measurement and condition siblings", () => {
  const fixtures: any[] = [{"id":"clock-comma","finding":"I07","title":"retains the complete measured clock qualifier clock-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before 08:00, on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":true,"expectedEn":"15 minutes before 08:00, on dialysis days"},{"id":"clock-complete","finding":"I07","title":"retains the complete measured clock qualifier clock-complete","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"15 minutes before 08:00, on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":true,"expectedEn":"15 minutes before 08:00, on dialysis days"},{"id":"clock-no-comma","finding":"I07","title":"retains the complete measured clock qualifier clock-no-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"08:00","normalized":"08:00","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before 08:00 on dialysis days","th":"15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"08:00","comma":false,"expectedEn":"15 minutes before 08:00 on dialysis days"},{"id":"event-comma","finding":"I07","title":"retains the complete measured clock qualifier event-comma","case":"clock","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"evening meal","normalized":"CV","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before the evening meal, on dialysis days","th":"15 นาทีก่อนอาหารเย็น เฉพาะวันที่ฟอกไต"},"sourceId":"selected-clock","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"span":{"start":0,"end":0},"sourceText":"","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedAnchor":"the evening meal","comma":true,"expectedEn":"15 minutes before the evening meal, on dialysis days"},{"id":"measurement-inline","finding":"I08","title":"retains the full selected measurement measurement-inline","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"low blood pressure","th":"ความดันโลหิตต่ำ"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"}},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},{"id":"measurement-complete-inline","finding":"I08","title":"retains the full selected measurement measurement-complete-inline","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"i18n":{"en":"SBP below 90 mmHg","th":"ความดันตัวบนต่ำกว่า 90 mmHg"}},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},{"id":"measurement-rendered","finding":"I08","title":"retains the full selected measurement measurement-rendered","case":"measurement","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not take if low blood pressure","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"take","display":"Take","semanticClass":"administration","i18n":{"th":"รับประทาน"}},"relation":"if","sourceText":"Do not take if low blood pressure","span":{"start":0,"end":33},"args":[{"role":"condition","text":"low blood pressure","relation":"if","i18n":{"en":"low blood pressure","th":"ความดันโลหิตต่ำ"},"span":{"start":15,"end":33},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If low blood pressure","condition":{"role":"condition","text":"low blood pressure","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}]},"expectedMeasurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP below 90 mmHg"}},{"id":"plain-inline","finding":"I08","kind":"inline-condition","title":"retains plain inline wording without added typed meaning","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness","th":"เวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}]}}]},"aspect":null,"completeInline":false,"case":"plain"},{"id":"complete-persistence","finding":"I08","kind":"inline-condition","title":"retains already complete inline persistence once","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if dizziness","sourceLocale":"en","actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","sourceText":"Do not drive if dizziness","span":{"start":0,"end":25},"args":[{"role":"condition","text":"dizziness","relation":"if","i18n":{"en":"dizziness persists","th":"ยังเวียนศีรษะ"},"span":{"start":16,"end":25}}]}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"span":{"start":16,"end":25},"sourceExtensions":[{"url":"urn:clinic:condition-note","valueString":"retain all condition metadata"}],"aspect":"persists"}}]},"aspect":"persists","completeInline":true,"case":"persistence"},{"id":"unknown-separate","finding":"I09","title":"retains authored condition timing unknown-separate","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return, Contact the clinic after breakfast","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":36,"end":54}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return","span":{"start":0,"end":34},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":61,"end":70},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":true,"registered":false,"authored":"If your usual warning signs return"},{"id":"unknown-contained","finding":"I09","title":"retains authored condition timing unknown-contained","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return after breakfast, Contact the clinic","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":52,"end":70}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return after breakfast","span":{"start":0,"end":50},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":41,"end":50},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":true,"timed":true,"registered":false,"authored":"If your usual warning signs return after breakfast"},{"id":"unknown-no-time","finding":"I09","title":"retains authored condition timing unknown-no-time","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If your usual warning signs return, Contact the clinic","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":36,"end":54}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If your usual warning signs return","span":{"start":0,"end":34},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":false,"registered":false,"authored":"If your usual warning signs return"},{"id":"registered-separate","finding":"I09","title":"retains authored condition timing registered-separate","case":"condition-time","kind":"inline-condition","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"If dizziness, Contact the clinic after breakfast","sourceLocale":"en","actions":[{"force":"instruction","predicate":{"lemma":"contact","semanticClass":"communication","display":"Contact","realizer":"object-duration","i18n":{"th":"ติดต่อ"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"sourceText":"Contact the clinic","span":{"start":14,"end":32}}],"relations":[{"kind":"if","toActionIndex":0,"text":"If dizziness","span":{"start":0,"end":12},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}],"condition":{"role":"condition","text":"dizziness","normalized":"Dizziness","coding":{"system":"http://snomed.info/sct","code":"404640003","display":"Dizziness"},"i18n":{"th":"เวียนศีรษะ"},"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","i18n":{"en":"breakfast","th":"อาหารเช้า"},"span":{"start":39,"end":48},"sourceId":"condition-time","sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]}}],"sourceExtensions":[{"url":"urn:clinic:review624627-note","valueString":"retain this source annotation"}]},"contained":false,"timed":true,"registered":true,"authored":"If dizziness"},{"id":"one-patch","finding":"B05","kind":"patch","case":"patch","title":"binds the exact numeral one to the localized patch unit","source":"แปะ 1 แผ่น"},{"id":"shared-clause-membership","finding":"B11","kind":"choice","title":"binds shared labels to all four participating clocks and excludes noon","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"morning-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"morning"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["09:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"morning-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"morning"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["18:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-one","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"one"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["19:00:00"],"extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count","extension":[{"url":"groupId","valueString":"shared-three"},{"url":"count","valueInteger":3}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"evening-two","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"A"},{"url":"selectionBehavior","valueCode":"exactly-one"},{"url":"nested","extension":[{"url":"groupId","valueString":"evening"},{"url":"branchId","valueString":"two"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]},{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["12:00:00"],"count":1}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"id":"independent-plan","modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-alternative-choice","extension":[{"url":"groupId","valueString":"plan"},{"url":"branchId","valueString":"B"},{"url":"selectionBehavior","valueCode":"exactly-one"}]}]}]}]},"globalLabel":true,"sharedMembers":4,"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":3,"alternativeChoices":{"plan":"A","morning":"one","evening":"one","one-choice":"one","a-choice":"one","b-choice":"one"}},"case":"choice"}];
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
      const text = (locale: string, style: "short" | "long" = "long") =>
        review624627.formatSig(input as Parameters<typeof review624627.formatSig>[0], style, { locale, realizationMode: "normalized" });
      if (fixture.case === "clock") {
        // The exchanged instruction keeps the time, its 15 minutes, both wordings and every annotation.
        const { fhir, fhirNext } = review624627.projectCanonicalCourse(course);
        for (const row of [fhir[0], fhirNext.step![0].component![0]])
          expect(row.extension).toEqual([review624627.buildInstructionGraphExtension(fresh(fixture.graph))]);
        const en = text("en"), th = text("th");
        expect(en).toContain("Call the clinic");
        expect(th).toMatch(/โทร\S*\s*คลินิก/u);
        expect(th).not.toMatch(gluedThai);
        expect(en.toLowerCase()).toContain(fixture.expectedEn);
        expect(en.match(/\b15\s+minutes\b/giu)).toHaveLength(1);
        expect(th.match(/15\s*นาที/gu)).toHaveLength(1);
        expect(th).toContain("เฉพาะวันที่ฟอกไต");
      } else if (fixture.case === "measurement") {
        // The exchanged warning keeps the comparison, both wordings and every annotation.
        const { fhir, fhirNext } = review624627.projectCanonicalCourse(course);
        for (const row of [fhir[0], fhirNext.step![0].component![0]])
          expect(row.extension).toEqual([review624627.buildInstructionGraphExtension(fresh(fixture.graph))]);
        const en = text("en"), th = text("th");
        // One prohibition, one condition, one threshold; the qualitative label may stand beside it once.
        for (const once of [/do not take/giu, /\bif\b/giu, /(?<!\d)90 mmHg\b/gu, /(?<!\d)90(?!\d)/gu])
          expect(en.match(once)).toHaveLength(1);
        for (const once of [/ห้ามรับประทาน/gu, /ถ้า/gu, /(?<!\d)90 mmHg\b/gu, /(?<!\d)90(?!\d)/gu])
          expect(th.match(once)).toHaveLength(1);
        expect((en.match(/low blood pressure/giu) ?? []).length).toBeLessThan(2);
        expect(en).toMatch(/(?:SBP|systolic(?: blood pressure)?)\s*(?:below|<|less than|under)\s*90/iu);
        expect(th).toMatch(/ความดัน[^.]*(?:ต่ำกว่า|น้อยกว่า|<)\s*90/u);
        expect(th).not.toMatch(/\b(?:if|low|below|blood|pressure)\b/iu);
      } else if (fixture.case === "plain" || fixture.case === "persistence") {
        const { fhir, fhirNext } = review624627.projectCanonicalCourse(course);
        for (const row of [fhir[0], fhirNext.step![0].component![0]])
          expect(row.extension).toEqual([review624627.buildInstructionGraphExtension(fresh(fixture.graph))]);
        const en = text("en"), th = text("th");
        // One prohibition and one condition, although the symptom arrives both inline and typed.
        for (const once of [/do not drive/giu, /\bif\b/giu, /dizziness/giu]) expect(en.match(once)).toHaveLength(1);
        for (const once of [/ห้ามขับรถ/gu, /ถ้า/gu, /เวียนศีรษะ/gu]) expect(th.match(once)).toHaveLength(1);
        expect(th).not.toMatch(/[A-Za-z]/u);
        expect(en.match(/\bpersists\b/gu) ?? []).toHaveLength(fixture.case === "persistence" ? 1 : 0);
        expect(th.match(/ยัง/gu) ?? []).toHaveLength(fixture.case === "persistence" ? 1 : 0);
      } else if (fixture.case === "condition-time") {
        const { fhir, fhirNext } = review624627.projectCanonicalCourse(course);
        for (const row of [fhir[0], fhirNext.step![0].component![0]])
          expect(row.extension).toEqual([review624627.buildInstructionGraphExtension(fresh(fixture.graph))]);
        const en = text("en"), th = text("th");
        for (const once of [/\bif\b/giu, /contact the clinic/giu]) expect(en.match(once)).toHaveLength(1);
        expect(en).toContain(fixture.authored);
        expect(th).toMatch(/ติดต่อ\s*คลินิก/u);
        expect(th).not.toMatch(gluedThai);
        // Free text without Thai stays whole and is reported; a coded symptom with Thai leaves no English.
        expect(review624627.hasUntranslatedText(input as Parameters<typeof review624627.hasUntranslatedText>[0], "th"))
          .toBe(!fixture.registered);
        if (fixture.registered) {
          expect(th).toMatch(/ถ้า[^.]*เวียนศีรษะ/u);
          expect(th).not.toMatch(/[A-Za-z]/u);
        } else expect(th).toContain(fixture.authored);
        // The condition's time is stated once, or not at all when none was given.
        const times = fixture.timed ? 1 : 0;
        expect(en.match(/after breakfast/giu) ?? []).toHaveLength(times);
        expect(en.match(/breakfast/giu) ?? []).toHaveLength(times);
        expect(th.match(/หลังอาหารเช้า|after breakfast/giu) ?? []).toHaveLength(times);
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
          expect(value).toContain(locale === "en" ? "A total of 3 administrations: (1)" : "ให้ยา 3 ครั้งรวมทั้งชุด: (1)");
        }
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

// Fresh supported inputs for FULL6250313744; prior fixtures and assertions are unchanged.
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
const review625031Fixtures = [
  {
    "id": "clock-day-before",
    "finding": "I03",
    "title": "I03 composes the typed offset with a clock qualified by the day before surgery",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "08:00 on the day before surgery",
    "th": "15 นาทีก่อน 08:00 ในวันก่อนผ่าตัด"
    },
    "sourceId": "clock-day-before",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "15 minutes before 08:00 on the day before surgery",
    "expectedTh": "15 นาทีก่อน 08:00 ในวันก่อนผ่าตัด"
  },
  {
    "id": "clock-day-after",
    "finding": "I03",
    "title": "I03 composes the typed offset with a clock qualified by the day after dialysis",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "08:00 on the day after dialysis",
    "th": "15 นาทีก่อน 08:00 ในวันหลังฟอกไต"
    },
    "sourceId": "clock-day-after",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "15 minutes before 08:00 on the day after dialysis",
    "expectedTh": "15 นาทีก่อน 08:00 ในวันหลังฟอกไต"
  },
  {
    "id": "clock-complete-day-before",
    "finding": "I03",
    "title": "I03 preserves a complete supplied measured clock phrase once",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "15 minutes before 08:00 on the day before surgery",
    "th": "15 นาทีก่อน 08:00 ในวันก่อนผ่าตัด"
    },
    "sourceId": "clock-complete-day-before",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "15 minutes before 08:00 on the day before surgery",
    "expectedTh": "15 นาทีก่อน 08:00 ในวันก่อนผ่าตัด"
  },
  {
    "id": "event-point-lead",
    "finding": "I04",
    "title": "I04 composes the typed offset with a registered point-time breakfast lead",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "CM",
    "normalized": "CM",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "at breakfast",
    "th": "15 นาทีก่อนอาหารเช้า"
    },
    "sourceId": "event-point-lead",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "15 minutes before breakfast",
    "expectedTh": "15 นาทีก่อนอาหารเช้า"
  },
  {
    "id": "event-complete",
    "finding": "I04",
    "title": "I04 preserves complete supplied measured breakfast wording once",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "CM",
    "normalized": "CM",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "15 minutes before breakfast",
    "th": "15 นาทีก่อนอาหารเช้า"
    },
    "sourceId": "event-complete",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "15 minutes before breakfast",
    "expectedTh": "15 นาทีก่อนอาหารเช้า"
  },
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
  },
  {
    "id": "aspect-persists-annotated",
    "finding": "B02",
    "title": "B02 retains the complete active aspect persists annotated field",
    "case": "aspect",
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
    "url": "force",
    "valueCode": "sequence"
    },
    {
    "url": "sourceText",
    "valueString": ""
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
    "url": "argument",
    "extension": [
    {
    "url": "role",
    "valueCode": "object"
    },
    {
    "url": "text",
    "valueString": "the clinic"
    }
    ]
    }
    ]
    },
    {
    "url": "graphRelation",
    "extension": [
    {
    "url": "kind",
    "valueCode": "if"
    },
    {
    "url": "toActionIndex",
    "valueInteger": 0
    },
    {
    "url": "text",
    "valueString": "if dizziness"
    },
    {
    "url": "condition",
    "id": "clinic-selected-condition",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "dizziness"
    },
    {
    "url": "normalized",
    "valueString": "Dizziness"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists",
    "id": "clinic-aspect-persists",
    "_valueCode": {
    "id": "aspect-primitive",
    "extension": [
    {
    "url": "urn:clinic:aspect-note",
    "valueString": "retain the supplied aspect annotation"
    }
    ]
    }
    },
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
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
    }
    ]
    },
    "expectedAspect": {
    "url": "aspect",
    "valueCode": "persists",
    "id": "clinic-aspect-persists",
    "_valueCode": {
    "id": "aspect-primitive",
    "extension": [
    {
    "url": "urn:clinic:aspect-note",
    "valueString": "retain the supplied aspect annotation"
    }
    ]
    }
    },
    "annotated": true
  },
  {
    "id": "aspect-worsens-annotated",
    "finding": "B02",
    "title": "B02 retains the complete active aspect worsens annotated field",
    "case": "aspect",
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
    "url": "force",
    "valueCode": "sequence"
    },
    {
    "url": "sourceText",
    "valueString": ""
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
    "url": "argument",
    "extension": [
    {
    "url": "role",
    "valueCode": "object"
    },
    {
    "url": "text",
    "valueString": "the clinic"
    }
    ]
    }
    ]
    },
    {
    "url": "graphRelation",
    "extension": [
    {
    "url": "kind",
    "valueCode": "if"
    },
    {
    "url": "toActionIndex",
    "valueInteger": 0
    },
    {
    "url": "text",
    "valueString": "if dizziness"
    },
    {
    "url": "condition",
    "id": "clinic-selected-condition",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "dizziness"
    },
    {
    "url": "normalized",
    "valueString": "Dizziness"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    }
    },
    {
    "url": "aspect",
    "valueCode": "worsens",
    "id": "clinic-aspect-worsens",
    "_valueCode": {
    "id": "aspect-primitive",
    "extension": [
    {
    "url": "urn:clinic:aspect-note",
    "valueString": "retain the supplied aspect annotation"
    }
    ]
    }
    },
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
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
    }
    ]
    },
    "expectedAspect": {
    "url": "aspect",
    "valueCode": "worsens",
    "id": "clinic-aspect-worsens",
    "_valueCode": {
    "id": "aspect-primitive",
    "extension": [
    {
    "url": "urn:clinic:aspect-note",
    "valueString": "retain the supplied aspect annotation"
    }
    ]
    }
    },
    "annotated": true
  },
  {
    "id": "aspect-persists-plain",
    "finding": "B02",
    "title": "B02 retains the complete active aspect persists plain field",
    "case": "aspect",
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
    "url": "force",
    "valueCode": "sequence"
    },
    {
    "url": "sourceText",
    "valueString": ""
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
    "url": "argument",
    "extension": [
    {
    "url": "role",
    "valueCode": "object"
    },
    {
    "url": "text",
    "valueString": "the clinic"
    }
    ]
    }
    ]
    },
    {
    "url": "graphRelation",
    "extension": [
    {
    "url": "kind",
    "valueCode": "if"
    },
    {
    "url": "toActionIndex",
    "valueInteger": 0
    },
    {
    "url": "text",
    "valueString": "if dizziness"
    },
    {
    "url": "condition",
    "id": "clinic-selected-condition",
    "extension": [
    {
    "url": "role",
    "valueCode": "condition"
    },
    {
    "url": "text",
    "valueString": "dizziness"
    },
    {
    "url": "normalized",
    "valueString": "Dizziness"
    },
    {
    "url": "coding",
    "valueCoding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    }
    },
    {
    "url": "aspect",
    "valueCode": "persists"
    },
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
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
    }
    ]
    },
    "expectedAspect": {
    "url": "aspect",
    "valueCode": "persists"
    },
    "annotated": false
  },
  {
    "id": "provider-weekday-complete",
    "finding": "B05",
    "title": "B05 uses complete provider weekday evidence for the canonical exclusion",
    "case": "weekday",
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
    "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
    "extension": [
    {
    "url": "day",
    "valueCode": "mon"
    }
    ]
    }
    ]
    },
    "graph": {
    "sourceText": "Hold on MoonClinic",
    "sourceLocale": "en",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ],
    "actions": [
    {
    "force": "instruction",
    "predicate": {
    "lemma": "hold",
    "display": "Hold",
    "semanticClass": "withhold-administration"
    },
    "sourceText": "Hold on MoonClinic",
    "span": {
    "start": 0,
    "end": 18
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ],
    "args": [
    {
    "role": "time",
    "text": "MoonClinic",
    "normalized": "mon",
    "relation": "on",
    "span": {
    "start": 8,
    "end": 18
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
    }
    ]
    }
    ]
    },
    "weekdayProvider": {
    "pattern": "\\bMoonClinic\\b",
    "flags": "giu",
    "day": "mon"
    },
    "qualified": false,
    "query": {
    "from": "2027-01-04T00:00:00Z",
    "orderedAt": "2027-01-04T00:00:00Z",
    "timeZone": "UTC",
    "limit": 2
    }
  },
  {
    "id": "provider-weekday-qualified",
    "finding": "B05",
    "title": "B05 retains an independent qualifier after a provider weekday",
    "case": "weekday",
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
    "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
    "extension": [
    {
    "url": "day",
    "valueCode": "mon"
    }
    ]
    }
    ]
    },
    "graph": {
    "sourceText": "Hold on MoonClinic before travel",
    "sourceLocale": "en",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ],
    "actions": [
    {
    "force": "instruction",
    "predicate": {
    "lemma": "hold",
    "display": "Hold",
    "semanticClass": "withhold-administration"
    },
    "sourceText": "Hold on MoonClinic before travel",
    "span": {
    "start": 0,
    "end": 32
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ],
    "args": [
    {
    "role": "time",
    "text": "MoonClinic before travel",
    "normalized": "mon",
    "relation": "on",
    "span": {
    "start": 8,
    "end": 32
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
    }
    ]
    }
    ]
    },
    "weekdayProvider": {
    "pattern": "\\bMoonClinic\\b",
    "flags": "giu",
    "day": "mon"
    },
    "qualified": true,
    "query": {
    "from": "2027-01-04T00:00:00Z",
    "orderedAt": "2027-01-04T00:00:00Z",
    "timeZone": "UTC",
    "limit": 2
    }
  },
  {
    "id": "thai-direction-clock-comma",
    "finding": "B09",
    "title": "B09 preserves the exact Thai direction and anchor for clock-comma",
    "case": "time",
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
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00, on dialysis days",
    "th": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
    },
    "sourceId": "selected-clock",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": "",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    },
    "expectedAnchor": "08:00",
    "comma": true,
    "expectedEn": "15 minutes before 08:00, on dialysis days",
    "expectedTh": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
  },
  {
    "id": "thai-direction-clock-complete",
    "finding": "B09",
    "title": "B09 preserves the exact Thai direction and anchor for clock-complete",
    "case": "time",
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
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "15 minutes before 08:00, on dialysis days",
    "th": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
    },
    "sourceId": "selected-clock",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": "",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    },
    "expectedAnchor": "08:00",
    "comma": true,
    "expectedEn": "15 minutes before 08:00, on dialysis days",
    "expectedTh": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
  },
  {
    "id": "thai-direction-clock-no-comma",
    "finding": "B09",
    "title": "B09 preserves the exact Thai direction and anchor for clock-no-comma",
    "case": "time",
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
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00 on dialysis days",
    "th": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
    },
    "sourceId": "selected-clock",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": "",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    },
    "expectedAnchor": "08:00",
    "comma": false,
    "expectedEn": "15 minutes before 08:00 on dialysis days",
    "expectedTh": "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต"
  },
  {
    "id": "thai-direction-event-comma",
    "finding": "B09",
    "title": "B09 preserves the exact Thai direction and anchor for event-comma",
    "case": "time",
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
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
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
    },
    {
    "role": "time",
    "text": "evening meal",
    "normalized": "CV",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before the evening meal, on dialysis days",
    "th": "15 นาทีก่อนอาหารเย็น เฉพาะวันที่ฟอกไต"
    },
    "sourceId": "selected-clock",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": "",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    },
    "expectedAnchor": "the evening meal",
    "comma": true,
    "expectedEn": "15 minutes before the evening meal, on dialysis days",
    "expectedTh": "15 นาทีก่อนอาหารเย็น เฉพาะวันที่ฟอกไต"
  },
  {
    "id": "rinse-source-object",
    "finding": "B14",
    "title": "B14 renders one selected amount when the current source object already contains it",
    "case": "rinse",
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
    "force": "instruction",
    "predicate": {
    "lemma": "rinse",
    "display": "Rinse",
    "realizer": "default",
    "i18n": {
    "th": "ล้าง"
    }
    },
    "args": [
    {
    "role": "amount",
    "text": "10 mL",
    "quantity": {
    "value": 10,
    "unit": "mL"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
    },
    {
    "role": "object",
    "text": "10 mL of saline",
    "normalized": "10 mL of saline",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    "primaryOwnership": {}
    },
    "labelled": false
  },
  {
    "id": "rinse-supplied-label",
    "finding": "B14",
    "title": "B14 retains the typed amount beside a fresh supplied object label",
    "case": "rinse",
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
    "force": "instruction",
    "predicate": {
    "lemma": "rinse",
    "display": "Rinse",
    "realizer": "default",
    "i18n": {
    "th": "ล้าง"
    }
    },
    "args": [
    {
    "role": "amount",
    "text": "10 mL",
    "quantity": {
    "value": 10,
    "unit": "mL"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
    },
    {
    "role": "object",
    "text": "10 mL of saline",
    "normalized": "10 mL of saline",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ],
    "i18n": {
    "en": "clinic rinse solution",
    "th": "น้ำยาล้างของคลินิก"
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
    "primaryOwnership": {}
    },
    "labelled": true
  }
] as unknown as Review625031Fixture[];
const review625031Fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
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
function review625031Views(fixture: Review625031Fixture) {
  const row = review625031Fresh(fixture.r5);
  if (fixture.graph) (row.extension ??= []).push(review625031.buildInstructionGraphExtension(review625031Fresh(fixture.graph)));
  const before = structuredClone(row), native = review625031.importCanonicalCourse(row);
  const projection = review625031.projectCanonicalCourse(native);
  expect(row).toStrictEqual(before);
  return [native, review625031Fresh(row), review625031Fresh(projection.fhirNext)];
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
          const { fhir, fhirNext } = review625031.projectCanonicalCourse(course);
          for (const row of [fhir[0], fhirNext.step![0].component![0]])
            expect(row.extension).toEqual([review625031.buildInstructionGraphExtension(review625031Fresh(fixture.graph!))]);
          // One call, one condition, one threshold in one sentence; no unit is guessed or converted.
          const threshold = new RegExp("(?<!\\d)90 " + fixture.expectedMeasurement!.unit + "\\b", "gu");
          for (const once of [/call the clinic/giu, /\bif\b/giu, /(?<!\d)90(?!\d)/gu, threshold])
            expect(en.match(once)).toHaveLength(1);
          for (const once of [/โทร\S*\s*คลินิก/gu, /ถ้า/gu, /(?<!\d)90(?!\d)/gu, threshold])
            expect(th.match(once)).toHaveLength(1);
          expect(en).toMatch(/if [^.]*(?:<|below)\s*90/iu);
          expect(th).toMatch(/ถ้า[^.]*(?:<|ต่ำกว่า|น้อยกว่า)\s*90/u);
          if (!fixture.completeMeasurement) {
            expect(en.match(/low blood pressure/giu)).toHaveLength(1);
            expect(th.match(/ความดันโลหิตต่ำ/gu)).toHaveLength(1);
          }
          expect(th).not.toMatch(/\b(?:if|low|below|blood|pressure)\b/iu);
          expect(th).not.toMatch(gluedThai);
          expect(review625031.hasUntranslatedText(input, "th")).toBe(!!fixture.unknownUnit);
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
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), { fhir, fhirNext } = review625031.projectCanonicalCourse(course);
      // The missing threshold text is not made up on export; the comparison and annotations are kept.
      for (const row of [fhir[0], fhirNext.step![0].component![0]]) expect(row.extension).toEqual(fixture.r5.extension);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expectLabelledThreshold(en, th);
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
      const beforeCourse = structuredClone(course), { fhir, fhirNext } = review625031.projectCanonicalCourse(course);
      for (const row of [fhir[0], fhirNext.step![0].component![0]]) expect(row.extension).toEqual(fixture.r5.extension);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expectLabelledThreshold(en, th);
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

type Review625273Fixture = Review625031Fixture & {
  scenario: "generated-time" | "complete-time" | "authored-time" | "comma-complete" | "comma-anchor" |
    "activity-authored" | "activity-translated" | "activity-bare" | "english-live-measurement";
};
const review625273Fixtures = [
  {
    "id": "generated-comparison-time",
    "finding": "I03",
    "title": "I03 retains breakfast timing beside a generated measurement comparison",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "i18n": {
    "en": "SBP < 90 mmHg",
    "th": "SBP < 90 mmHg"
    },
    "span": {
    "start": 15,
    "end": 35
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
    },
    "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "scenario": "generated-time"
  },
  {
    "id": "complete-measurement-time",
    "finding": "I03",
    "title": "I03 retains one timing in a complete supplied measurement body",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP is below 90 mmHg after breakfast"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 51
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
    },
    "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP is below 90 mmHg after breakfast"
    },
    "scenario": "complete-time"
  },
  {
    "id": "authored-inline-time",
    "finding": "I03",
    "kind": "inline-condition",
    "title": "I03 retains one timing in the complete authored inline body",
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
    "sourceText": "Do not drive if dizziness after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizziness after breakfast",
    "span": {
    "start": 0,
    "end": 41
    },
    "args": [
    {
    "role": "condition",
    "text": "dizziness after breakfast",
    "relation": "if",
    "i18n": {
    "en": "dizziness after breakfast",
    "th": "เวียนศีรษะหลังอาหารเช้า"
    },
    "span": {
    "start": 16,
    "end": 41
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "span": {
    "start": 13,
    "end": 41
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 32,
    "end": 41
    }
    }
    }
    ]
    },
    "aspect": null,
    "completeInline": false,
    "case": "plain",
    "scenario": "authored-time"
  },
  {
    "id": "comma-complete-offset",
    "finding": "B03",
    "title": "B03 renders a comma-qualified complete Time offset once",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "Breakfast, at home, plus 30 minutes",
    "normalized": "CM",
    "relation": "after",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "Breakfast, at home, plus 30 minutes",
    "th": "30 นาทีหลังอาหารเช้าที่บ้าน"
    },
    "sourceId": "comma-complete-offset",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "Breakfast, at home, plus 30 minutes",
    "expectedTh": "30 นาทีหลังอาหารเช้าที่บ้าน",
    "scenario": "comma-complete"
  },
  {
    "id": "comma-anchor-offset",
    "finding": "B03",
    "title": "B03 adds the typed offset to a comma-qualified anchor once",
    "case": "time",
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
    },
    {
    "role": "time",
    "text": "Breakfast, at home",
    "normalized": "CM",
    "relation": "after",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "Breakfast, at home",
    "th": "30 นาทีหลังอาหารเช้าที่บ้าน"
    },
    "sourceId": "comma-anchor-offset",
    "sourceExtensions": [
    {
    "url": "urn:clinic:review625031-note",
    "valueString": "retain the complete fresh selected source"
    }
    ]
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
    ]
    },
    "expectedEn": "Breakfast, at home",
    "expectedTh": "30 นาทีหลังอาหารเช้าที่บ้าน",
    "scenario": "comma-anchor"
  },
  {
    "id": "wound-cleaning-anchor",
    "finding": "B18",
    "title": "B18 retains the authored wound cleaning anchor without a supplied translation",
    "case": "time",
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
    "sourceText": "If dizzy 30 minutes after wound cleaning, call the clinic.",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "instruction",
    "predicate": {
    "lemma": "call",
    "display": "Call",
    "semanticClass": "communication"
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
    "start": 42,
    "end": 57
    },
    "sourceText": "call the clinic"
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "dizzy",
    "i18n": {
    "en": "dizzy",
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 3,
    "end": 8
    }
    },
    "conditionTiming": {
    "role": "activity",
    "text": "wound cleaning",
    "normalized": "cleaning",
    "relation": "after",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "span": {
    "start": 9,
    "end": 40
    },
    "sourceId": "wound-cleaning-anchor",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-activity",
    "valueString": "retain the complete anchor"
    }
    ]
    }
    }
    ]
    },
    "scenario": "activity-authored"
  },
  {
    "id": "wound-cleaning-translated",
    "finding": "B18",
    "title": "B18 retains the complete supplied translation of the Activity anchor",
    "case": "time",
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
    "sourceText": "If dizzy 30 minutes after wound cleaning, call the clinic.",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "instruction",
    "predicate": {
    "lemma": "call",
    "display": "Call",
    "semanticClass": "communication"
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
    "start": 42,
    "end": 57
    },
    "sourceText": "call the clinic"
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "dizzy",
    "i18n": {
    "en": "dizzy",
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 3,
    "end": 8
    }
    },
    "conditionTiming": {
    "role": "activity",
    "text": "wound cleaning",
    "normalized": "cleaning",
    "relation": "after",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "span": {
    "start": 9,
    "end": 40
    },
    "sourceId": "wound-cleaning-translated",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-activity",
    "valueString": "retain the complete anchor"
    }
    ],
    "i18n": {
    "en": "wound cleaning",
    "th": "การทำความสะอาดแผล"
    }
    }
    }
    ]
    },
    "scenario": "activity-translated"
  },
  {
    "id": "bare-cleaning-anchor",
    "finding": "B18",
    "title": "B18 retains the existing bare cleaning anchor control",
    "case": "time",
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
    "sourceText": "If dizzy 30 minutes after cleaning, call the clinic.",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "instruction",
    "predicate": {
    "lemma": "call",
    "display": "Call",
    "semanticClass": "communication"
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
    "start": 36,
    "end": 51
    },
    "sourceText": "call the clinic"
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "dizzy",
    "i18n": {
    "en": "dizzy",
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 3,
    "end": 8
    }
    },
    "conditionTiming": {
    "role": "activity",
    "text": "cleaning",
    "normalized": "cleaning",
    "relation": "after",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "span": {
    "start": 9,
    "end": 34
    },
    "sourceId": "bare-cleaning-anchor",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-activity",
    "valueString": "retain the complete anchor"
    }
    ],
    "i18n": {
    "en": "cleaning",
    "th": "ทำความสะอาด"
    }
    }
    }
    ]
    },
    "scenario": "activity-bare"
  },
  {
    "id": "en-measurement-omitted-wire-text",
    "finding": "B20",
    "title": "B20 retains the live EN threshold for omitted measurement wire wording",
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
    "unknownUnit": false,
    "scenario": "english-live-measurement"
  },
  {
    "id": "en-measurement-explicit-qualitative-wire-text",
    "finding": "B20",
    "title": "B20 retains the live EN threshold for explicit measurement wire wording",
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
    "unknownUnit": false,
    "scenario": "english-live-measurement"
  }
] as unknown as Review625273Fixture[];
describe("FULL6252731992 Review complete timing and live measurement", () => {
  for (const fixture of review625273Fixtures) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.scenario === "generated-time" || fixture.scenario === "complete-time" || fixture.scenario === "authored-time") {
        const expected = fixture.graph!.relations![0];
        expect(graph.relations![0].conditionTiming).toMatchObject(expected.conditionTiming!);
        expect(en).toMatch(/after\s+breakfast/iu);
        expect(th).toMatch(/หลัง\s*อาหารเช้า/u);
        expect(en.match(/\bbreakfast\b/giu)).toHaveLength(1);
        expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
        if (fixture.scenario !== "authored-time") {
          const condition = graph.relations![0].condition!;
          expect("operator" in condition).toBe(false);
          if ("operator" in condition) throw new Error("Expected the selected measurement leaf");
          expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
          expect(en).toMatch(/SBP\s*(?:<|is below)\s*90\s+mmHg/u);
          expect(th).toContain("SBP < 90 mmHg");
          expect(en).toMatch(/if\s+SBP\s*(?:<|is below)\s*90\s+mmHg\s+after\s+breakfast(?=[.;]|$)/u);
          expect(th).toMatch(/ถ้า\s*SBP\s*<\s*90\s+mmHg\s*หลัง\s*อาหารเช้า(?=[.;]|$)/u);
          expect(en.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
          expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
        }
      } else if (fixture.scenario === "comma-complete" || fixture.scenario === "comma-anchor") {
        const expected = fixture.graph!.actions[0].args.find(argument => argument.role === review625031.AdviceArgumentRole.Time)!;
        const actual = graph.actions[0].args.find(argument => argument.role === review625031.AdviceArgumentRole.Time)!;
        expect(actual).toMatchObject(expected);
        expect(en).toContain(fixture.expectedEn!);
        expect(en.match(/\b30\s+minutes\b/giu)).toHaveLength(1);
        expect(th.match(/30\s*นาที/gu)).toHaveLength(1);
        expect(th).toContain(fixture.expectedTh!);
        if (fixture.scenario === "comma-anchor") expect(en).toMatch(/30\s+minutes\s+after\s+Breakfast, at home/iu);
      } else if (fixture.scenario.startsWith("activity-")) {
        const expected = fixture.graph!.relations![0].conditionTiming!;
        expect(graph.relations![0].conditionTiming).toMatchObject(expected);
        expect(en).toContain("30 minutes after " + expected.text);
        expect(en.match(/\b30\b/gu)).toHaveLength(1);
        expect(th.match(/\b30\b/gu)).toHaveLength(1);
        if (fixture.scenario === "activity-authored") {
          expect(th).toContain("30 นาทีหลังทำความสะอาดแผล");
          expect(en.match(/wound cleaning/gu)).toHaveLength(1);
          expect(th.match(/ทำความสะอาดแผล/gu)).toHaveLength(1);
          expect(th).not.toContain("wound cleaning");
        } else {
          expect(th).toContain(expected.i18n!.th);
          expect(th.split(expected.i18n!.th)).toHaveLength(2);
        }
      } else {
        const condition = graph.relations![0].condition!;
        expect("operator" in condition).toBe(false);
        if ("operator" in condition) throw new Error("Expected the fresh literal-wire measurement leaf");
        expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
        expect(condition.i18n).toStrictEqual(fixture.expectedLabel);
        // Preserve the source wording; independently require the live registered EN comparison.
        expect(en).toContain("Call the clinic if low blood pressure (SBP < 90 mmHg).");
        expect(en).toContain("SBP < 90 mmHg");
        expect(en.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
        expect(th).toContain("ความดันโลหิตต่ำ");
        expect(th).toContain("SBP < 90 mmHg");
        expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
        expect(th).not.toContain("low blood pressure");
        expect(review625031.hasUntranslatedText(input, "th")).toBe(false);
      }
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const beforeOptions = structuredClone(options);
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(formIndex === 1
        ? { totalUnits: 2, unit: "tab" } : { totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(beforeOptions);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});

describe("FULL6252731992 Review independent generated timing owner", () => {
  const fixture = {
  "id": "complete-source-with-argument-translation-only",
  "finding": "I03",
  "title": "Complete timed source with translation on the owning argument only",
  "case": "I03 argument-only translation and generated body",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 15,
    "end": 51
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
  },
  "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
  },
  "scenario": "Independent caller graph: the full condition source and span are retained; its selected timed argument has a translation, but the typed condition has no own translation. The separate measurement source is the exact typed comparison."
} as unknown as Review625273Fixture;
  it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const condition = graph.relations![0].condition!;
      expect("operator" in condition).toBe(false);
      if ("operator" in condition) throw new Error("Expected the selected measurement leaf");
      const expected = fixture.graph!.relations![0].condition!;
      expect(condition.text).toBe(expected.text);
      expect(condition.i18n).toBeUndefined();
      expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
      expect(graph.actions[0].args[0].i18n).toStrictEqual(fixture.graph!.actions[0].args[0].i18n);
      expect(graph.relations![0].conditionTiming).toMatchObject(fixture.graph!.relations![0].conditionTiming!);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/after\s+breakfast/iu);
      expect(th).toMatch(/หลัง\s*อาหารเช้า/u);
    expect(en.match(/\bbreakfast\b/giu)).toHaveLength(1);
      expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
      expect(en).toMatch(/if\s+SBP\s*(?:<|is below)\s*90\s+mmHg\s+after\s+breakfast(?=[.;]|$)/u);
      expect(th).toMatch(/ถ้า\s*SBP\s*<\s*90\s+mmHg\s*หลัง\s*อาหารเช้า(?=[.;]|$)/u);
      expect(en).toMatch(/SBP\s*(?:<|is below)\s*90\s+mmHg/u);
      expect(th).toContain("SBP < 90 mmHg");
      expect(en.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
      expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const beforeOptions = structuredClone(options);
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(formIndex === 1
        ? { totalUnits: 2, unit: "tab" } : { totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(beforeOptions);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});

type Review625429ConditionFixture = Review625031Fixture & {
  scenario: string; aspect?: "persists" | "worsens";
};
const review625429Conditions = [
  {
    "id": "aspect-persists-label",
    "finding": "I02",
    "kind": "inline-condition",
    "title": "I02 retains Time beside a generated persistence predicate",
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
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "span": {
    "start": 0,
    "end": 50
    },
    "args": [
    {
    "role": "condition",
    "text": "dizziness persists after breakfast",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 16,
    "end": 50
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness persists after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "span": {
    "start": 13,
    "end": 50
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
    }
    ]
    },
    "aspect": "persists",
    "completeInline": false,
    "case": "plain",
    "scenario": "aspect-persists-label",
    "expectedCondition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
  },
  {
    "id": "aspect-persists-complete-time",
    "finding": "I02",
    "kind": "inline-condition",
    "title": "I02 keeps one Time in the complete supplied persistence body",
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
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "span": {
    "start": 0,
    "end": 50
    },
    "args": [
    {
    "role": "condition",
    "text": "dizziness persists after breakfast",
    "relation": "if",
    "i18n": {
    "th": "ยังเวียนศีรษะหลังอาหารเช้า"
    },
    "span": {
    "start": 16,
    "end": 50
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness persists after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "span": {
    "start": 13,
    "end": 50
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
    }
    ]
    },
    "aspect": "persists",
    "completeInline": true,
    "case": "plain",
    "scenario": "aspect-persists-complete-time",
    "expectedCondition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
  },
  {
    "id": "aspect-persists-timed-label",
    "finding": "I02",
    "kind": "inline-condition",
    "title": "I02 keeps one Time when adding persistence to a timed selected label",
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
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizziness persists after breakfast",
    "span": {
    "start": 0,
    "end": 50
    },
    "args": [
    {
    "role": "condition",
    "text": "dizziness persists after breakfast",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะหลังอาหารเช้า"
    },
    "span": {
    "start": 16,
    "end": 50
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness persists after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "span": {
    "start": 13,
    "end": 50
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
    }
    ]
    },
    "aspect": "persists",
    "completeInline": false,
    "case": "plain",
    "scenario": "aspect-persists-timed-label",
    "expectedCondition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "persists"
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 41,
    "end": 50
    }
    }
  },
  {
    "id": "aspect-worsens-label",
    "finding": "I02",
    "kind": "inline-condition",
    "title": "I02 retains Time beside a generated worsening predicate",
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
    "sourceText": "Do not drive if dizziness worsens after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizziness worsens after breakfast",
    "span": {
    "start": 0,
    "end": 49
    },
    "args": [
    {
    "role": "condition",
    "text": "dizziness worsens after breakfast",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 16,
    "end": 49
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness worsens after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "worsens"
    },
    "span": {
    "start": 13,
    "end": 49
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 40,
    "end": 49
    }
    }
    }
    ]
    },
    "aspect": "worsens",
    "completeInline": false,
    "case": "plain",
    "scenario": "aspect-worsens-label",
    "expectedCondition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 25
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ],
    "aspect": "worsens"
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 40,
    "end": 49
    }
    }
  },
  {
    "id": "comparison-only-time",
    "finding": "I07",
    "title": "I07 retains independent Time beside a comparison-only selected translation",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "i18n": {
    "en": "SBP < 90 mmHg",
    "th": "SBP < 90 mmHg"
    },
    "span": {
    "start": 15,
    "end": 35
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
    },
    "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "scenario": "comparison-only-time"
  },
  {
    "id": "short-source-timed-measurement-translation",
    "finding": "I07",
    "title": "I07 retains one Time in a selected timed measurement translation",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP is below 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "i18n": {
    "en": "SBP < 90 mmHg",
    "th": "SBP < 90 mmHg หลังอาหารเช้า"
    },
    "span": {
    "start": 15,
    "end": 35
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
    },
    "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP is below 90 mmHg"
    },
    "scenario": "short-source-timed-measurement-translation"
  }
] as unknown as Review625429ConditionFixture[];
const review625429ExpectedThai: Record<string, string> = {
  "aspect-persists-label": "ห้ามขับรถถ้ายังเวียนศีรษะหลังอาหารเช้า.",
  "aspect-persists-complete-time": "ห้ามขับรถถ้ายังเวียนศีรษะหลังอาหารเช้า.",
  "aspect-persists-timed-label": "ห้ามขับรถถ้ายังเวียนศีรษะหลังอาหารเช้า.",
  "aspect-worsens-label": "ห้ามขับรถถ้าเวียนศีรษะมากขึ้นหลังอาหารเช้า.",
  "comparison-only-time": "ห้ามรับประทานถ้า SBP < 90 mmHg หลังอาหารเช้า.",
  "short-source-timed-measurement-translation": "ห้ามรับประทานถ้า SBP < 90 mmHg หลังอาหารเช้า."
};
describe("FULL6254296665 Review independent condition Time", () => {
  for (const fixture of review625429Conditions) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    for (const [formIndex, input] of review625031Views(fixture).entries()) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input);
      const beforeCourse = structuredClone(course), member = course.stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!, expected = fixture.graph!.relations![0];
      const condition = graph.relations![0].condition!;
      expect("operator" in condition).toBe(false);
      if ("operator" in condition) throw new Error("Expected the independently selected condition leaf");
      expect(graph.sourceText).toBe(fixture.graph!.sourceText);
      expect(graph.relations![0].condition).toMatchObject(expected.condition!);
      expect(graph.relations![0].conditionTiming).toMatchObject(expected.conditionTiming!);
      if (fixture.aspect) expect(condition.aspect).toBe(fixture.aspect);
      if (fixture.expectedMeasurement) expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Take 1 tablet once daily at 8:00 am. " + fixture.graph!.sourceText + ".");
      expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00. " + review625429ExpectedThai[fixture.id]);
      expect(en.match(/\bbreakfast\b/giu)).toHaveLength(1);
      expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
      if (fixture.expectedMeasurement) {
        expect(en).toMatch(/if\s+SBP\s*(?:<|is below)\s*90\s+mmHg\s+after\s+breakfast(?=[.;]|$)/u);
        expect(th).toMatch(/ถ้า\s*SBP\s*<\s*90\s+mmHg\s*หลัง\s*อาหารเช้า(?=[.;]|$)/u);
        expect(en.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
        expect(th.match(/(?<!\d)90(?!\d)/gu)).toHaveLength(1);
      }
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const savedOptions = structuredClone(options);
      const expectedDue = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(expectedDue);
      expect(review625031.nextDueDosesDetailed(input, options).map(row => row.time)).toStrictEqual(expectedDue);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(
        formIndex === 1 ? { totalUnits: 2, unit: "tab" } : { totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(savedOptions);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});

type Review625429ClockFixture = {
  id: string; title: string; scenario: string; source?: string; r5?: import("../src").FhirDosage[];
  query?: Parameters<typeof review625031.nextDueDoses>[1]; expectedDue: string[]; expectedTotal: number;
};
const review625429Clocks = [
  {
    "id": "morning-qualifier-clock",
    "finding": "B19",
    "title": "B19 attaches the typed morning qualifier to its explicit clock",
    "kind": "inline-condition",
    "scenario": "morning-clock",
    "r5": [
      {
        "id": "clinic-row",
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
        "additionalInstruction": [
          {
            "text": "morning",
            "coding": [
              {
                "system": "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
                "code": "morning",
                "display": "morning"
              }
            ]
          }
        ]
      }
    ],
    "expectedDue": [
      "2027-01-01T08:00:00+00:00",
      "2027-01-02T08:00:00+00:00"
    ],
    "expectedTotal": 2
  },
  {
    "id": "morning-independent-clock",
    "finding": "B19",
    "title": "B19 preserves an independently coordinated morning event beside clock events",
    "kind": "inline-condition",
    "scenario": "morning-independent",
    "source": "Take 1 tablet at 8 AM and in the morning and at 8 PM in the evening every day",
    "query": {
      "orderedAt": "2026-12-01T00:00:00Z",
      "from": "2026-12-01T00:00:00Z",
      "timeZone": "UTC",
      "limit": 6,
      "eventClock": {
        "MORN": "09:00",
        "EVE": "18:00"
      }
    },
    "expectedDue": [
      "2026-12-01T08:00:00+00:00",
      "2026-12-01T09:00:00+00:00",
      "2026-12-01T20:00:00+00:00",
      "2026-12-02T08:00:00+00:00",
      "2026-12-02T09:00:00+00:00",
      "2026-12-02T20:00:00+00:00"
    ],
    "expectedTotal": 6
  }
] as unknown as Review625429ClockFixture[];
describe("FULL6254296665 Review clock qualifier ownership", () => {
  for (const fixture of review625429Clocks) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source ? review625031.parseSig(fixture.source) : undefined;
    const row = fixture.r5 && review625031Fresh(fixture.r5), savedRow = structuredClone(row);
    const native = parsed?.meta.canonical.course ?? review625031.importCanonicalCourse(row!);
    const projected = parsed ? undefined : review625031.projectCanonicalCourse(native);
    const inputs = [native, review625031Fresh(parsed?.fhir ?? row!), review625031Fresh(parsed?.fhirNext ?? projected!.fhirNext)];
    const savedParsed = structuredClone(parsed);
    for (const input of inputs) {
      const before = structuredClone(input), course = review625031.importCanonicalCourse(input), beforeCourse = structuredClone(course);
      const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.scenario === "morning-clock") {
        expect(en).toBe("Use 1 tablet once daily in the morning at 8:00 am.");
        expect(th).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง ตอนเช้า เวลา 08:00.");
      } else {
        // The independent morning event adds a third position to the two clocks.
        expect(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({
          frequency: 3, period: 1, periodUnit: "d", anchors: ["MORN"], clocks: ["08:00:00", "20:00:00"]
        });
        expect(en).toBe("Take 1 tablet orally three times daily in the morning and at 8:00 am, 8:00 pm.");
        expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง ตอนเช้า และ เวลา 08:00, 20:00.");
      }
      expect(en.match(/in the morning/gu)).toHaveLength(1);
      expect(th.match(/ตอนเช้า/gu)).toHaveLength(1);
      const options = fixture.query ?? { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      const savedOptions = structuredClone(options);
      expect(review625031.nextDueDoses(input, options)).toStrictEqual(fixture.expectedDue);
      expect(review625031.nextDueDosesDetailed(input, options).map(value => value.time)).toStrictEqual(fixture.expectedDue);
      expect(review625031.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toStrictEqual(
        { totalUnits: fixture.expectedTotal, unit: "tab", quantityKind: "scheduled" });
      expect(options).toStrictEqual(savedOptions);expect(input).toStrictEqual(before);expect(course).toStrictEqual(beforeCourse);
    }
    expect(row).toStrictEqual(savedRow);expect(parsed).toStrictEqual(savedParsed);expect(fixture).toStrictEqual(savedFixture);
  });
});

// FULL6258152420: independent wording, typed Time and active locale ownership.
type Review625815Fixture = Omit<Review625031Fixture, "case"> & {
  scenario: string;
  expectedTime?: import("../src").AdviceArgument;
  sigLocalization?: Parameters<typeof review625031.registerSigLocalization>[0];
  expected: {
    thaiContains?: string[]; breakfastOccurrences?: number; selectedQualifiedTimeOccurrences?: number;
    conditionText?: string; reasonText?: string; regionalContains?: string;
    amount?: { value: number; unit: string }; audits?: Record<string, boolean>;
  };
};
const review625815Fixtures = [
  {
    "id": "finding-time-label",
    "finding": "I04",
    "kind": "inline-condition",
    "title": "I04 keeps independent breakfast Time with a selected finding label",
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
    "sourceText": "Do not drive if dizzy after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizzy after breakfast",
    "span": {
    "start": 0,
    "end": 37
    },
    "args": [
    {
    "role": "condition",
    "text": "dizzy after breakfast",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะ"
    },
    "span": {
    "start": 16,
    "end": 37
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizzy after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "span": {
    "start": 13,
    "end": 37
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    }
    }
    ]
    },
    "completeInline": false,
    "case": "plain",
    "scenario": "finding-time",
    "expectedCondition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    },
    "expected": {
    "thaiContains": [
    "เวียนศีรษะ",
    "หลังอาหารเช้า"
    ],
    "breakfastOccurrences": 1,
    "conditionText": "dizzy"
    }
  },
  {
    "id": "finding-time-complete",
    "finding": "I04",
    "kind": "inline-condition",
    "title": "I04 keeps independent breakfast Time with complete selected wording",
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
    "sourceText": "Do not drive if dizzy after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizzy after breakfast",
    "span": {
    "start": 0,
    "end": 37
    },
    "args": [
    {
    "role": "condition",
    "text": "dizzy after breakfast",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะหลังอาหารเช้า"
    },
    "span": {
    "start": 16,
    "end": 37
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizzy after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "span": {
    "start": 13,
    "end": 37
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    }
    }
    ]
    },
    "completeInline": true,
    "case": "plain",
    "scenario": "finding-time",
    "expectedCondition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    },
    "expected": {
    "thaiContains": [
    "เวียนศีรษะ",
    "หลังอาหารเช้า"
    ],
    "breakfastOccurrences": 1,
    "conditionText": "dizzy"
    }
  },
  {
    "id": "measurement-time-label",
    "finding": "I07",
    "title": "I07 preserves independent breakfast beside a selected qualitative label and live comparison",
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
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "take",
    "display": "Take",
    "semanticClass": "administration",
    "i18n": {
    "th": "รับประทาน"
    }
    },
    "relation": "if",
    "sourceText": "Do not take if SBP is below 90 mmHg after breakfast",
    "span": {
    "start": 0,
    "end": 51
    },
    "args": [
    {
    "role": "condition",
    "text": "SBP is below 90 mmHg after breakfast",
    "relation": "if",
    "i18n": {
    "en": "SBP is below 90 mmHg after breakfast",
    "th": "ความดันโลหิตต่ำ"
    },
    "span": {
    "start": 15,
    "end": 51
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ]
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP is below 90 mmHg after breakfast",
    "condition": {
    "role": "condition",
    "text": "SBP is below 90 mmHg",
    "measurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "i18n": {
    "en": "SBP < 90 mmHg",
    "th": "ความดันโลหิตต่ำ"
    },
    "span": {
    "start": 15,
    "end": 35
    }
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:review624627-note",
    "valueString": "retain this source annotation"
    }
    ],
    "span": {
    "start": 12,
    "end": 51
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    }
    }
    ]
    },
    "expectedMeasurement": {
    "kind": "measurement",
    "name": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "text": "SBP < 90 mmHg"
    },
    "scenario": "measurement-time",
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 42,
    "end": 51
    },
    "sourceId": "condition-breakfast",
    "sourceExtensions": [
    {
    "url": "urn:clinic:625273-timing",
    "valueString": "retain the independent timing daughter"
    }
    ]
    },
    "expected": {
    "thaiContains": [
    "90",
    "mmHg",
    "หลังอาหารเช้า",
    "ความดันโลหิตต่ำ"
    ],
    "breakfastOccurrences": 1,
    "measurementValue": 90,
    "measurementOperation": "lt"
    }
  },
  {
    "id": "prn-onset",
    "finding": "B01",
    "kind": "inline-condition",
    "title": "B01 retains onset PRN wording",
    "scenario": "prn-onset",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "patient develops nausea"
    }
    ]
    },
    "expected": {
    "reasonText": "patient develops nausea",
    "amount": {
    "value": 1,
    "unit": "tab"
    },
    "thaiContains": [
    "ใช้เมื่อเริ่มคลื่นไส้"
    ],
    "audits": {
    "th": false
    }
    }
  },
  {
    "id": "prn-presence",
    "finding": "B01",
    "kind": "inline-condition",
    "title": "B01 retains presence PRN wording",
    "scenario": "prn-onset",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "nausea"
    }
    ]
    },
    "expected": {
    "reasonText": "nausea",
    "amount": {
    "value": 1,
    "unit": "tab"
    },
    "thaiContains": [
    "คลื่นไส้"
    ],
    "audits": {
    "th": false
    }
    }
  },
  {
    "id": "prn-translated-onset",
    "finding": "B01",
    "kind": "inline-condition",
    "title": "B01 retains translated-onset PRN wording",
    "scenario": "prn-onset",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "patient develops nausea",
    "_text": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ผู้ป่วยเริ่มมีอาการคลื่นไส้"
    }
    ]
    }
    ]
    }
    }
    ]
    },
    "expected": {
    "reasonText": "patient develops nausea",
    "amount": {
    "value": 1,
    "unit": "tab"
    },
    "thaiContains": [
    "ผู้ป่วยเริ่มมีอาการคลื่นไส้"
    ],
    "audits": {
    "th": false
    }
    }
  },
  {
    "id": "regional-labels-film",
    "finding": "B03",
    "kind": "inline-condition",
    "title": "B03 ties regional film audit to inherited quantity rendering",
    "scenario": "regional-unit",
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
    "unit": "film"
    }
    }
    ]
    },
    "locales": [
    "en",
    "th",
    "th-TH"
    ],
    "sigLocalization": {
    "locale": "th-TH",
    "doseUnitLabels": {
    "film": {
    "short": "แผ่นฟิล์ม",
    "long": "แผ่นฟิล์ม"
    }
    }
    },
    "expected": {
    "amount": {
    "value": 1,
    "unit": "film"
    },
    "regionalContains": "film",
    "audits": {
    "th-TH": true
    }
    }
  },
  {
    "id": "regional-labels-tablet",
    "finding": "B03",
    "kind": "inline-condition",
    "title": "B03 ties regional tablet audit to inherited quantity rendering",
    "scenario": "regional-unit",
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
    "unit": "tablet"
    }
    }
    ]
    },
    "locales": [
    "en",
    "th",
    "th-TH"
    ],
    "sigLocalization": {
    "locale": "th-TH",
    "doseUnitLabels": {
    "film": {
    "short": "แผ่นฟิล์ม",
    "long": "แผ่นฟิล์ม"
    }
    }
    },
    "expected": {
    "amount": {
    "value": 1,
    "unit": "tablet"
    },
    "regionalContains": "เม็ด",
    "audits": {
    "th-TH": false
    }
    }
  },
  {
    "id": "typed-time-weekday",
    "finding": "B05",
    "title": "B05 audits the selected weekday Time",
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
    },
    {
    "role": "time",
    "text": "Monday",
    "normalized": "mon",
    "relation": "on"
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
    ]
    },
    "scenario": "typed-time",
    "expectedTime": {
    "role": "time",
    "text": "Monday",
    "normalized": "mon",
    "relation": "on"
    },
    "expected": {
    "thaiContains": [
    "วันจันทร์"
    ],
    "audits": {
    "th": false
    }
    }
  },
  {
    "id": "typed-time-clock",
    "finding": "B05",
    "title": "B05 audits the selected clock Time",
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
    },
    {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00"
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
    ]
    },
    "scenario": "typed-time",
    "expectedTime": {
    "role": "time",
    "text": "08:00",
    "normalized": "08:00"
    },
    "expected": {
    "thaiContains": [
    "08:00"
    ],
    "audits": {
    "th": false
    }
    }
  },
  {
    "id": "typed-time-qualified-weekday",
    "finding": "B05",
    "title": "B05 audits the selected qualified-weekday Time",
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
    },
    {
    "role": "time",
    "text": "Monday after morning rounds",
    "normalized": "mon",
    "relation": "on"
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
    ]
    },
    "scenario": "typed-time",
    "expectedTime": {
    "role": "time",
    "text": "Monday after morning rounds",
    "normalized": "mon",
    "relation": "on"
    },
    "expected": {
    "thaiContains": [
    "Monday after morning rounds"
    ],
    "audits": {
    "th": true
    }
    }
  },
  {
    "id": "finding-measured-qualified-time-partial",
    "finding": "I04/I07",
    "kind": "inline-condition",
    "title": "I04 retains the selected measured Time qualifier with only bare-anchor wording",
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
    "sourceText": "Do not drive if dizzy 30 minutes after breakfast with milk",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizzy 30 minutes after breakfast with milk",
    "span": {
    "start": 0,
    "end": 58
    },
    "args": [
    {
    "role": "condition",
    "text": "dizzy 30 minutes after breakfast with milk",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะ30 นาทีหลังอาหารเช้า"
    },
    "span": {
    "start": 16,
    "end": 58
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizzy 30 minutes after breakfast with milk",
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "span": {
    "start": 13,
    "end": 58
    },
    "conditionTiming": {
    "role": "time",
    "text": "30 minutes after breakfast with milk",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "30 minutes after breakfast with milk",
    "th": "30 นาทีหลังอาหารเช้าพร้อมนม"
    },
    "span": {
    "start": 22,
    "end": 58
    },
    "quantity": {
    "value": 30,
    "unit": "min"
    }
    }
    }
    ]
    },
    "completeInline": false,
    "case": "plain",
    "scenario": "finding-qualified-time",
    "expectedCondition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    },
    "expected": {
    "thaiContains": [
    "เวียนศีรษะ",
    "30 นาทีหลังอาหารเช้าพร้อมนม"
    ],
    "breakfastOccurrences": 1,
    "selectedQualifiedTimeOccurrences": 1,
    "conditionText": "dizzy"
    },
    "expectedTime": {
    "role": "time",
    "text": "30 minutes after breakfast with milk",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "30 minutes after breakfast with milk",
    "th": "30 นาทีหลังอาหารเช้าพร้อมนม"
    },
    "span": {
    "start": 22,
    "end": 58
    },
    "quantity": {
    "value": 30,
    "unit": "min"
    }
    }
  },
  {
    "id": "finding-measured-qualified-time-complete",
    "finding": "I04/I07",
    "kind": "inline-condition",
    "title": "I04 retains the selected measured Time qualifier with complete supplied wording",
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
    "sourceText": "Do not drive if dizzy 30 minutes after breakfast with milk",
    "sourceLocale": "en",
    "actions": [
    {
    "force": "warning",
    "polarity": "negate",
    "predicate": {
    "lemma": "drive",
    "display": "Drive",
    "semanticClass": "activity",
    "i18n": {
    "th": "ขับรถ"
    }
    },
    "relation": "if",
    "sourceText": "Do not drive if dizzy 30 minutes after breakfast with milk",
    "span": {
    "start": 0,
    "end": 58
    },
    "args": [
    {
    "role": "condition",
    "text": "dizzy 30 minutes after breakfast with milk",
    "relation": "if",
    "i18n": {
    "th": "เวียนศีรษะ30 นาทีหลังอาหารเช้าพร้อมนม"
    },
    "span": {
    "start": 16,
    "end": 58
    }
    }
    ]
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizzy 30 minutes after breakfast with milk",
    "condition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "span": {
    "start": 13,
    "end": 58
    },
    "conditionTiming": {
    "role": "time",
    "text": "30 minutes after breakfast with milk",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "30 minutes after breakfast with milk",
    "th": "30 นาทีหลังอาหารเช้าพร้อมนม"
    },
    "span": {
    "start": 22,
    "end": 58
    },
    "quantity": {
    "value": 30,
    "unit": "min"
    }
    }
    }
    ]
    },
    "completeInline": false,
    "case": "plain",
    "scenario": "finding-qualified-time",
    "expectedCondition": {
    "role": "condition",
    "text": "dizzy",
    "normalized": "Dizziness",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    },
    "span": {
    "start": 16,
    "end": 21
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:condition-note",
    "valueString": "retain all condition metadata"
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "span": {
    "start": 28,
    "end": 37
    }
    },
    "expected": {
    "thaiContains": [
    "เวียนศีรษะ",
    "30 นาทีหลังอาหารเช้าพร้อมนม"
    ],
    "selectedQualifiedTimeOccurrences": 1,
    "conditionText": "dizzy",
    "breakfastOccurrences": 1
    },
    "expectedTime": {
    "role": "time",
    "text": "30 minutes after breakfast with milk",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "30 minutes after breakfast with milk",
    "th": "30 นาทีหลังอาหารเช้าพร้อมนม"
    },
    "span": {
    "start": 22,
    "end": 58
    },
    "quantity": {
    "value": 30,
    "unit": "min"
    }
    }
  }
] as unknown as Review625815Fixture[];
describe("FULL6258152420 Review complete selected wording", () => {
  for (const fixture of review625815Fixtures) it(fixture.title, () => {
    const savedFixture = structuredClone(fixture);
    const registration = fixture.sigLocalization;
    const previous = registration && review625031.getRegisteredSigLocalizations()
      .find(value => value.locale === registration.locale);
    if (registration) review625031.registerSigLocalization(structuredClone(registration));
    try {
      // The reused view helper consumes only the same r5/graph input fields.
      for (const [formIndex, input] of review625031Views(fixture as Review625031Fixture).entries()) {
        const savedInput = structuredClone(input), course = review625031.importCanonicalCourse(input);
        const savedCourse = structuredClone(course), member = course.stages[0].administrations[0];
        const projected = review625031.projectCanonicalCourse(course);
        const quantity = fixture.r5.doseAndRate![0].doseQuantity!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: quantity.value, unit: quantity.unit });
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"]
        });
        const en = review625031.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = review625031.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        for (const wording of fixture.expected.thaiContains ?? []) expect(th).toContain(wording);
        if (fixture.expected.breakfastOccurrences !== undefined)
          expect(th.match(/อาหารเช้า/gu)).toHaveLength(fixture.expected.breakfastOccurrences);
        if (fixture.expected.selectedQualifiedTimeOccurrences !== undefined)
          expect(th.split("30 นาทีหลังอาหารเช้าพร้อมนม").length - 1)
            .toBe(fixture.expected.selectedQualifiedTimeOccurrences);
        for (const [locale, expected] of Object.entries(fixture.expected.audits ?? {}))
          expect(review625031.hasUntranslatedText(input, locale)).toBe(expected);
        if (fixture.graph) {
          const graph = member.syntax!.instructionGraph!;
          expect(graph.sourceText).toBe(fixture.graph.sourceText);
          expect(graph.actions[0].predicate.lemma).toBe(fixture.graph.actions[0].predicate.lemma);
          const expectedRelation = fixture.graph.relations?.[0];
          if (expectedRelation) {
            const relation = graph.relations![0], condition = relation.condition!;
            expect("operator" in condition).toBe(false);
            if ("operator" in condition) throw new Error("Expected the selected complete condition leaf");
            expect(condition).toMatchObject(expectedRelation.condition!);
            expect(relation.conditionTiming).toMatchObject(expectedRelation.conditionTiming!);
            expect(graph.actions[0].args[0]).toMatchObject(fixture.graph.actions[0].args[0]);
            if (fixture.expectedMeasurement) {
              expect(condition.measurement).toStrictEqual(fixture.expectedMeasurement);
              expect(th.match(/90/gu)).toHaveLength(1);
              expect(th).toContain("<");
              expect(en).toContain("90");
              expect(en).toContain("mmHg");
            }
            expect(en).toContain("after breakfast");
          }
          if (fixture.scenario === "typed-time") {
            const time = graph.actions[0].args.find(argument => argument.role === "time");
            expect(time).toMatchObject(fixture.expectedTime!);
            if (fixture.id === "typed-time-clock") {
              expect(time?.relation).toBeUndefined();
              expect(th).toContain("โทรคลินิก เวลา 08:00.");
              expect(th).not.toContain("at08:00");
            }
          }
        }
        if (fixture.scenario === "prn-onset") {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reasons?.[0].text).toBe(fixture.expected.reasonText);
          expect(projected.fhir[0].asNeededFor).toStrictEqual(fixture.r5.asNeededFor);
          expect(en).toContain(fixture.expected.reasonText!);
        }
        if (registration) {
          const regional = review625031.formatSig(input, "long",
            { locale: registration.locale, realizationMode: "normalized" });
          expect(regional).toContain(fixture.expected.regionalContains!);
          expect(review625031.resolveSigLocalization(registration.locale)?.doseUnitLabels)
            .toStrictEqual(registration.doseUnitLabels);
        }
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2 };
        const savedQuery = structuredClone(query);
        const due = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
        expect(review625031.nextDueDoses(input, query)).toStrictEqual(due);
        expect(review625031.nextDueDosesDetailed(input, query).map(value => value.time)).toStrictEqual(due);
        const unit = fixture.id === "regional-labels-film" ? "film" : "tab";
        const expectedSupply = fixture.scenario === "prn-onset"
          ? { totalUnits: 2, unit, quantityKind: "maximum",
              explanation: "Maximum possible supply: PRN doses may be used less frequently than the available opportunities." }
          : formIndex === 1 ? { totalUnits: 2, unit } : { totalUnits: 2, unit, quantityKind: "scheduled" };
        const supplyOptions = { dosage: input, ...query, durationValue: 2, durationUnit: "d" };
        const savedSupplyOptions = structuredClone(supplyOptions);
        expect(review625031.calculateTotalUnits(supplyOptions)).toStrictEqual(expectedSupply);
        expect(supplyOptions).toStrictEqual(savedSupplyOptions);
        expect(query).toStrictEqual(savedQuery);
        expect(input).toStrictEqual(savedInput);
        expect(course).toStrictEqual(savedCourse);
      }
      expect(fixture).toStrictEqual(savedFixture);
    } finally {
      if (previous) review625031.registerSigLocalization(previous);
    }
  });
});


describe("Main32172 selected shared prohibition wording", () => {
  it("retains both complete warnings for a shared negative OR", () => {
    // These are the three complete admitted Main inputs; no parser or reduced
    // graph fixture supplies the selected shared-polarity and OR facts here.
    const samples: Array<{ form: string; input: Parameters<typeof importCanonicalCourse>[0] }> =
      JSON.parse("[{\"form\":\"canonical-course\",\"input\":{\"kind\":\"course\",\"instruction\":\"Take 1 tablet daily. Do not shake or drink alcohol\",\"stages\":[{\"administrations\":[{\"kind\":\"administration\",\"syntax\":{\"kind\":\"administration\",\"rawText\":\"Take 1 tablet daily. Do not shake or drink alcohol\",\"raw\":{\"start\":0,\"end\":50,\"text\":\"Take 1 tablet daily. Do not shake or drink alcohol\"},\"schedule\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"evidence\":[{\"rule\":\"hpsg.lex.schedule.wordFrequency\",\"spans\":[{\"start\":14,\"end\":19,\"text\":\"daily\"}],\"scheduleFields\":[\"frequency\",\"period\",\"periodUnit\"]}]},\"leftovers\":[],\"evidence\":[{\"rule\":\"hpsg.lex.method\",\"spans\":[{\"start\":0,\"end\":4,\"text\":\"Take\"}],\"lexicalCategory\":\"method\"},{\"rule\":\"hpsg.lex.dose.numeric\",\"spans\":[{\"start\":5,\"end\":13,\"text\":\"1 tablet\"}],\"lexicalCategory\":\"dose\"},{\"rule\":\"hpsg.phrase.unify-adjacent\",\"spans\":[{\"start\":0,\"end\":13,\"text\":\"Take 1 tablet\"}]},{\"rule\":\"hpsg.lex.schedule.wordFrequency\",\"spans\":[{\"start\":14,\"end\":19,\"text\":\"daily\"}],\"scheduleFields\":[\"frequency\",\"period\",\"periodUnit\"]},{\"rule\":\"hpsg.phrase.unify-adjacent\",\"spans\":[{\"start\":0,\"end\":19,\"text\":\"Take 1 tablet daily\"}]},{\"rule\":\"hpsg.lex.connector\",\"spans\":[{\"start\":19,\"end\":20,\"text\":\".\"}],\"lexicalCategory\":\"connector\"},{\"rule\":\"hpsg.lex.patientInstruction.procedure\",\"spans\":[{\"start\":21,\"end\":33,\"text\":\"Do not shake\"}]},{\"rule\":\"hpsg.cx.regimen.trailing-shared-negative-instruction\",\"spans\":[{\"start\":19,\"end\":33,\"text\":\". Do not shake\"}]},{\"rule\":\"hpsg.utterance.selected-scope\",\"spans\":[{\"start\":0,\"end\":33,\"text\":\"Take 1 tablet daily. Do not shake\"}]},{\"rule\":\"hpsg.lex.connector\",\"spans\":[{\"start\":34,\"end\":36,\"text\":\"or\",\"coordination\":\"disjunction\"}],\"lexicalCategory\":\"connector\"},{\"rule\":\"hpsg.lex.action.directiveComplement\",\"spans\":[{\"start\":37,\"end\":50,\"text\":\"drink alcohol\"}]},{\"rule\":\"hpsg.phrase.unify-adjacent\",\"spans\":[{\"start\":34,\"end\":50,\"text\":\"or drink alcohol\"}]},{\"rule\":\"hpsg.utterance.shared-adjunct\",\"spans\":[{\"start\":0,\"end\":50,\"text\":\"Take 1 tablet daily. Do not shake or drink alcohol\"}]}],\"confidence\":1,\"method\":{\"text\":\"Take\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"รับประทาน\"}]}]},\"coding\":{\"code\":\"738990001\",\"display\":\"Administer\",\"system\":\"http://snomed.info/sct\"}},\"route\":{\"code\":\"26643006\",\"text\":\"by mouth\"},\"additionalInstructions\":[{\"text\":\"Do not shake\",\"i18n\":{\"th\":\"ห้ามเขย่า\"},\"coding\":{\"system\":\"http://terminology.hl7.org/CodeSystem/v3-EntityHandling\",\"code\":\"PSA\",\"display\":\"do not shake\",\"i18n\":{\"th\":\"ห้ามเขย่า\"}},\"frames\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"shake\",\"semanticClass\":\"prepare\",\"display\":\"Shake\",\"i18n\":{\"th\":\"เขย่า\"},\"realizer\":\"container-activity\",\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"i18n\":{\"th\":\"เขย่า\"}},{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}]},\"args\":[],\"span\":{\"start\":21,\"end\":33},\"sourceText\":\"Do not shake\",\"sequenceIndex\":0,\"authoredOccurrenceId\":\"21:33:shake\"}],\"attachment\":\"independent\",\"evidence\":[{\"rule\":\"hpsg.cx.action-directive\",\"lexicalCategory\":\"instruction\",\"spans\":[{\"start\":21,\"end\":50,\"text\":\"Do not shake or drink alcohol\"}]}]},{\"text\":\"Avoid alcoholic drinks\",\"i18n\":{\"th\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"},\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"419822006\",\"display\":\"Warning. Avoid alcoholic drink (qualifier value)\",\"i18n\":{\"th\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"}},\"frames\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drink\",\"semanticClass\":\"ingest\",\"display\":\"Drink\",\"i18n\":{\"th\":\"ดื่ม\"},\"realizerConfig\":{\"locales\":{\"th\":{\"implicitMedicationObject\":true}}},\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"i18n\":{\"th\":\"ดื่ม\"}},{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}]},\"args\":[{\"role\":\"substance\",\"text\":\"alcohol\",\"normalized\":\"alcohol\",\"conceptId\":\"alcohol\",\"coding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"i18n\":{\"th\":\"แอลกอฮอล์\"}},\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"i18n\":{\"th\":\"แอลกอฮอล์\"}}],\"i18n\":{\"en\":\"alcohol\",\"th\":\"แอลกอฮอล์\"},\"span\":{\"start\":43,\"end\":50}}],\"span\":{\"start\":37,\"end\":50},\"sourceText\":\"drink alcohol\",\"sequenceIndex\":0,\"polaritySource\":\"shared\",\"authoredOccurrenceId\":\"37:50:drink\"}],\"attachment\":\"independent\",\"evidence\":[{\"rule\":\"hpsg.cx.action-directive\",\"lexicalCategory\":\"instruction\",\"spans\":[{\"start\":21,\"end\":50,\"text\":\"Do not shake or drink alcohol\"}]}]}],\"dose\":{\"value\":1,\"unit\":\"tab\"},\"clinicalAdjuncts\":{\"evidence\":[]},\"span\":{\"start\":0,\"end\":50},\"instructionGraph\":{\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"shake\",\"semanticClass\":\"prepare\",\"display\":\"Shake\",\"i18n\":{\"th\":\"เขย่า\"},\"realizer\":\"container-activity\",\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"i18n\":{\"th\":\"เขย่า\"}},{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}]},\"args\":[],\"span\":{\"start\":21,\"end\":33},\"sourceText\":\"Do not shake\",\"sequenceIndex\":0,\"authoredOccurrenceId\":\"21:33:shake\"},{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drink\",\"semanticClass\":\"ingest\",\"display\":\"Drink\",\"i18n\":{\"th\":\"ดื่ม\"},\"realizerConfig\":{\"locales\":{\"th\":{\"implicitMedicationObject\":true}}},\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"i18n\":{\"th\":\"ดื่ม\"}},{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}]},\"args\":[{\"role\":\"substance\",\"text\":\"alcohol\",\"normalized\":\"alcohol\",\"conceptId\":\"alcohol\",\"coding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"i18n\":{\"th\":\"แอลกอฮอล์\"}},\"codings\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"i18n\":{\"th\":\"แอลกอฮอล์\"}}],\"i18n\":{\"en\":\"alcohol\",\"th\":\"แอลกอฮอล์\"},\"span\":{\"start\":43,\"end\":50}}],\"span\":{\"start\":37,\"end\":50},\"sourceText\":\"drink alcohol\",\"sequenceIndex\":1,\"polaritySource\":\"shared\",\"authoredOccurrenceId\":\"37:50:drink\"}],\"primaryAdministrationSpan\":{\"start\":0,\"end\":4},\"connectorSpans\":[{\"start\":34,\"end\":36,\"text\":\"or\",\"coordination\":\"disjunction\"}],\"sourceText\":\"Take 1 tablet daily. Do not shake or drink alcohol\",\"sourceLocale\":\"en\",\"coverage\":{\"understoodCharacters\":25,\"opaqueCharacters\":0,\"ratio\":1,\"complete\":true},\"primaryOwnership\":{}}},\"text\":\"Take 1 tablet orally once daily. Do not shake or avoid alcoholic drinks.\",\"additionalInstructions\":[{\"text\":\"Do not shake\",\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/v3-EntityHandling\",\"code\":\"PSA\",\"display\":\"do not shake\",\"i18n\":{\"th\":\"ห้ามเขย่า\"}}]},{\"text\":\"Avoid alcoholic drinks\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"419822006\",\"display\":\"Warning. Avoid alcoholic drink (qualifier value)\",\"i18n\":{\"th\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"}}]}],\"amounts\":[{\"quantity\":{\"value\":1,\"unit\":\"tab\"}}],\"schedule\":{\"recurrence\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\"}},\"route\":{\"text\":\"by mouth\",\"coding\":[{\"code\":\"26643006\"}]},\"method\":{\"text\":\"Take\",\"coding\":[{\"code\":\"738990001\",\"display\":\"Administer\",\"system\":\"http://snomed.info/sct\"}]}}]}],\"provenance\":{\"format\":\"syntax\",\"data\":{},\"sourceTextAgreed\":true}}},{\"form\":\"fresh-r5\",\"input\":[{\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"sourceText\",\"valueString\":\"Take 1 tablet daily. Do not shake or drink alcohol\"},{\"url\":\"sourceLocale\",\"valueCode\":\"en\"},{\"url\":\"primaryAdministrationStart\",\"valueInteger\":0},{\"url\":\"primaryAdministrationEnd\",\"valueInteger\":4},{\"url\":\"primaryOwnership\",\"extension\":[{\"url\":\"resolved\",\"valueBoolean\":true}]},{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"21:33:shake\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"predicateLemma\",\"valueString\":\"shake\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Shake\"},{\"url\":\"semanticClass\",\"valueString\":\"prepare\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"เขย่า\"}]},{\"url\":\"predicateRealizer\",\"valueCode\":\"container-activity\"},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"เขย่า\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}},{\"url\":\"spanStart\",\"valueInteger\":21},{\"url\":\"spanEnd\",\"valueInteger\":33},{\"url\":\"sourceText\",\"valueString\":\"Do not shake\"}]},{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":1},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"37:50:drink\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"polaritySource\",\"valueCode\":\"shared\"},{\"url\":\"predicateLemma\",\"valueString\":\"drink\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Drink\"},{\"url\":\"semanticClass\",\"valueString\":\"ingest\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"ดื่ม\"}]},{\"url\":\"predicateRealizerLocale\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"implicitMedicationObject\",\"valueBoolean\":true}]},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ดื่ม\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}},{\"url\":\"spanStart\",\"valueInteger\":37},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"sourceText\",\"valueString\":\"drink alcohol\"},{\"url\":\"argument\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"substance\"},{\"url\":\"text\",\"valueString\":\"alcohol\"},{\"url\":\"normalized\",\"valueString\":\"alcohol\"},{\"url\":\"conceptId\",\"valueString\":\"alcohol\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"argumentCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"spanStart\",\"valueInteger\":43},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"en\"},{\"url\":\"text\",\"valueString\":\"alcohol\"}]},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"แอลกอฮอล์\"}]}]}]},{\"url\":\"coverage\",\"extension\":[{\"url\":\"understoodCharacters\",\"valueInteger\":25},{\"url\":\"opaqueCharacters\",\"valueInteger\":0},{\"url\":\"ratio\",\"valueDecimal\":1},{\"url\":\"complete\",\"valueBoolean\":true}]},{\"url\":\"connector\",\"extension\":[{\"url\":\"start\",\"valueInteger\":34},{\"url\":\"end\",\"valueInteger\":36},{\"url\":\"text\",\"valueString\":\"or\"},{\"url\":\"coordination\",\"valueCode\":\"disjunction\"}]}]},{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-rendered-instruction\",\"extension\":[{\"url\":\"instruction\",\"valueString\":\"Take 1 tablet daily. Do not shake or drink alcohol\"},{\"url\":\"row\",\"extension\":[{\"url\":\"projectionFingerprint\",\"valueString\":\"clinical-v2:e697251239d73f54\"},{\"url\":\"textFingerprint\",\"valueString\":\"f8f48860162b86e6\"},{\"url\":\"sourceAgreement\",\"valueBoolean\":true},{\"url\":\"sourceHasStructuredClocks\",\"valueBoolean\":false},{\"url\":\"sourceHasStructuredEvents\",\"valueBoolean\":false},{\"url\":\"sourceHasStructuredSite\",\"valueBoolean\":false}]}]}],\"route\":{\"text\":\"by mouth\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"26643006\",\"display\":\"Oral route\"}]},\"method\":{\"text\":\"Take\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"รับประทาน\"}]}]},\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"738990001\",\"display\":\"Administer\"}]},\"additionalInstruction\":[{\"text\":\"Do not shake\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามเขย่า\"}]}]},\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/v3-EntityHandling\",\"code\":\"PSA\",\"display\":\"do not shake\"}],\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"21:33:shake\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"predicateLemma\",\"valueString\":\"shake\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Shake\"},{\"url\":\"semanticClass\",\"valueString\":\"prepare\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"เขย่า\"}]},{\"url\":\"predicateRealizer\",\"valueCode\":\"container-activity\"},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"เขย่า\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}},{\"url\":\"spanStart\",\"valueInteger\":21},{\"url\":\"spanEnd\",\"valueInteger\":33},{\"url\":\"sourceText\",\"valueString\":\"Do not shake\"}]},{\"url\":\"attachment\",\"valueCode\":\"independent\"}]}]},{\"text\":\"Avoid alcoholic drinks\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"}]}]},\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"419822006\",\"display\":\"Warning. Avoid alcoholic drink (qualifier value)\"}],\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"37:50:drink\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"polaritySource\",\"valueCode\":\"shared\"},{\"url\":\"predicateLemma\",\"valueString\":\"drink\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Drink\"},{\"url\":\"semanticClass\",\"valueString\":\"ingest\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"ดื่ม\"}]},{\"url\":\"predicateRealizerLocale\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"implicitMedicationObject\",\"valueBoolean\":true}]},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ดื่ม\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}},{\"url\":\"spanStart\",\"valueInteger\":37},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"sourceText\",\"valueString\":\"drink alcohol\"},{\"url\":\"argument\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"substance\"},{\"url\":\"text\",\"valueString\":\"alcohol\"},{\"url\":\"normalized\",\"valueString\":\"alcohol\"},{\"url\":\"conceptId\",\"valueString\":\"alcohol\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"argumentCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"spanStart\",\"valueInteger\":43},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"en\"},{\"url\":\"text\",\"valueString\":\"alcohol\"}]},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"แอลกอฮอล์\"}]}]}]},{\"url\":\"attachment\",\"valueCode\":\"independent\"}]}]}],\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\"}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"text\":\"Take 1 tablet orally once daily. Do not shake or avoid alcoholic drinks.\"}]},{\"form\":\"fresh-r6\",\"input\":{\"step\":[{\"component\":[{\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"sourceText\",\"valueString\":\"Take 1 tablet daily. Do not shake or drink alcohol\"},{\"url\":\"sourceLocale\",\"valueCode\":\"en\"},{\"url\":\"primaryAdministrationStart\",\"valueInteger\":0},{\"url\":\"primaryAdministrationEnd\",\"valueInteger\":4},{\"url\":\"primaryOwnership\",\"extension\":[{\"url\":\"resolved\",\"valueBoolean\":true}]},{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"21:33:shake\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"predicateLemma\",\"valueString\":\"shake\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Shake\"},{\"url\":\"semanticClass\",\"valueString\":\"prepare\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"เขย่า\"}]},{\"url\":\"predicateRealizer\",\"valueCode\":\"container-activity\"},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"เขย่า\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}},{\"url\":\"spanStart\",\"valueInteger\":21},{\"url\":\"spanEnd\",\"valueInteger\":33},{\"url\":\"sourceText\",\"valueString\":\"Do not shake\"}]},{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":1},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"37:50:drink\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"polaritySource\",\"valueCode\":\"shared\"},{\"url\":\"predicateLemma\",\"valueString\":\"drink\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Drink\"},{\"url\":\"semanticClass\",\"valueString\":\"ingest\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"ดื่ม\"}]},{\"url\":\"predicateRealizerLocale\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"implicitMedicationObject\",\"valueBoolean\":true}]},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ดื่ม\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}},{\"url\":\"spanStart\",\"valueInteger\":37},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"sourceText\",\"valueString\":\"drink alcohol\"},{\"url\":\"argument\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"substance\"},{\"url\":\"text\",\"valueString\":\"alcohol\"},{\"url\":\"normalized\",\"valueString\":\"alcohol\"},{\"url\":\"conceptId\",\"valueString\":\"alcohol\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"argumentCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"spanStart\",\"valueInteger\":43},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"en\"},{\"url\":\"text\",\"valueString\":\"alcohol\"}]},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"แอลกอฮอล์\"}]}]}]},{\"url\":\"coverage\",\"extension\":[{\"url\":\"understoodCharacters\",\"valueInteger\":25},{\"url\":\"opaqueCharacters\",\"valueInteger\":0},{\"url\":\"ratio\",\"valueDecimal\":1},{\"url\":\"complete\",\"valueBoolean\":true}]},{\"url\":\"connector\",\"extension\":[{\"url\":\"start\",\"valueInteger\":34},{\"url\":\"end\",\"valueInteger\":36},{\"url\":\"text\",\"valueString\":\"or\"},{\"url\":\"coordination\",\"valueCode\":\"disjunction\"}]}]},{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-rendered-instruction\",\"extension\":[{\"url\":\"sourceAgreement\",\"valueBoolean\":false},{\"url\":\"sourceTextAgreed\",\"valueBoolean\":true},{\"url\":\"textFingerprint\",\"valueString\":\"f8f48860162b86e6\"},{\"url\":\"sourceHasStructuredClocks\",\"valueBoolean\":false},{\"url\":\"sourceHasStructuredEvents\",\"valueBoolean\":false},{\"url\":\"sourceHasStructuredSite\",\"valueBoolean\":false}]}],\"route\":{\"text\":\"by mouth\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"26643006\",\"display\":\"Oral route\"}]},\"method\":{\"text\":\"Take\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"รับประทาน\"}]}]},\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"738990001\",\"display\":\"Administer\"}]},\"additionalInstruction\":[{\"text\":\"Do not shake\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามเขย่า\"}]}]},\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/v3-EntityHandling\",\"code\":\"PSA\",\"display\":\"do not shake\",\"i18n\":{\"th\":\"ห้ามเขย่า\"}}],\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"21:33:shake\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"predicateLemma\",\"valueString\":\"shake\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Shake\"},{\"url\":\"semanticClass\",\"valueString\":\"prepare\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"เขย่า\"}]},{\"url\":\"predicateRealizer\",\"valueCode\":\"container-activity\"},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"shake\",\"display\":\"Shake\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"เขย่า\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl\",\"code\":\"C64646\",\"display\":\"Shake\"}},{\"url\":\"spanStart\",\"valueInteger\":21},{\"url\":\"spanEnd\",\"valueInteger\":33},{\"url\":\"sourceText\",\"valueString\":\"Do not shake\"}]},{\"url\":\"attachment\",\"valueCode\":\"independent\"}]}]},{\"text\":\"Avoid alcoholic drinks\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"}]}]},\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"419822006\",\"display\":\"Warning. Avoid alcoholic drink (qualifier value)\",\"i18n\":{\"th\":\"หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์\"}}],\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph\",\"extension\":[{\"url\":\"action\",\"extension\":[{\"url\":\"sequenceIndex\",\"valueInteger\":0},{\"url\":\"authoredOccurrenceId\",\"valueString\":\"37:50:drink\"},{\"url\":\"force\",\"valueCode\":\"warning\"},{\"url\":\"polarity\",\"valueCode\":\"negate\"},{\"url\":\"polaritySource\",\"valueCode\":\"shared\"},{\"url\":\"predicateLemma\",\"valueString\":\"drink\"},{\"url\":\"predicateDisplay\",\"valueString\":\"Drink\"},{\"url\":\"semanticClass\",\"valueString\":\"ingest\"},{\"url\":\"predicateTranslation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"ดื่ม\"}]},{\"url\":\"predicateRealizerLocale\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"implicitMedicationObject\",\"valueBoolean\":true}]},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-action\",\"code\":\"drink\",\"display\":\"Drink\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ดื่ม\"}]}]}}},{\"url\":\"predicateCoding\",\"valueCoding\":{\"system\":\"https://www.nlm.nih.gov/mesh\",\"code\":\"D004326\",\"display\":\"Drinking\"}},{\"url\":\"spanStart\",\"valueInteger\":37},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"sourceText\",\"valueString\":\"drink alcohol\"},{\"url\":\"argument\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"substance\"},{\"url\":\"text\",\"valueString\":\"alcohol\"},{\"url\":\"normalized\",\"valueString\":\"alcohol\"},{\"url\":\"conceptId\",\"valueString\":\"alcohol\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"argumentCoding\",\"valueCoding\":{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"alcohol\",\"display\":\"alcohol\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"แอลกอฮอล์\"}]}]}}},{\"url\":\"spanStart\",\"valueInteger\":43},{\"url\":\"spanEnd\",\"valueInteger\":50},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"en\"},{\"url\":\"text\",\"valueString\":\"alcohol\"}]},{\"url\":\"translation\",\"extension\":[{\"url\":\"locale\",\"valueCode\":\"th\"},{\"url\":\"text\",\"valueString\":\"แอลกอฮอล์\"}]}]}]},{\"url\":\"attachment\",\"valueCode\":\"independent\"}]}]}],\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\"}},\"text\":\"Take 1 tablet orally once daily. Do not shake or avoid alcoholic drinks.\",\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}]}]}],\"renderedInstruction\":\"Take 1 tablet daily. Do not shake or drink alcohol\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-rendered-instruction\",\"extension\":[{\"url\":\"sourceAgreement\",\"valueBoolean\":false},{\"url\":\"sourceTextAgreed\",\"valueBoolean\":true},{\"url\":\"textFingerprint\",\"valueString\":\"3b9ab2386317ef95\"}]}]}}]");
    const savedSamples = structuredClone(samples);
    const source = "Take 1 tablet daily. Do not shake or drink alcohol";
    for (const { input } of samples) {
      const savedInput = structuredClone(input), inputJson = JSON.stringify(input);
      const course = importCanonicalCourse(input), savedCourse = structuredClone(course);
      const member = course.stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!;
      expect(course.instruction).toBe(source);
      expect(graph.sourceText).toBe(source);
      expect(graph.actions.map(action => [action.predicate.lemma, action.force,
        action.polarity, action.polaritySource, action.sourceText, action.span.start, action.span.end]))
        .toStrictEqual([
          ["shake", AdviceForce.Warning, AdvicePolarity.Negate, undefined, "Do not shake", 21, 33],
          ["drink", AdviceForce.Warning, AdvicePolarity.Negate, "shared", "drink alcohol", 37, 50]
        ]);
      expect(graph.connectorSpans?.map(span => [span.start, span.end, span.text, span.coordination]))
        .toStrictEqual([[34, 36, "or", "disjunction"]]);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        for (const code of ["PSA", "419822006"]) {
          expect(row.additionalInstruction?.filter(instruction =>
            instruction.coding?.some(coding => coding.code === code))).toHaveLength(1);
        }
        const wireGraph = row.extension?.find(extension =>
          extension.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph");
        const connectors = wireGraph?.extension?.filter(extension => extension.url === "connector");
        expect(connectors).toHaveLength(1);
        expect(connectors?.[0].extension).toEqual(expect.arrayContaining([
          { url: "start", valueInteger: 34 }, { url: "end", valueInteger: 36 },
          { url: "text", valueString: "or" }, { url: "coordination", valueCode: "disjunction" }
        ]));
      }
      const enOptions = { locale: "en", realizationMode: "normalized" } as const;
      const thOptions = { locale: "th", realizationMode: "normalized" } as const;
      const savedOptions = structuredClone([enOptions, thOptions]);
      expect(formatSig(input, "long", enOptions))
        .toBe("Take 1 tablet orally once daily. Do not shake; avoid alcoholic drinks.");
      expect(formatSig(input, "long", thOptions))
        .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามเขย่า; หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์.");

      const base = getInstructionActionLocaleAdapter("en");
      const calls: Array<{ text: string; understood: boolean; arity: number; receiver: unknown }> = [];
      const returned = "Clinic: avoid alcohol EXACT";
      registerInstructionActionLocaleAdapter({ ...base, continuationText(text, understood) {
        calls.push({ text, understood, arity: arguments.length, receiver: this });
        return returned;
      } });
      const registered = getInstructionActionLocaleAdapter("en");
      try {
        expect(formatSig(input, "long", enOptions))
          .toBe("Take 1 tablet orally once daily. Do not shake; " + returned + ".");
        expect(calls).toHaveLength(1);
        expect(calls[0].text).toBe("Avoid alcoholic drinks");
        expect(calls[0].understood).toBe(true);
        expect(calls[0].arity).toBe(2);
        expect(calls[0].receiver).toBe(registered);
      } finally {
        registerInstructionActionLocaleAdapter(base);
      }
      expect([enOptions, thOptions]).toStrictEqual(savedOptions);
      expect(input).toStrictEqual(savedInput);
      expect(JSON.stringify(input)).toBe(inputJson);
      expect(course).toStrictEqual(savedCourse);
    }
    expect(samples).toStrictEqual(savedSamples);
  });
});

describe("FULL6258152420 measured Time numeric boundaries", () => {
  it("keeps a selected measured Time separate from a larger number or embedded word", async () => {
    const { conditionWordingCoversTime } = await import("../src/instruction-action-locale-adapter");
    const fixture = review625815Fixtures.find(value =>
      value.id === "finding-measured-qualified-time-complete")!;
    const selected = structuredClone(fixture.graph!.relations![0].conditionTiming!);
    const before = structuredClone(selected);
    for (const wording of [
      "เวียนศีรษะ130 นาทีหลังอาหารเช้าพร้อมนม",
      "เวียนศีรษะ0.30 นาทีหลังอาหารเช้าพร้อมนม",
      "เวียนศีรษะx30 นาทีหลังอาหารเช้าพร้อมนม"
    ]) expect(conditionWordingCoversTime(wording, selected, "th")).toBe(false);
    expect(selected).toStrictEqual(before);
  });
});


// FULL626347 keeps the selected wording and its independent live meanings.
import {
  buildInstructionGraphExtension as n6ReviewBuildGraph,
  importCanonicalCourse as n6ReviewImportCourse,
  projectCanonicalCourse as n6ReviewProjectCourse,
  toFhirR5Dosages as n6ReviewToR5,
  formatSig as n6ReviewFormat,
  hasUntranslatedText as n6ReviewUntranslated,
  nextDueDoses as n6ReviewDue,
  calculateTotalUnits as n6ReviewTotal,
  type FhirDosage as N6ReviewR5,
  type FhirR6DosageInstruction as N6ReviewR6,
  type CanonicalInstructionGraph as N6ReviewGraph,
  type AdviceArgument as N6ReviewArgument,
  AdviceArgumentRole as N6ReviewArgumentRole
} from "../src";

type N6ReviewFixture = {
  id: string; finding: string; kind: string; scenario: string;
  r5?: N6ReviewR5; r6?: N6ReviewR6; graph?: N6ReviewGraph;
  expectedTime?: N6ReviewArgument; expectedTiming?: N6ReviewArgument;
  expectedMeasurement?: Record<string, unknown>;
  expected: {
    targetLocale?: string; minutes?: number; relation?: string; clock?: string;
    completeSuppliedWording?: string | null; retainedQualifier?: string | null;
    conditionBody?: string; qualifier?: string; valueOccurrences?: number;
    observation?: string; operation?: string; value?: number; unit?: string;
    reasonText?: string; thaiContains?: string; thaiAudit?: boolean;
    retainedEnglish?: string; englishBreakfastOccurrences?: number;
    wholeInstruction?: unknown; clinical: string;
  };
};
const n6ReviewFixtures = [
  {
    "id": "I03-slash-duration-label",
    "finding": "I03",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "1/2 hour",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "1/2 hour"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "1/2 hour",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "1/2 hour"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 30,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I03-decimal-duration-control",
    "finding": "I03",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "0.5 hour",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "0.5 hour"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "0.5 hour",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "0.5 hour"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 30,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I03-complete-fraction-control",
    "finding": "I03",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "1/2 hour before 08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "1/2 hour before 08:00"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "1/2 hour before 08:00",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 30,
    "unit": "min"
    },
    "i18n": {
    "en": "1/2 hour before 08:00"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 30,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": "1/2 hour before 08:00",
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I04-thai-clock-dot",
    "finding": "I04",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "ก่อน 8 น.",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "ก่อน 8 น."
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "ก่อน 8 น.",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "ก่อน 8 น."
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "th",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I04-thai-clock-word-control",
    "finding": "I04",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "ก่อน 8 นาฬิกา",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "ก่อน 8 นาฬิกา"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "ก่อน 8 นาฬิกา",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "ก่อน 8 นาฬิกา"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "th",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I04-thai-complete-control",
    "finding": "I04",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "15 นาทีก่อน 8 น.",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "15 นาทีก่อน 8 น."
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "15 นาทีก่อน 8 น.",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "th": "15 นาทีก่อน 8 น."
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "th",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": "15 นาทีก่อน 8 น.",
    "retainedQualifier": null,
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I05-parenthesized-day-qualifier",
    "finding": "I05",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "before 08:00 (on dialysis days)",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00 (on dialysis days)"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "before 08:00 (on dialysis days)",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00 (on dialysis days)"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": "(on dialysis days)",
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I05-plain-day-qualifier-control",
    "finding": "I05",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "before 08:00 on dialysis days",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00 on dialysis days"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "before 08:00 on dialysis days",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "before 08:00 on dialysis days"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": null,
    "retainedQualifier": "on dialysis days",
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I05-complete-parenthesized-control",
    "finding": "I05",
    "kind": "inline-condition",
    "scenario": "measured-time-label",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    },
    {
    "role": "time",
    "text": "15 minutes before 08:00 (on dialysis days)",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "15 minutes before 08:00 (on dialysis days)"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "span": {
    "start": 0,
    "end": 0
    },
    "sourceText": ""
    }
    ]
    },
    "expectedTime": {
    "role": "time",
    "text": "15 minutes before 08:00 (on dialysis days)",
    "normalized": "08:00",
    "relation": "before",
    "quantity": {
    "value": 15,
    "unit": "min"
    },
    "i18n": {
    "en": "15 minutes before 08:00 (on dialysis days)"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "targetLocale": "en",
    "minutes": 15,
    "relation": "before",
    "clock": "08:00",
    "completeSuppliedWording": "15 minutes before 08:00 (on dialysis days)",
    "retainedQualifier": "(on dialysis days)",
    "clinical": "The Call is before 08:00 by the selected number of minutes; any authored day qualifier remains. The tablet schedule remains independent."
    }
  },
  {
    "id": "I07-qualified-qualitative-condition",
    "finding": "I07",
    "kind": "inline-condition",
    "scenario": "qualified-measurement",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "sourceText": ""
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if your blood pressure is low while standing",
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
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "text": "SBP < 90 mmHg"
    },
    "expected": {
    "conditionBody": "your blood pressure is low while standing",
    "qualifier": "while standing",
    "observation": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "valueOccurrences": 1,
    "clinical": "The full relation wording and independently supplied SBP < 90 mmHg both belong to the conditional Call. A complete existing comparison is represented once."
    }
  },
  {
    "id": "I07-qualified-comparison-control",
    "finding": "I07",
    "kind": "inline-condition",
    "scenario": "qualified-measurement",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "sourceText": ""
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if SBP < 90 mmHg while standing",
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
    "text": "SBP < 90 mmHg"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "text": "SBP < 90 mmHg"
    },
    "expected": {
    "conditionBody": "SBP < 90 mmHg while standing",
    "qualifier": "while standing",
    "observation": "sbp",
    "operation": "lt",
    "value": 90,
    "unit": "mmHg",
    "valueOccurrences": 1,
    "clinical": "The full relation wording and independently supplied SBP < 90 mmHg both belong to the conditional Call. A complete existing comparison is represented once."
    }
  },
  {
    "id": "B06-presence",
    "finding": "B06",
    "kind": "inline-condition",
    "scenario": "prn-presence",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "you have a headache"
    }
    ]
    },
    "expected": {
    "reasonText": "you have a headache",
    "thaiContains": "ปวดศีรษะ",
    "thaiAudit": false,
    "clinical": "Only the complete registered presence phrase may use the stock headache translation; onset remains authored unless the whole onset translation is supplied."
    }
  },
  {
    "id": "B06-onset",
    "finding": "B06",
    "kind": "inline-condition",
    "scenario": "prn-presence",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "you develop a headache"
    }
    ]
    },
    "expected": {
    "reasonText": "you develop a headache",
    "thaiContains": "ใช้เมื่อเริ่มปวดศีรษะ",
    "thaiAudit": false,
    "clinical": "Only the complete registered presence phrase may use the stock headache translation; onset remains authored unless the whole onset translation is supplied."
    }
  },
  {
    "id": "B06-translated-onset",
    "finding": "B06",
    "kind": "inline-condition",
    "scenario": "prn-presence",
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
    "asNeeded": true,
    "asNeededFor": [
    {
    "text": "you develop a headache",
    "_text": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "เริ่มมีอาการปวดศีรษะ"
    }
    ]
    }
    ]
    }
    }
    ]
    },
    "expected": {
    "reasonText": "you develop a headache",
    "thaiContains": "เริ่มมีอาการปวดศีรษะ",
    "thaiAudit": false,
    "clinical": "Only the complete registered presence phrase may use the stock headache translation; onset remains authored unless the whole onset translation is supplied."
    }
  },
  {
    "id": "B07-spanless-complete-timing",
    "finding": "B07",
    "kind": "inline-condition",
    "scenario": "spanless-condition-time",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "sourceText": ""
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness persists after breakfast",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "aspect": "persists",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    }
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "retainedEnglish": "dizziness persists after breakfast",
    "englishBreakfastOccurrences": 1,
    "clinical": "The complete persistence condition and selected After breakfast Time are stated once, without requiring source offsets."
    }
  },
  {
    "id": "B07-spanless-independent-timing-control",
    "finding": "B07",
    "kind": "inline-condition",
    "scenario": "spanless-condition-time",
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
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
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
    "sourceText": ""
    }
    ],
    "relations": [
    {
    "kind": "if",
    "toActionIndex": 0,
    "text": "if dizziness persists",
    "condition": {
    "role": "condition",
    "text": "dizziness",
    "normalized": "Dizziness",
    "aspect": "persists",
    "coding": {
    "system": "http://snomed.info/sct",
    "code": "404640003",
    "display": "Dizziness"
    }
    },
    "conditionTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ]
    },
    "expectedTiming": {
    "role": "time",
    "text": "breakfast",
    "normalized": "CM",
    "relation": "after",
    "i18n": {
    "en": "breakfast",
    "th": "อาหารเช้า"
    },
    "sourceExtensions": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    },
    "expected": {
    "retainedEnglish": "dizziness persists",
    "englishBreakfastOccurrences": 1,
    "clinical": "The complete persistence condition and selected After breakfast Time are stated once, without requiring source offsets."
    }
  },
  {
    "id": "B20-display-translation",
    "finding": "B20",
    "kind": "inline-condition",
    "scenario": "coding-display-translation",
    "r6": {
    "step": [
    {
    "component": [
    {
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
    "additionalInstruction": [
    {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    }
    ]
    },
    "expected": {
    "wholeInstruction": {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ]
    },
    "thaiContains": "ก่อนนอน 30 นาที",
    "thaiAudit": false,
    "clinical": "A selected Coding._display translation covers only that display. Whole-concept translation takes precedence; a longer independent concept text cannot be reduced to the Coding display."
    }
  },
  {
    "id": "B20-whole-concept-control",
    "finding": "B20",
    "kind": "inline-condition",
    "scenario": "coding-display-translation",
    "r6": {
    "step": [
    {
    "component": [
    {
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
    "additionalInstruction": [
    {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "text": "30 minutes before bedtime",
    "_text": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนเข้านอนครึ่งชั่วโมง"
    }
    ]
    }
    ]
    }
    }
    ]
    }
    ]
    }
    ]
    },
    "expected": {
    "wholeInstruction": {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "text": "30 minutes before bedtime",
    "_text": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนเข้านอนครึ่งชั่วโมง"
    }
    ]
    }
    ]
    }
    },
    "thaiContains": "ก่อนเข้านอนครึ่งชั่วโมง",
    "thaiAudit": false,
    "clinical": "A selected Coding._display translation covers only that display. Whole-concept translation takes precedence; a longer independent concept text cannot be reduced to the Coding display."
    }
  },
  {
    "id": "B20-independent-text-control",
    "finding": "B20",
    "kind": "inline-condition",
    "scenario": "coding-display-translation",
    "r6": {
    "step": [
    {
    "component": [
    {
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
    "additionalInstruction": [
    {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "text": "30 minutes before bedtime on dialysis days"
    }
    ]
    }
    ]
    }
    ]
    },
    "expected": {
    "wholeInstruction": {
    "coding": [
    {
    "system": "http://snomed.info/sct",
    "code": "21029003",
    "display": "30 minutes before bedtime",
    "_display": {
    "extension": [
    {
    "url": "http://hl7.org/fhir/StructureDefinition/translation",
    "extension": [
    {
    "url": "lang",
    "valueCode": "th"
    },
    {
    "url": "content",
    "valueString": "ก่อนนอน 30 นาที"
    }
    ]
    }
    ]
    },
    "extension": [
    {
    "url": "urn:clinic:full626347-source-note",
    "valueString": "retain the complete authored annotation"
    }
    ]
    }
    ],
    "text": "30 minutes before bedtime on dialysis days"
    },
    "thaiContains": "30 minutes before bedtime on dialysis days",
    "thaiAudit": true,
    "clinical": "A selected Coding._display translation covers only that display. Whole-concept translation takes precedence; a longer independent concept text cannot be reduced to the Coding display."
    }
  }
] as unknown as N6ReviewFixture[];

const n6ReviewFresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function n6ReviewInputs(fixture: N6ReviewFixture) {
  if (fixture.r6) {
    const wire = n6ReviewFresh(fixture.r6), before = structuredClone(wire);
    const native = n6ReviewImportCourse(wire), r5 = n6ReviewToR5(wire);
    if (fixture.scenario === "coding-display-translation")
      expect(r5[0].additionalInstruction).toStrictEqual([fixture.expected.wholeInstruction]);
    expect(wire).toStrictEqual(before);
    return [native, n6ReviewFresh(r5), n6ReviewFresh(wire)];
  }
  const row = n6ReviewFresh(fixture.r5!);
  if (fixture.graph) {
    const graph = n6ReviewFresh(fixture.graph), before = structuredClone(graph);
    (row.extension ??= []).push(n6ReviewBuildGraph(graph)!);
    expect(graph).toStrictEqual(before);
  }
  const before = structuredClone(row), native = n6ReviewImportCourse(row);
  const projection = n6ReviewProjectCourse(native);
  expect(row).toStrictEqual(before);
  return [native, n6ReviewFresh(row), n6ReviewFresh(projection.fhirNext)];
}
const n6ReviewQuery = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
};

describe("FULL626347 Review selected Time and condition wording", () => {
  for (const fixture of n6ReviewFixtures) it(fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    for (const input of n6ReviewInputs(fixture)) {
      const before = structuredClone(input), course = n6ReviewImportCourse(input);
      const member = course.stages[0].administrations[0], graph = member.syntax?.instructionGraph;
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const en = n6ReviewFormat(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = n6ReviewFormat(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.scenario === "measured-time-label") {
        const time = graph?.actions[0].args.find(argument => argument.role === N6ReviewArgumentRole.Time);
        expect(time).toMatchObject(fixture.expectedTime!);
        const text = fixture.expected.targetLocale === "th" ? th : en;
        if (fixture.expected.completeSuppliedWording) {
          expect(text.split(fixture.expected.completeSuppliedWording)).toHaveLength(2);
        } else if (fixture.expected.targetLocale === "th") {
          expect(text).toMatch(/15\s*นาที/u);
          expect(text).toMatch(/15\s*นาที\s*ก่อน\s*(?:0?8\s*(?:น\.|นาฬิกา)|08:00(?::00)?)(?![\d:])/u);
        } else {
          const callTiming = text.match(/\bcall\s+the\s+clinic\s+(.+?)(?=[.!?](?:\s|$)|$)/iu)?.[1].trim();
          expect(callTiming).toBeDefined();
          const qualifier = fixture.expected.retainedQualifier;
          const durationAndClock = qualifier && callTiming?.endsWith(" " + qualifier)
            ? callTiming.slice(0, -qualifier.length).trim() : callTiming;
          expect(durationAndClock).toMatch(fixture.expected.minutes === 30
            ? /^(?:30\s+minutes?|(?:0\.5|1\s*\/\s*2|half(?:\s+an?)?)\s+hours?)\s+before\s+08:00$/iu
            : /^15\s+minutes?\s+before\s+08:00$/iu);
        }
        if (fixture.expected.retainedQualifier)
          expect(text.split(fixture.expected.retainedQualifier)).toHaveLength(2);
        expect(graph?.actions[0].predicate.lemma).toBe("call");
      } else if (fixture.scenario === "qualified-measurement") {
        const condition = graph?.relations?.[0].condition;
        expect(condition && !("operator" in condition) && condition.measurement)
          .toMatchObject(fixture.expectedMeasurement!);
        expect(en).toContain(fixture.expected.conditionBody!);
        for (const text of [en, th]) {
          expect(text).toContain(fixture.expected.qualifier!);
          expect(text).toMatch(/\bSBP\s*<\s*90\s*mmHg\b/iu);
          expect(text.match(/\b90\b/gu)).toHaveLength(1);
        }
      } else if (fixture.scenario === "prn-presence") {
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.text).toBe(fixture.expected.reasonText);
        expect(th).toContain(fixture.expected.thaiContains!);
        expect(n6ReviewUntranslated(input, "th")).toBe(fixture.expected.thaiAudit);
        if (fixture.id === "B06-presence") expect(th).not.toContain("you have a headache");
        if (fixture.id === "B06-onset") expect(th).toContain("ใช้เมื่อเริ่มปวดศีรษะ");
      } else if (fixture.scenario === "spanless-condition-time") {
        const relation = graph?.relations?.[0];
        expect(relation?.conditionTiming).toMatchObject(fixture.expectedTiming!);
        expect(relation?.conditionTiming?.span).toBeUndefined();
        expect(relation?.span).toBeUndefined();
        expect(en.toLowerCase()).toContain(fixture.expected.retainedEnglish!);
        expect(en.match(/\bbreakfast\b/giu)).toHaveLength(1);
        expect(en.match(/\bpersists\b/giu)).toHaveLength(1);
        expect(th.match(/persists|ยัง/giu)).toHaveLength(1);
      } else if (fixture.scenario === "coding-display-translation") {
        expect(member.additionalInstructions).toStrictEqual([fixture.expected.wholeInstruction]);
        expect(n6ReviewProjectCourse(course).fhir[0].additionalInstruction).toStrictEqual([fixture.expected.wholeInstruction]);
        expect(th).toContain(fixture.expected.thaiContains!);
        expect(n6ReviewUntranslated(input, "th")).toBe(fixture.expected.thaiAudit);
        if (fixture.id === "B20-display-translation") expect(th).not.toContain("30 minutes before bedtime");
        if (fixture.id === "B20-whole-concept-control") expect(th).not.toContain("ก่อนนอน 30 นาที");
      }
      if (fixture.scenario !== "prn-presence") {
        expect(n6ReviewDue(input, n6ReviewQuery)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(n6ReviewTotal({ dosage: input, ...n6ReviewQuery, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});


describe("FULL626717 selected Time and live condition wording", () => {
  const fixtures: any[] = [
    {"id":"I10-parenthesized-meal-qualifier","finding":"I10","kind":"inline-condition","expectedClinical":"Call the clinic 15 minutes before breakfast. Retain the selected dialysis-day qualifier when present. The independent tablet remains one daily at 08:00.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"before breakfast (on dialysis days)","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before breakfast (on dialysis days)"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}],"span":{"start":0,"end":0},"sourceText":""}]},"expectedTime":{"role":"time","text":"before breakfast (on dialysis days)","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before breakfast (on dialysis days)"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"expected":{"targetLocale":"en","minutes":15,"relation":"before","anchor":"CM","retainedQualifier":"(on dialysis days)","wholeSuppliedTime":null}},
    {"id":"I10-bare-meal-control","finding":"I10","kind":"inline-condition","expectedClinical":"Call the clinic 15 minutes before breakfast. Retain the selected dialysis-day qualifier when present. The independent tablet remains one daily at 08:00.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"before breakfast","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before breakfast"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}],"span":{"start":0,"end":0},"sourceText":""}]},"expectedTime":{"role":"time","text":"before breakfast","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"before breakfast"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"expected":{"targetLocale":"en","minutes":15,"relation":"before","anchor":"CM","retainedQualifier":null,"wholeSuppliedTime":null}},
    {"id":"I10-complete-measured-meal-control","finding":"I10","kind":"inline-condition","expectedClinical":"Call the clinic 15 minutes before breakfast. Retain the selected dialysis-day qualifier when present. The independent tablet remains one daily at 08:00.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}},{"role":"time","text":"15 minutes before breakfast (on dialysis days)","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"15 minutes before breakfast (on dialysis days)"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}],"span":{"start":0,"end":0},"sourceText":""}]},"expectedTime":{"role":"time","text":"15 minutes before breakfast (on dialysis days)","normalized":"CM","relation":"before","quantity":{"value":15,"unit":"min"},"i18n":{"en":"15 minutes before breakfast (on dialysis days)"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"expected":{"targetLocale":"en","minutes":15,"relation":"before","anchor":"CM","retainedQualifier":"(on dialysis days)","wholeSuppliedTime":"15 minutes before breakfast (on dialysis days)"}},
    {"id":"I11-any-measured-qualitative-label","finding":"I11","kind":"inline-condition","expectedClinical":"Do not drive when SBP is below 90 mmHg OR pulse is below 50 bpm. Retain the complete selected qualitative Thai label, both live comparisons and their OR scope.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if blood pressure or pulse is low","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","args":[{"role":"condition","relation":"if","text":"blood pressure or pulse is low","span":{"start":16,"end":46},"i18n":{"th":"ความดันโลหิตหรือชีพจรต่ำ"}}],"span":{"start":0,"end":46},"sourceText":"Do not drive if blood pressure or pulse is low"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if blood pressure or pulse is low","span":{"start":13,"end":46},"condition":{"operator":"any","text":"blood pressure or pulse is low","operands":[{"role":"condition","text":"blood pressure is low","normalized":"blood pressure is low","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},{"role":"condition","text":"pulse is low","normalized":"pulse is low","measurement":{"kind":"measurement","name":"pulse","operation":"lt","value":50,"unit":"bpm","text":"pulse < 50 bpm"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}],"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"operator":"any","completeInlineTranslation":"ความดันโลหิตหรือชีพจรต่ำ","retainNegativeDrive":true,"measurementLeaves":[{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},{"kind":"measurement","name":"pulse","operation":"lt","value":50,"unit":"bpm","text":"pulse < 50 bpm"}]}},
    {"id":"I11-complete-comparison-label-control","finding":"I11","kind":"inline-condition","expectedClinical":"Do not drive under the same SBP-or-pulse comparison. Keep the complete supplied comparison wording, every threshold/unit, and OR scope. No comparison render may alter its complete returned wording.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if blood pressure or pulse is low","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","args":[{"role":"condition","relation":"if","text":"blood pressure or pulse is low","span":{"start":16,"end":46},"i18n":{"th":"SBP < 90 mmHg หรือ pulse < 50 bpm"}}],"span":{"start":0,"end":46},"sourceText":"Do not drive if blood pressure or pulse is low"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if blood pressure or pulse is low","span":{"start":13,"end":46},"condition":{"operator":"any","text":"blood pressure or pulse is low","operands":[{"role":"condition","text":"blood pressure is low","normalized":"blood pressure is low","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"i18n":{"th":"SBP < 90 mmHg"}},{"role":"condition","text":"pulse is low","normalized":"pulse is low","measurement":{"kind":"measurement","name":"pulse","operation":"lt","value":50,"unit":"bpm","text":"pulse < 50 bpm"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"i18n":{"th":"pulse < 50 bpm"}}],"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"operator":"any","completeInlineTranslation":"SBP < 90 mmHg หรือ pulse < 50 bpm","retainNegativeDrive":true,"measurementLeaves":[{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},{"kind":"measurement","name":"pulse","operation":"lt","value":50,"unit":"bpm","text":"pulse < 50 bpm"}]}},
    {"id":"I11-plain-state-translation-control","finding":"I11","kind":"inline-condition","expectedClinical":"Do not drive if dizzy. A plain state with no live measurement uses its complete selected Thai translation; no threshold is invented.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if you are dizzy","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","args":[{"role":"condition","relation":"if","text":"you are dizzy","span":{"start":16,"end":29},"i18n":{"th":"มีอาการเวียนศีรษะ"}}],"span":{"start":0,"end":29},"sourceText":"Do not drive if you are dizzy"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if you are dizzy","span":{"start":13,"end":29},"condition":{"role":"condition","text":"you are dizzy","normalized":"dizzy","i18n":{"th":"มีอาการเวียนศีรษะ"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"operator":null,"completeInlineTranslation":"มีอาการเวียนศีรษะ","retainNegativeDrive":true,"measurementLeaves":[]}},
    {"id":"I11-mixed-measurement-state-control","finding":"I11","kind":"inline-condition","expectedClinical":"Do not drive under the conjunction of SBP below 90 mmHg AND dizziness. Retain the state leaf, threshold, conjunction and full selected qualitative wording.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Do not drive if blood pressure is low and you are dizzy","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"warning","polarity":"negate","predicate":{"lemma":"drive","display":"Drive","semanticClass":"activity","i18n":{"th":"ขับรถ"}},"relation":"if","args":[{"role":"condition","relation":"if","text":"blood pressure is low and you are dizzy","span":{"start":16,"end":55},"i18n":{"th":"ความดันโลหิตต่ำและมีอาการเวียนศีรษะ"}}],"span":{"start":0,"end":55},"sourceText":"Do not drive if blood pressure is low and you are dizzy"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if blood pressure is low and you are dizzy","span":{"start":13,"end":55},"condition":{"operator":"all","text":"blood pressure is low and you are dizzy","operands":[{"role":"condition","text":"blood pressure is low","normalized":"blood pressure is low","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},{"role":"condition","text":"you are dizzy","normalized":"dizzy","i18n":{"th":"มีอาการเวียนศีรษะ"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}],"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"operator":"all","completeInlineTranslation":"ความดันโลหิตต่ำและมีอาการเวียนศีรษะ","retainNegativeDrive":true,"measurementLeaves":[{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"}]}},
    {"id":"B05-complete-predicate-time","finding":"B05","kind":"inline-condition","expectedClinical":"Call the clinic if SBP is below 90 mmHg after breakfast. The complete Thai predicate mentions breakfast once; a comparison-only predicate still receives the independent After-breakfast adjunct.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Call the clinic if SBP < 90 mmHg after breakfast","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"span":{"start":0,"end":15},"sourceText":"Call the clinic"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if SBP < 90 mmHg after breakfast","span":{"start":16,"end":48},"condition":{"role":"condition","text":"SBP < 90 mmHg","normalized":"sbp","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"span":{"start":19,"end":32},"i18n":{"th":"SBP < 90 mmHg หลังอาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","span":{"start":39,"end":48},"i18n":{"en":"breakfast","th":"อาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"condition":{"role":"condition","text":"SBP < 90 mmHg","normalized":"sbp","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"span":{"start":19,"end":32},"i18n":{"th":"SBP < 90 mmHg หลังอาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"time":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","span":{"start":39,"end":48},"i18n":{"en":"breakfast","th":"อาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"thaiComparison":"SBP < 90 mmHg","thaiTiming":"หลังอาหารเช้า","thaiBreakfastOccurrences":1,"fullSuppliedPredicate":"SBP < 90 mmHg หลังอาหารเช้า"}},
    {"id":"B05-comparison-with-independent-time-control","finding":"B05","kind":"inline-condition","expectedClinical":"Call the clinic if SBP is below 90 mmHg after breakfast. The complete Thai predicate mentions breakfast once; a comparison-only predicate still receives the independent After-breakfast adjunct.","r5":{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]},"graph":{"sourceText":"Call the clinic if SBP < 90 mmHg after breakfast","sourceLocale":"en","sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}],"actions":[{"force":"sequence","predicate":{"lemma":"call","display":"Call","semanticClass":"counsel","i18n":{"th":"โทร"}},"args":[{"role":"object","text":"the clinic","i18n":{"en":"the clinic","th":"คลินิก"}}],"span":{"start":0,"end":15},"sourceText":"Call the clinic"}],"relations":[{"kind":"if","toActionIndex":0,"text":"if SBP < 90 mmHg after breakfast","span":{"start":16,"end":48},"condition":{"role":"condition","text":"SBP < 90 mmHg","normalized":"sbp","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"span":{"start":19,"end":32},"i18n":{"th":"SBP < 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"conditionTiming":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","span":{"start":39,"end":48},"i18n":{"en":"breakfast","th":"อาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]}]},"expected":{"condition":{"role":"condition","text":"SBP < 90 mmHg","normalized":"sbp","measurement":{"kind":"measurement","name":"sbp","operation":"lt","value":90,"unit":"mmHg","text":"SBP < 90 mmHg"},"span":{"start":19,"end":32},"i18n":{"th":"SBP < 90 mmHg"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"time":{"role":"time","text":"breakfast","normalized":"CM","relation":"after","span":{"start":39,"end":48},"i18n":{"en":"breakfast","th":"อาหารเช้า"},"sourceExtensions":[{"url":"urn:clinic:full626717-note","valueString":"retain the complete authored annotation"}]},"thaiComparison":"SBP < 90 mmHg","thaiTiming":"หลังอาหารเช้า","thaiBreakfastOccurrences":1,"fullSuppliedPredicate":"SBP < 90 mmHg"}}
  ];

  function clinicalWords(text: string, locale: "en" | "th", fixture: any) {
    if (fixture.finding === "I10") {
      if (locale === "en") {
        expect(text).toContain("15 minutes before breakfast");
        expect(text.split("15 minutes")).toHaveLength(2);
        if (fixture.expected.retainedQualifier) expect(text).toContain(fixture.expected.retainedQualifier);
        if (fixture.expected.wholeSuppliedTime) expect(text.split(fixture.expected.wholeSuppliedTime)).toHaveLength(2);
      }
    } else if (fixture.finding === "I11") {
      expect(text).toMatch(locale === "en" ? /\bDo not drive\b/iu : /ห้ามขับรถ/u);
      if (fixture.id === "I11-complete-comparison-label-control") {
        expect(text).toMatch(locale === "en" ? /\bdo not drive if\s+(?:blood pressure or pulse is low\s*\()?SBP < 90 mmHg\b/iu
          : /ห้ามขับรถ\s*(?:ถ้า|หาก|เมื่อ)\s*SBP < 90 mmHg/u);
      }
      const stockThaiPulse = locale === "th" && fixture.id === "I11-any-measured-qualitative-label";
      for (const leaf of fixture.expected.measurementLeaves) expect(text).toContain(
        stockThaiPulse && leaf.name === "pulse" ? "ชีพจร < 50 bpm" : leaf.text);
      if (fixture.expected.operator === "any") {
        expect(text).toMatch(locale === "en" ? /SBP < 90 mmHg\s+or\s+pulse < 50 bpm/iu
          : stockThaiPulse ? /SBP < 90 mmHg\s*หรือ\s*ชีพจร < 50 bpm/u
            : /SBP < 90 mmHg\s*หรือ\s*pulse < 50 bpm/u);
      } else if (fixture.expected.operator === "all") {
        expect(text).toMatch(locale === "en" ? /SBP < 90 mmHg\s+and\s+[^.]*dizz/iu
          : /SBP < 90 mmHg\s*และ\s*[^.]*เวียนศีรษะ/u);
      } else expect(text).not.toMatch(/SBP|mmHg|bpm/iu);
      if (locale === "th") {
        expect(text.split(fixture.expected.completeInlineTranslation)).toHaveLength(2);
        if (fixture.id === "I11-complete-comparison-label-control") {
          expect(text.split("SBP < 90 mmHg")).toHaveLength(2);
          expect(text.split("pulse < 50 bpm")).toHaveLength(2);
        }
      }
    } else {
      expect(text).toContain("SBP < 90 mmHg");
      expect(text.split(locale === "en" ? "breakfast" : "อาหารเช้า")).toHaveLength(2);
      if (locale === "th") expect(text).toContain(fixture.expected.thaiTiming);
      expect(text).toMatch(locale === "en"
        ? /\bif\s+SBP\s*<\s*90\s*mmHg\s+after\s+breakfast\b/iu
        : /ถ้า\s*SBP\s*<\s*90\s*mmHg\s*หลังอาหารเช้า/u);
    }
  }
  it.each(fixtures)("$id", fixture => {
    const originalFixture = structuredClone(fixture);
    const row = copy(fixture.r5) as FhirDosage;
    row.extension = [...(row.extension ?? []), buildInstructionGraphExtension(copy(fixture.graph))!];
    const rows = [row], rowsBefore = structuredClone(rows);
    const native = importCanonicalCourse(rows), projected = projectCanonicalCourse(native);
    const forms = [native, copy(rows), copy(projected.fhirNext)];
    for (const input of forms) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(graph.sourceExtensions).toStrictEqual(fixture.graph.sourceExtensions);
      if (fixture.finding === "I10") {
        expect(graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject(fixture.expectedTime);
      } else {
        expect(graph.relations?.[0].condition).toMatchObject(fixture.graph.relations[0].condition);
        if (fixture.finding === "I11") expect(graph.actions[0].polarity).toBe(AdvicePolarity.Negate);
        else expect(graph.relations?.[0].conditionTiming).toMatchObject(fixture.expected.time);
      }
      for (const locale of ["en", "th"] as const) {
        if (fixture.finding === "I11" && fixture.expected.operator === "any")
          expect(hasUntranslatedText(input, locale)).toBe(false);
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const options = { locale, realizationMode }, optionsBefore = structuredClone(options);
          clinicalWords(formatSig(input, "long", options), locale, fixture);
          expect(options).toStrictEqual(optionsBefore);
        }
        for (const style of ["short", "long"] as const) {
          let calls = 0;
          const callback = (context: any) => {
            calls++;
            const clause = context.clause, clauseBefore = structuredClone(clause);
            const defaultText = context.defaultText, formatDefault = context.formatDefault;
            const short = context.formatDefault("short"), long = context.formatDefault("long");
            expect(short).toContain(locale === "en" ? "1 tab" : "1 เม็ด");
            clinicalWords(long, locale, fixture);
            expect(context.formatDefault(style)).toBe(defaultText);
            expect(context.clause).toBe(clause);
            expect(context.clause).toStrictEqual(clauseBefore);
            expect(context.defaultText).toBe(defaultText);
            expect(context.formatDefault).toBe(formatDefault);
            return "Clinic-selected complete instruction.";
          };
          const options = { locale, realizationMode: "normalized" as const,
            i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
          const optionsBefore = { ...options, i18n: { ...options.i18n } };
          expect(formatSig(input, style, options)).toBe("Clinic-selected complete instruction.");
          expect(calls).toBe(1);
          expect(options).toStrictEqual(optionsBefore);
        }
      }
      const options = structuredClone(query), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(options).toStrictEqual(optionsBefore);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(rows).toStrictEqual(rowsBefore);
    expect(fixture).toStrictEqual(originalFixture);
  });
});


describe("ES6 provider word-character Time boundaries", () => {
  it("keeps measured-Time refinement within the selected provider word characters", async () => {
    const { conditionWordingCoversTime } = await import("../src/instruction-action-locale-adapter");
    const { listMedicationSurfaceSegmenters, registerMedicationSurfaceSegmenter } =
      await import("../src/lexer/surface-segmenter");
    const fixture = review625815Fixtures.find(value =>
      value.id === "finding-measured-qualified-time-complete")!;
    const selected = structuredClone(fixture.graph!.relations![0].conditionTiming!);
    const savedSelected = structuredClone(selected);
    const saved = listMedicationSurfaceSegmenters().find(value => value.locale === "th")!;
    const stockWordCharacter = saved.wordCharacter!;
    expect(stockWordCharacter).toBeDefined();
    const suppliedExpression = new RegExp(stockWordCharacter.source, "gy");
    const provider = { ...saved, wordCharacter: suppliedExpression };
    const providerKeys = Object.keys(provider);
    try {
      registerMedicationSurfaceSegmenter(provider);
      const registered = listMedicationSurfaceSegmenters().find(value => value.locale === "th")!;
      expect(registered).not.toBe(provider);
      expect(registered.script).toBe(provider.script);
      expect(registered.segment).toBe(provider.segment);
      expect(registered.wordCharacter).not.toBe(suppliedExpression);
      expect(registered.wordCharacter!.source).toBe(suppliedExpression.source);
      expect(registered.wordCharacter!.global).toBe(false);
      expect(registered.wordCharacter!.sticky).toBe(false);
      for (const character of ["ก", "ศ", "ะ", "ี", "๎"]) {
        expect(registered.wordCharacter!.test(character)).toBe(true);
        expect(registered.script.test(character)).toBe(true);
      }
      for (const character of ["0", "๑", ".", "<", "≤", "฿", "๏", "๚", "☃", "x"])
        expect(registered.wordCharacter!.test(character)).toBe(false);
      expect(registered.script.test("x")).toBe(false);
      expect(registered.script.test("☃")).toBe(false);
      expect(conditionWordingCoversTime("เวียนศีรษะ30 นาทีหลังอาหารเช้าพร้อมนม", selected, "th")).toBe(true);
      for (const wording of [
        "เวียนศีรษะ130 นาทีหลังอาหารเช้าพร้อมนม",
        "เวียนศีรษะ0.30 นาทีหลังอาหารเช้าพร้อมนม",
        "เวียนศีรษะx30 นาทีหลังอาหารเช้าพร้อมนม"
      ]) expect(conditionWordingCoversTime(wording, selected, "th")).toBe(false);
      expect(Object.keys(provider)).toEqual(providerKeys);
      expect(provider.wordCharacter).toBe(suppliedExpression);
      expect(suppliedExpression.global).toBe(true);
      expect(suppliedExpression.sticky).toBe(true);
      expect(suppliedExpression.lastIndex).toBe(0);
      const withoutFact = { ...saved };
      delete withoutFact.wordCharacter;
      registerMedicationSurfaceSegmenter(withoutFact);
      const registeredWithoutFact = listMedicationSurfaceSegmenters().find(value => value.locale === "th")!;
      expect(Object.prototype.hasOwnProperty.call(registeredWithoutFact, "wordCharacter")).toBe(false);
      expect(registeredWithoutFact.script).toBe(withoutFact.script);
      expect(registeredWithoutFact.segment).toBe(withoutFact.segment);
      expect(conditionWordingCoversTime("เวียนศีรษะ30 นาทีหลังอาหารเช้าพร้อมนม", selected, "th")).toBe(false);
      expect(conditionWordingCoversTime("เวียนศีรษะ 30 นาทีหลังอาหารเช้าพร้อมนม", selected, "th")).toBe(true);
    } finally {
      registerMedicationSurfaceSegmenter(saved);
    }
    expect(selected).toStrictEqual(savedSelected);
  });
});


// FULL6274849664: graph-owned findings and direct-row Time remain separate facts.
import * as ReleaseGraph627484 from "../src";
import { realizeClauseInstructions as release627484RealizeClauseInstructions } from "../src/instruction-graph";
type ReleaseGraph627484Fixture = {
  id: string; finding: string; kind: string;
  r5: ReleaseGraph627484.FhirDosage; graph: ReleaseGraph627484.CanonicalInstructionGraph;
  options: ReleaseGraph627484.FormatOptions; callbackDefaults?: boolean;
  expected: { contains: string[]; absent?: string[]; once?: string[]; ordinaryQuery: boolean;
    condition?: ReleaseGraph627484.CanonicalInstructionCondition; selectedRows?: string[]; english?: string;
    timeTarget?: number | null; secondLabel?: string };
};
const release627484Graphs: ReleaseGraph627484Fixture[] = JSON.parse("[{\"id\":\"I08-known-code-only\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"เวียนศีรษะ\"],\"absent\":[],\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]},\"ordinaryQuery\":true},\"callbackDefaults\":true},{\"id\":\"I08-unknown-code-control\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"urn:clinic:unknown-finding\",\"code\":\"clinic-unknown\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[],\"absent\":[\"เวียนศีรษะ\"],\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"urn:clinic:unknown-finding\",\"code\":\"clinic-unknown\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]},\"ordinaryQuery\":true}},{\"id\":\"I08-qualified-source-control\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"dizziness while standing\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"dizziness while standing\"],\"absent\":[],\"condition\":{\"role\":\"condition\",\"text\":\"dizziness while standing\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]},\"ordinaryQuery\":true}},{\"id\":\"I08-selected-qualified-control\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"dizziness while standing\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"i18n\":{\"th\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"คลินิกระบุอาการเวียนหัวขณะยืน\"],\"absent\":[],\"condition\":{\"role\":\"condition\",\"text\":\"dizziness while standing\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"i18n\":{\"th\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}},\"ordinaryQuery\":true}},{\"id\":\"I09-independent-time\",\"finding\":\"I09\",\"kind\":\"direct-condition-time\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Do not drive if dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามขับรถถ้าเวียนศีรษะ\"}]}]}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"args\":[],\"span\":{\"start\":0,\"end\":12},\"sourceText\":\"Do not drive\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"after\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"หลังอาหารเช้า\"],\"once\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"อาหารเช้า\"],\"absent\":[],\"ordinaryQuery\":true,\"selectedRows\":[\"ห้ามขับรถถ้าเวียนศีรษะ\"],\"timeTarget\":0},\"callbackDefaults\":true},{\"id\":\"I09-complete-timed-row\",\"finding\":\"I09\",\"kind\":\"direct-condition-time\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Do not drive if dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามขับรถถ้าเวียนศีรษะหลังอาหารเช้า\"}]}]}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"args\":[],\"span\":{\"start\":0,\"end\":12},\"sourceText\":\"Do not drive\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"after\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ห้ามขับรถถ้าเวียนศีรษะหลังอาหารเช้า\",\"หลังอาหารเช้า\"],\"once\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"อาหารเช้า\"],\"absent\":[],\"ordinaryQuery\":true,\"selectedRows\":[\"ห้ามขับรถถ้าเวียนศีรษะหลังอาหารเช้า\"],\"timeTarget\":0}},{\"id\":\"I09-no-time-control\",\"finding\":\"I09\",\"kind\":\"direct-condition-time\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Do not drive if dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามขับรถถ้าเวียนศีรษะ\"}]}]}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"args\":[],\"span\":{\"start\":0,\"end\":12},\"sourceText\":\"Do not drive\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ห้ามขับรถถ้าเวียนศีรษะ\"],\"once\":[\"ห้ามขับรถถ้าเวียนศีรษะ\"],\"absent\":[\"อาหารเช้า\"],\"ordinaryQuery\":true,\"selectedRows\":[\"ห้ามขับรถถ้าเวียนศีรษะ\"],\"timeTarget\":null}},{\"id\":\"I09-measured-time\",\"finding\":\"I09\",\"kind\":\"direct-condition-time\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Do not drive if dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามขับรถถ้าเวียนศีรษะ\"}]}]}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"args\":[],\"span\":{\"start\":0,\"end\":12},\"sourceText\":\"Do not drive\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}},\"conditionTiming\":{\"role\":\"activity\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"after\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}],\"quantity\":{\"value\":30,\"unit\":\"min\"}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"หลังอาหารเช้า\",\"30 นาที\"],\"once\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"อาหารเช้า\"],\"absent\":[],\"ordinaryQuery\":true,\"selectedRows\":[\"ห้ามขับรถถ้าเวียนศีรษะ\"],\"timeTarget\":0}},{\"id\":\"I09-other-action-time\",\"finding\":\"I09\",\"kind\":\"direct-condition-time\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Do not drive if dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ห้ามขับรถถ้าเวียนศีรษะ\"}]}]}},{\"id\":\"second-direct-row\",\"text\":\"Call the clinic if pain\",\"_text\":{\"id\":\"second-direct-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"โทรคลินิกถ้าปวด\"}]}]}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy. Call the clinic if pain\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"args\":[],\"span\":{\"start\":0,\"end\":12},\"sourceText\":\"Do not drive\"},{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":23,\"end\":38},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}}},{\"kind\":\"if\",\"toActionIndex\":1,\"text\":\"if pain\",\"span\":{\"start\":39,\"end\":46},\"condition\":{\"role\":\"condition\",\"text\":\"pain\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"22253000\",\"display\":\"Pain\"},\"i18n\":{\"en\":\"pain\",\"th\":\"ปวด\"}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"after\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"หลังอาหารเช้า\",\"โทรคลินิกถ้าปวด\"],\"once\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"อาหารเช้า\"],\"absent\":[],\"ordinaryQuery\":true,\"selectedRows\":[\"ห้ามขับรถถ้าเวียนศีรษะ\",\"โทรคลินิกถ้าปวด\"],\"timeTarget\":1,\"secondLabel\":\"โทรคลินิกถ้าปวด\"}},{\"id\":\"I08-negative-code-only\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"operator\":\"not\",\"operands\":[{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]}]}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ไม่ (เวียนศีรษะ)\"],\"absent\":[],\"condition\":{\"operator\":\"not\",\"operands\":[{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}]}]},\"ordinaryQuery\":true,\"english\":\"not (dizziness)\"}},{\"id\":\"I08-persists-code-only\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"aspect\":\"persists\"}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ยังเวียนศีรษะ\"],\"absent\":[],\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"aspect\":\"persists\"},\"ordinaryQuery\":true,\"english\":\"dizziness persists\"}},{\"id\":\"I08-worsens-code-only\",\"finding\":\"I08\",\"kind\":\"coded-condition\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"aspect\":\"worsens\"}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"เวียนศีรษะมากขึ้น\"],\"absent\":[],\"condition\":{\"role\":\"condition\",\"text\":\"\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"aspect\":\"worsens\"},\"ordinaryQuery\":true,\"english\":\"dizziness worsens\"}}]");
const release627484GraphQuery = {"orderedAt":"2027-01-01T00:00:00Z","from":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2} as const;
function release627484GraphViews(fixture: ReleaseGraph627484Fixture) {
  const row = structuredClone(fixture.r5);
  row.extension = [...(row.extension ?? []), ReleaseGraph627484.buildInstructionGraphExtension(
    structuredClone(fixture.graph))!];
  const original = structuredClone(row);
  const native = ReleaseGraph627484.importCanonicalCourse([row]);
  const projected = ReleaseGraph627484.projectCanonicalCourse(native);
  expect(row).toStrictEqual(original);
  return [
    { form: "native", input: native },
    { form: "R5", input: structuredClone(projected.fhir) },
    { form: "R6", input: structuredClone(projected.fhirNext) }
  ];
}
describe("FULL6274849664 Release direct condition and finding ownership", () => {
  for (const fixture of release627484Graphs) it(fixture.id, () => {
    const originalFixture = structuredClone(fixture);
    for (const { input } of release627484GraphViews(fixture)) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const course = ReleaseGraph627484.importCanonicalCourse(input), savedCourse = structuredClone(course);
      const member = course.stages[0].administrations[0], clause = member.syntax!;
      const graph = clause.instructionGraph!;
      expect(graph.sourceText).toBe(fixture.graph.sourceText);
      expect(graph.actions).toMatchObject(fixture.graph.actions);
      expect(graph.relations).toMatchObject(fixture.graph.relations!);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"]
      });
      const texts = {
        short: ReleaseGraph627484.formatSig(input, "short", options),
        long: ReleaseGraph627484.formatSig(input, "long", options)
      };
      // Advice is a long-preview owner. The short administration keeps its own
      // dose and clock, independent of these procedural conditions.
      expect(texts.short).toContain("1");
      expect(texts.short).toContain("08:00");
      for (const part of fixture.expected.contains) expect(texts.long).toContain(part);
      for (const part of fixture.expected.absent ?? []) expect(texts.long).not.toContain(part);
      for (const part of fixture.expected.once ?? []) expect(texts.long.split(part).length - 1).toBe(1);
      if (fixture.expected.english || fixture.id === "I08-known-code-only") {
        const english = ReleaseGraph627484.formatSig(input, "long", { ...options, locale: "en" });
        expect(english.toLowerCase()).toContain(fixture.expected.english ?? "dizziness");
      }
      if (fixture.kind === "coded-condition")
        expect(graph.relations![0].condition).toMatchObject(fixture.expected.condition!);
      if (fixture.kind === "direct-condition-time") {
        let rowCalls = 0;
        const rendered = release627484RealizeClauseInstructions(clause, options.locale!, {},
          instruction => { rowCalls++; return instruction.text; });
        expect(rowCalls).toBe(0);
        const complete = [rendered.pre, rendered.post, rendered.whole].filter(Boolean).join(" ");
        for (const selected of fixture.expected.selectedRows!) expect(complete).toContain(selected);
        if (fixture.expected.timeTarget !== null)
          expect(complete.split("อาหารเช้า").length - 1).toBe(1);
        else expect(complete).not.toContain("อาหารเช้า");
        for (const preview of [complete, texts.long]) {
          if (fixture.expected.secondLabel)
            expect(preview).toMatch(/โทรคลินิกถ้าปวด\s*หลังอาหารเช้า(?=\s*(?:[.;]|$))/u);
          if (fixture.id === "I09-independent-time")
            expect(preview).toMatch(/ห้ามขับรถถ้าเวียนศีรษะ\s*หลังอาหารเช้า(?=\s*(?:[.;]|$))/u);
          if (fixture.id === "I09-measured-time")
            expect(preview).toMatch(/ห้ามขับรถถ้าเวียนศีรษะ\s*30\s*นาที\s*หลังอาหารเช้า(?=\s*(?:[.;]|$))/u);
        }
        if (fixture.expected.secondLabel) {
          expect(texts.long.indexOf("หลังอาหารเช้า")).toBeGreaterThan(
            texts.long.indexOf(fixture.expected.secondLabel));
          const first = texts.long.slice(texts.long.indexOf(fixture.expected.selectedRows![0]),
            texts.long.indexOf(fixture.expected.secondLabel));
          expect(first).not.toContain("อาหารเช้า");
        }
      }
      expect(ReleaseGraph627484.nextDueDoses(input, release627484GraphQuery)).toStrictEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(ReleaseGraph627484.nextDueDosesDetailed(input, release627484GraphQuery).map(value => value.time))
        .toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(ReleaseGraph627484.calculateTotalUnits({
        dosage: input, ...release627484GraphQuery, durationValue: 2, durationUnit: "d"
      }).totalUnits).toBe(2);
      if (fixture.callbackDefaults) for (const style of ["short", "long"] as const)
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let calls = 0;
          const callback: NonNullable<NonNullable<ReleaseGraph627484.FormatOptions["i18n"]>["formatLong"]> =
            function(this: unknown, context) {
              calls++;
              expect(arguments.length).toBe(1);
              expect(this).toEqual(expect.objectContaining({
                [style === "short" ? "formatShort" : "formatLong"]: callback
              }));
              expect(context.style).toBe(style);
              expect(context.defaultText).toBe(texts[style]);
              const beforeClause = structuredClone(context.clause), originalClause = context.clause;
              for (const target of ["short", "long", "short", "long"] as const)
                expect(context.formatDefault(target)).toBe(texts[target]);
              expect(context.clause).toBe(originalClause);
              expect(context.clause).toStrictEqual(beforeClause);
              return returned;
            };
          const custom: ReleaseGraph627484.FormatOptions = {
            ...options, i18n: { ...options.i18n, ...(style === "short" ? { formatShort: callback } : { formatLong: callback }) }
          };
          const savedOptions = { ...custom, i18n: { ...custom.i18n } };
          expect(ReleaseGraph627484.formatSig(input, style, custom)).toBe(returned);
          expect(calls).toBe(1);
          expect(custom).toStrictEqual(savedOptions);
        }
      expect(options).toStrictEqual(fixture.options);
      expect(course).toStrictEqual(savedCourse);
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(originalFixture);
  });
});


describe("FULL6277018727 selected clinical graph and condition ownership", () => {
  const api = ReleaseGraph627484;
  const fresh = <V>(value: V): V => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2,"from":"2027-01-01T00:00:00Z"};
  const mondayQuery = {"orderedAt":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":2,"from":"2027-01-04T00:00:00Z"};
  const graphs: Array<{
    id: string; finding: string; r5: ReleaseGraph627484.FhirDosage;
    graph: ReleaseGraph627484.CanonicalInstructionGraph; excludeMonday?: boolean;
    expected: { english?: string; registered?: boolean; selected?: boolean; qualified?: boolean;
      leading?: boolean; complete?: boolean; selectedRow?: string };
  }> = [
    JSON.parse("{\"id\":\"I09-observation-day-before-duration\",\"finding\":\"I09\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"sequence\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"counsel\",\"i18n\":{\"th\":\"โทร\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\",\"en\":\"the clinic\"}},{\"role\":\"time\",\"text\":\"08:00 on the day before 24 hours of observation\",\"normalized\":\"08:00\",\"relation\":\"before\",\"quantity\":{\"value\":15,\"unit\":\"min\"},\"i18n\":{\"en\":\"08:00 on the day before 24 hours of observation\"}}],\"span\":{\"start\":0,\"end\":0},\"sourceText\":\"\"}]},\"expected\":{\"english\":\"15 minutes before 08:00 on the day before 24 hours of observation\"}}"),
    JSON.parse("{\"id\":\"I09-observation-duration-before-event\",\"finding\":\"I09\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"sequence\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"counsel\",\"i18n\":{\"th\":\"โทร\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\",\"en\":\"the clinic\"}},{\"role\":\"time\",\"text\":\"08:00 on the day 24 hours before observation\",\"normalized\":\"08:00\",\"relation\":\"before\",\"quantity\":{\"value\":15,\"unit\":\"min\"},\"i18n\":{\"en\":\"08:00 on the day 24 hours before observation\"}}],\"span\":{\"start\":0,\"end\":0},\"sourceText\":\"\"}]},\"expected\":{\"english\":\"15 minutes before 08:00 on the day 24 hours before observation\"}}"),
    JSON.parse("{\"id\":\"I09-displaced-clock-complete\",\"finding\":\"I09\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"sequence\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"counsel\",\"i18n\":{\"th\":\"โทร\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\",\"en\":\"the clinic\"}},{\"role\":\"time\",\"text\":\"15 minutes before 08:00 on the day before surgery\",\"normalized\":\"08:00\",\"relation\":\"before\",\"quantity\":{\"value\":15,\"unit\":\"min\"},\"i18n\":{\"en\":\"15 minutes before 08:00 on the day before surgery\"}}],\"span\":{\"start\":0,\"end\":0},\"sourceText\":\"\"}]},\"expected\":{\"english\":\"15 minutes before 08:00 on the day before surgery\"}}"),
    JSON.parse("{\"id\":\"I10-argument-coding-only\",\"finding\":\"I10\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"}]}}]},\"expected\":{\"registered\":true,\"selected\":false}}"),
    JSON.parse("{\"id\":\"I10-same-code-other-system\",\"finding\":\"I10\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"urn:other:clinical\",\"code\":\"404640003\"}]}}]},\"expected\":{\"registered\":false,\"selected\":false}}"),
    JSON.parse("{\"id\":\"I10-conflicting-finding-codes\",\"finding\":\"I10\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]}}]},\"expected\":{\"registered\":false,\"selected\":false}}"),
    JSON.parse("{\"id\":\"I10-independent-standing-qualifier\",\"finding\":\"I10\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"dizziness while standing\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"i18n\":{\"th\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"},\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"}]}}]},\"expected\":{\"registered\":false,\"selected\":true}}"),
    JSON.parse("{\"id\":\"I11-implicit-on-with-second-hold\",\"finding\":\"I11\",\"r5\":{\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00\"]}}},\"graph\":{\"sourceText\":\"Skip on Mondays and on the day of your blood test\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"predicate\":{\"lemma\":\"skip\",\"display\":\"Skip\",\"semanticClass\":\"withhold-administration\"},\"sourceText\":\"Skip on Mondays and on the day of your blood test\",\"span\":{\"start\":0,\"end\":49},\"args\":[{\"role\":\"time\",\"text\":\"Mondays\",\"normalized\":\"mon\",\"span\":{\"start\":8,\"end\":15}}]}]},\"expected\":{\"qualified\":true},\"excludeMonday\":true}"),
    JSON.parse("{\"id\":\"I11-explicit-on-with-second-hold\",\"finding\":\"I11\",\"r5\":{\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00\"]}}},\"graph\":{\"sourceText\":\"Skip on Mondays and on the day of your blood test\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"predicate\":{\"lemma\":\"skip\",\"display\":\"Skip\",\"semanticClass\":\"withhold-administration\"},\"sourceText\":\"Skip on Mondays and on the day of your blood test\",\"span\":{\"start\":0,\"end\":49},\"args\":[{\"role\":\"time\",\"text\":\"Mondays\",\"normalized\":\"mon\",\"span\":{\"start\":8,\"end\":15},\"relation\":\"on\"}]}]},\"expected\":{\"qualified\":true},\"excludeMonday\":true}"),
    JSON.parse("{\"id\":\"I11-monday-only\",\"finding\":\"I11\",\"r5\":{\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00\"]}}},\"graph\":{\"sourceText\":\"Skip on Mondays\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"predicate\":{\"lemma\":\"skip\",\"display\":\"Skip\",\"semanticClass\":\"withhold-administration\"},\"sourceText\":\"Skip on Mondays\",\"span\":{\"start\":0,\"end\":15},\"args\":[{\"role\":\"time\",\"text\":\"Mondays\",\"normalized\":\"mon\",\"span\":{\"start\":8,\"end\":15}}]}]},\"expected\":{\"qualified\":false},\"excludeMonday\":true}"),
    JSON.parse("{\"id\":\"I12-before-breakfast-scopes-leading-guard\",\"finding\":\"I12\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If you feel dizzy, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If you feel dizzy, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If you feel dizzy, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":19,\"end\":34},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If you feel dizzy\",\"span\":{\"start\":0,\"end\":17},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":12,\"end\":17}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"selectedRow\":\"If you feel dizzy, call the clinic\",\"leading\":true,\"complete\":false}}"),
    JSON.parse("{\"id\":\"I12-complete-timed-translation\",\"finding\":\"I12\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If you feel dizzy, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If you feel dizzy before breakfast, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If you feel dizzy, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":19,\"end\":34},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If you feel dizzy\",\"span\":{\"start\":0,\"end\":17},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":12,\"end\":17}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"selectedRow\":\"If you feel dizzy before breakfast, call the clinic\",\"leading\":true,\"complete\":true}}"),
    JSON.parse("{\"id\":\"I12-terminal-guard-takes-trailing-time\",\"finding\":\"I12\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"Call the clinic if you feel dizzy\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Call the clinic if you feel dizzy\"}]}]}}]},\"graph\":{\"sourceText\":\"Call the clinic if you feel dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if you feel dizzy\",\"span\":{\"start\":16,\"end\":33},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":28,\"end\":33}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"selectedRow\":\"Call the clinic if you feel dizzy\",\"leading\":false,\"complete\":false}}")
  ];

  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    if (fixture.excludeMonday) api.setDosageExcludedWeekdays(row, [api.FhirDayOfWeek.Monday]);
    const originalRow = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [native, fresh([row]), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const course = api.importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (fixture.finding === "I11") {
        expect(member.excludedWeekdays).toStrictEqual([api.FhirDayOfWeek.Monday]);
        if (fixture.expected.qualified) {
          expect(graph?.actions[0].args[0].relation).toBe(fixture.graph.actions[0].args[0].relation);
          expect(th.split(fixture.graph.sourceText)).toHaveLength(2);
          expect(en.split(fixture.graph.sourceText)).toHaveLength(2);
        } else {
          expect(en.toLowerCase().match(/monday/g)).toHaveLength(1);
          expect(th.match(/จันทร์/g)).toHaveLength(1);
        }
        expect(api.nextDueDoses(input, mondayQuery)).toStrictEqual([
          "2027-01-05T08:00:00+00:00", "2027-01-06T08:00:00+00:00"
        ]);
        expect(api.calculateTotalUnits({ dosage: input, ...mondayQuery, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      } else {
        expect(graph?.actions).toMatchObject(fixture.graph.actions);
        if (fixture.graph.relations) expect(graph?.relations).toMatchObject(fixture.graph.relations);
        expect(api.nextDueDoses(input, query)).toStrictEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        if (fixture.finding === "I09") {
          expect(en.toLowerCase()).toContain("call the clinic " + fixture.expected.english!);
          expect(en.match(/15 minutes before 08:00/ig)).toHaveLength(1);
          expect(en.match(/on the day/ig)).toHaveLength(1);
        } else if (fixture.finding === "I10") {
          expect(en.match(/call the clinic/ig)).toHaveLength(1);
          if (fixture.expected.registered) {
            expect(en.toLowerCase()).toContain("dizziness");
            expect(th.match(/เวียนศีรษะ/g)).toHaveLength(1);
          } else if (fixture.expected.selected) {
            expect(en.toLowerCase()).toContain("dizziness while standing");
            expect(th).toContain("คลินิกระบุอาการเวียนหัวขณะยืน");
          } else {
            expect(en.toLowerCase()).not.toContain("dizz");
            expect(th).not.toContain("เวียนศีรษะ");
          }
        } else {
          const rendered = en.toLowerCase();
          expect(rendered).toContain(fixture.expected.selectedRow!.toLowerCase());
          expect(rendered.match(/call the clinic/g)).toHaveLength(1);
          expect(rendered.match(/breakfast/g)).toHaveLength(1);
          expect(rendered).toContain("if you feel dizzy before breakfast");
          expect(rendered).not.toContain("call the clinic before breakfast");
          if (fixture.expected.leading && !fixture.expected.complete)
            expect(en).toContain(fixture.expected.selectedRow! + " (If you feel dizzy before breakfast)");
          if (fixture.expected.complete || !fixture.expected.leading)
            expect(rendered.match(/dizzy/g)).toHaveLength(1);
        }
      }
      if (fixture.id === "I12-before-breakfast-scopes-leading-guard" ||
          fixture.id === "I10-argument-coding-only") {
        for (const returned of ["", "Complete clinic wording."]) {
          let calls = 0;
          const provider: NonNullable<NonNullable<ReleaseGraph627484.FormatOptions["i18n"]>["formatLong"]> =
            function(this: unknown, context) {
              calls++;
              expect(this).toEqual(expect.objectContaining({ formatLong: provider }));
              expect(arguments.length).toBe(1);
              expect(context.defaultText).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              return returned;
            };
          expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
            i18n: { formatLong: provider } })).toBe(returned);
          expect(calls).toBe(1);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(originalRow);
    expect(fixture).toStrictEqual(original);
  });

  const procedures: Array<{
    id: string; finding: string; source: string;
    expected: { immediate?: boolean; overnight?: boolean; parts?: Partial<ReleaseGraph627484.AdviceArgument>[] };
  }> = [
    JSON.parse("{\"id\":\"B03-immediate-twelve-hours\",\"finding\":\"B03\",\"source\":\"Immediately leave on for 12 hours\",\"expected\":{\"immediate\":true,\"overnight\":false}}"),
    JSON.parse("{\"id\":\"B03-duration-only\",\"finding\":\"B03\",\"source\":\"Leave on for 12 hours\",\"expected\":{\"immediate\":false,\"overnight\":false}}"),
    JSON.parse("{\"id\":\"B03-immediate-overnight\",\"finding\":\"B03\",\"source\":\"Immediately leave on overnight\",\"expected\":{\"immediate\":true,\"overnight\":true}}"),
    JSON.parse("{\"id\":\"B04-distinct-in-and-with\",\"finding\":\"B04\",\"source\":\"Sprinkle the granules in applesauce and with water\",\"expected\":{\"parts\":[{\"role\":\"material\",\"relation\":\"in\",\"text\":\"applesauce\",\"span\":{\"start\":25,\"end\":35}},{\"role\":\"substance\",\"relation\":\"with\",\"text\":\"water\",\"span\":{\"start\":45,\"end\":50}}]}}"),
    JSON.parse("{\"id\":\"B04-repeated-with\",\"finding\":\"B04\",\"source\":\"Sprinkle the granules with milk and with water\",\"expected\":{\"parts\":[{\"role\":\"substance\",\"relation\":\"with\",\"text\":\"milk and with water\",\"span\":{\"start\":27,\"end\":46}}]}}"),
    JSON.parse("{\"id\":\"B04-mixed-or-fallback\",\"finding\":\"B04\",\"source\":\"Sprinkle the granules in applesauce or with yogurt\",\"expected\":{\"parts\":[{\"role\":\"material\",\"relation\":\"in\",\"text\":\"applesauce or with yogurt\",\"span\":{\"start\":25,\"end\":50}}]}}")
  ];
  for (const fixture of procedures) it(fixture.id, () => {
    const parsed = api.parseSig(fixture.source);
    const inputs = [parsed.meta.canonical.course!, fresh(api.toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(fixture.source);
      expect(graph.actions).toHaveLength(1);
      const action = graph.actions[0];
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (fixture.finding === "B03") {
        const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        const times = action.args.filter(arg => arg.role === api.AdviceArgumentRole.Time);
        const durations = action.args.filter(arg => arg.role === api.AdviceArgumentRole.Duration);
        expect(action.predicate.lemma).toBe("leave");
        expect(times).toHaveLength(fixture.expected.immediate ? 1 : 0);
        if (fixture.expected.immediate) expect(times[0].conceptId).toBe("immediacy");
        expect(durations).toHaveLength(1);
        expect(en.match(/immediately/ig) ?? []).toHaveLength(fixture.expected.immediate ? 1 : 0);
        expect(th.match(/ทันที/g) ?? []).toHaveLength(fixture.expected.immediate ? 1 : 0);
        if (fixture.expected.overnight) {
          expect(en.match(/overnight/ig)).toHaveLength(1);
          expect(th.match(/ข้ามคืน/g)).toHaveLength(1);
        } else {
          expect(durations[0].quantity).toMatchObject({ value: 12, unit: "h" });
          expect(en.match(/for 12 hours/ig)).toHaveLength(1);
          expect(th.match(/12\s*ชั่วโมง/g)).toHaveLength(1);
          if (!fixture.expected.immediate) expect(en).toBe("Leave on for 12 hours.");
        }
      } else {
        expect(action.predicate.lemma).toBe("sprinkle");
        expect(action.args[0]).toMatchObject({ role: api.AdviceArgumentRole.Object, text: "the granules" });
        const vehicles = action.args.slice(1);
        expect(vehicles).toMatchObject(fixture.expected.parts!);
        for (const vehicle of vehicles)
          expect(fixture.source.slice(vehicle.span!.start, vehicle.span!.end)).toBe(vehicle.text);
        if (fixture.id === "B04-distinct-in-and-with") {
          expect(vehicles[1].coding).toMatchObject({ system: "http://snomed.info/sct", code: "11713004" });
          expect(en).toContain("in applesauce");
          expect(en).toContain("with water");
        } else if (fixture.id === "B04-repeated-with") {
          expect(vehicles[0].components?.map(part => part.text)).toStrictEqual(["milk", "and", "water"]);
        } else expect(en).toBe(fixture.source + ".");
      }
      expect(api.nextDueDoses(input, query)).toStrictEqual([]);
      expect(input).toStrictEqual(before);
    }
  });

  const comparisons: Array<{
    id: string; left: ReleaseGraph627484.FhirR6DosageInstruction;
    right: ReleaseGraph627484.FhirR6DosageInstruction;
    expected: { clinical: "equivalent" | "indeterminate"; structural: "different" };
  }> = [
    JSON.parse("{\"id\":\"B05-permuted-singletons\",\"finding\":\"B05\",\"left\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"right\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"expected\":{\"clinical\":\"equivalent\",\"structural\":\"different\"}}"),
    JSON.parse("{\"id\":\"B05-unknown-child\",\"finding\":\"B05\",\"left\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"right\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"},{\"url\":\"urn:clinic:unmodeled-condition\",\"valueString\":\"retain\"}]}]}]}]}]}]}]},\"expected\":{\"clinical\":\"indeterminate\",\"structural\":\"different\"}}"),
    JSON.parse("{\"id\":\"B05-duplicate-singleton\",\"finding\":\"B05\",\"left\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"right\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"}]}]}]}]}]}]}]},\"expected\":{\"clinical\":\"indeterminate\",\"structural\":\"different\"}}"),
    JSON.parse("{\"id\":\"B05-primitive-annotation\",\"finding\":\"B05\",\"left\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"right\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tablet\",\"system\":\"http://standardterms.edqm.eu\",\"code\":\"15054000\"}}],\"condition\":[{\"text\":\"rash persists\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash persists\"},{\"url\":\"text\",\"valueString\":\"rash persists\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"text\",\"valueString\":\"rash persists\",\"_valueString\":{\"id\":\"local-clinical-note\"}},{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}},{\"url\":\"aspect\",\"valueCode\":\"persists\"}]}]}]}]}]}]}]},\"expected\":{\"clinical\":\"indeterminate\",\"structural\":\"different\"}}")
  ];
  for (const fixture of comparisons) it(fixture.id, () => {
    for (const [left, right] of [[fresh(fixture.left), fresh(fixture.right)],
      [fresh(fixture.right), fresh(fixture.left)]]) {
      const before = structuredClone([left, right]);
      const clinical = api.compareDosages(left, right);
      expect(clinical.status).toBe(fixture.expected.clinical);
      expect(api.areDosagesEquivalent(left, right)).toBe(fixture.expected.clinical === "equivalent");
      if (fixture.expected.clinical === "equivalent") expect(clinical.differences).toStrictEqual([]);
      else expect(clinical.differences.some(d => d.reason === "unknown-content")).toBe(true);
      expect(api.compareDosages(left, right, { mode: "structural" }).status).toBe(fixture.expected.structural);
      expect([left, right]).toStrictEqual(before);
    }
  });
});

import { measurementConditionWordingCovered as covered627886 } from "../src/instruction-graph";
import { ENGLISH_COURSE as course627886 } from "../src/locales/course/en";

describe("FULL6278860982 selected guards and clock choices", () => {
  const api = ReleaseGraph627484;
  const fresh = <V>(value: V): V => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2,"from":"2027-01-01T00:00:00Z"};
  const graphs: Array<{
    id: string; finding: string; r5: ReleaseGraph627484.FhirDosage;
    graph: ReleaseGraph627484.CanonicalInstructionGraph;
    expected: { phrase?: string; selectedRow?: string; selectedBody?: string; timed?: boolean;
      complete?: boolean; conflict?: boolean; english?: string; thai?: string | null };
  }> = [
    JSON.parse("{\"id\":\"I04-leading-independent-time\",\"finding\":\"I04\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy, do not drive\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy, do not drive\",\"span\":{\"start\":0,\"end\":22},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":8}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy\",\"span\":{\"start\":0,\"end\":8},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"phrase\":\"if dizzy, do not drive (if dizzy before breakfast)\"}}"),
    JSON.parse("{\"id\":\"I04-leading-guard-already-timed\",\"finding\":\"I04\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy before breakfast, do not drive\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy before breakfast, do not drive\",\"span\":{\"start\":0,\"end\":39},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy before breakfast\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":25}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy before breakfast\",\"span\":{\"start\":0,\"end\":25},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"phrase\":\"if dizzy before breakfast, do not drive\"}}"),
    JSON.parse("{\"id\":\"I04-terminal-guard-independent-time\",\"finding\":\"I04\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Do not drive if dizzy\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"Do not drive if dizzy\",\"span\":{\"start\":0,\"end\":21},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy\",\"relation\":\"if\",\"span\":{\"start\":16,\"end\":21}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"if dizzy\",\"span\":{\"start\":13,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":16,\"end\":21}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"phrase\":\"do not drive if dizzy before breakfast\"}}"),
    JSON.parse("{\"id\":\"I05-qualitative-guard\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If blood pressure is low, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If blood pressure is low, call the clinic\",\"selectedBody\":\"blood pressure is low\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-independent-selected-guard\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If systolic pressure is low, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If systolic pressure is low, call the clinic\",\"selectedBody\":\"systolic pressure is low\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-complete-selected-guard\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-complete-authored-guard\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 mmHg, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 mmHg, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":18,\"end\":33},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 mmHg\",\"span\":{\"start\":0,\"end\":16},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 mmHg\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-qualitative-guard-plus-breakfast\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If blood pressure is low, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"selectedRow\":\"If blood pressure is low, call the clinic\",\"selectedBody\":\"blood pressure is low\",\"complete\":false,\"timed\":true}}"),
    JSON.parse("{\"id\":\"I05-different-variable\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If DBP < 90 mmHg, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If DBP < 90 mmHg, call the clinic\",\"selectedBody\":\"DBP < 90 mmHg\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-different-comparator\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP > 90 mmHg, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP > 90 mmHg, call the clinic\",\"selectedBody\":\"SBP > 90 mmHg\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-different-value\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 95 mmHg, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 95 mmHg, call the clinic\",\"selectedBody\":\"SBP < 95 mmHg\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I05-different-unit\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If blood pressure is low, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 kPa, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If blood pressure is low, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":26,\"end\":41},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If blood pressure is low\",\"span\":{\"start\":0,\"end\":24},\"condition\":{\"role\":\"condition\",\"text\":\"blood pressure is low\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 kPa, call the clinic\",\"selectedBody\":\"SBP < 90 kPa\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-qualified-threshold\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":100,\"end\":115},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":98},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-extended-threshold\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":142,\"end\":157},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"span\":{\"start\":0,\"end\":140},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level, call the clinic\",\"selectedBody\":\"SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat and with the arm supported at heart level\",\"complete\":true,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-missing-unit\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":95,\"end\":110},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":93},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90 after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90 after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-decimal-neighbor\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":102,\"end\":117},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":100},\"condition\":{\"role\":\"condition\",\"text\":\"SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"SBP < 90.5 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"B02-buried-comparison\",\"finding\":\"B02\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"_text\":{\"id\":\"direct-warning-text\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":124,\"end\":139},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"span\":{\"start\":0,\"end\":122},\"condition\":{\"role\":\"condition\",\"text\":\"the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\",\"text\":\"SBP < 90 mmHg\"}}}]},\"expected\":{\"selectedRow\":\"If the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat, call the clinic\",\"selectedBody\":\"the recorded comparison SBP < 90 mmHg after resting and before taking the morning dose while seated with both feet flat\",\"complete\":false,\"timed\":false}}"),
    JSON.parse("{\"id\":\"I06-sole-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-qualified-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness on standing\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness on standing\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-selected-wording\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"}],\"i18n\":{\"en\":\"dizziness while standing\",\"th\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness while standing\",\"thai\":\"คลินิกระบุอาการเวียนหัวขณะยืน\"}}"),
    JSON.parse("{\"id\":\"I06-two-distinct-displays\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\",\"display\":\"Eruption of skin\"}]}}]},\"expected\":{\"conflict\":true,\"english\":\"dizziness\",\"thai\":null}}"),
    JSON.parse("{\"id\":\"I06-known-no-display\",\"finding\":\"I06\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"Call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":0,\"end\":15},\"sourceText\":\"Call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"\",\"sourceId\":\"condition-owner\",\"sourceExtensions\":[{\"url\":\"urn:clinic:condition-note\",\"valueString\":\"retain\"}],\"codings\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"}]}}]},\"expected\":{\"conflict\":false,\"english\":\"dizziness\",\"thai\":\"เวียนศีรษะ\"}}"),
  ];

  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    const originalRow = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [native, fresh([row]), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!;
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const text = en.toLowerCase();
      const expected = fixture.expected;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(graph.sourceText).toBe(fixture.graph.sourceText);
      expect(graph.actions).toMatchObject(fixture.graph.actions);
      expect(graph.relations).toMatchObject(fixture.graph.relations!);
      expect(api.nextDueDoses(input, query)).toStrictEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      if (fixture.finding === "I04") {
        expect(text).toContain(expected.phrase!);
        expect(text.match(/do not drive/g)).toHaveLength(1);
        expect(text.match(/breakfast/g)).toHaveLength(1);
        expect(text).not.toContain("drive before breakfast");
      } else if (fixture.finding === "I06") {
        expect(text.match(/call the clinic/g)).toHaveLength(1);
        if (expected.conflict) {
          expect(text).not.toMatch(/dizz|eruption of skin|rash/);
          expect(th).not.toMatch(/เวียนศีรษะ|ผื่น/);
        } else {
          // A bare symptom needs a finite clause; "dizziness persists/worsens" already has one.
          const posture = /(?: while| on) standing$/u.exec(expected.english!)?.[0] ?? "";
          expect(text).toMatch(expected.english!.replace(posture, "") === "dizziness"
            ? new RegExp("\\bif dizziness" + posture + " occurs\\b", "u")
            : new RegExp("\\bif " + expected.english! + "\\b", "u"));
          expect(text.match(/dizz/g)).toHaveLength(1);
          if (expected.thai) expect(th.split(expected.thai)).toHaveLength(2);
          else expect(th).not.toContain("เวียนศีรษะ");
        }
      } else {
        // These selected direct rows keep the complete condition and action.
        // A stale or unrelated reading cannot discharge the live comparison.
        const selected = expected.selectedRow!.toLowerCase();
        expect(text.split(selected)).toHaveLength(2);
        expect(text.match(/call the clinic/g)).toHaveLength(1);
        const condition = graph.relations![0].condition!;
        expect(covered627886(condition, "en", expected.selectedBody)).toBe(expected.complete);
        const inLabel = (selected.match(/sbp < 90 mmhg/g) ?? []).length;
        expect(text.match(/sbp < 90 mmhg/g)).toHaveLength(inLabel + (expected.complete ? 0 : 1));
        if (expected.timed) {
          expect(text.match(/before breakfast/g)).toHaveLength(1);
          expect(text).not.toContain("call the clinic before breakfast");
          expect(text).toContain("sbp < 90 mmhg");
        } else expect(text).not.toContain("breakfast");
      }
      if (fixture.id === "I05-independent-selected-guard" || fixture.id === "I06-sole-display") {
        for (const returned of ["", "Complete clinic wording."]) {
          let calls = 0;
          const provider: NonNullable<NonNullable<ReleaseGraph627484.FormatOptions["i18n"]>["formatLong"]> =
            (context) => {
              calls++;
              expect(context.defaultText).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              expect(context.formatDefault("long")).toBe(en);
              return returned;
            };
          expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
            i18n: { formatLong: provider } })).toBe(returned);
          expect(calls).toBe(1);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(originalRow);
    expect(fixture).toStrictEqual(original);
  });

  const procedures: Array<{
    id: string; source: string;
    expected: { clock: string; span: { start: number; end: number }; choice: boolean; call: boolean };
  }> = [
    JSON.parse("{\"id\":\"B01-governed-or\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 am or 8 pm\",\"expected\":{\"clock\":\"8 am or 8 pm\",\"span\":{\"start\":21,\"end\":33},\"choice\":true,\"call\":false}}"),
    JSON.parse("{\"id\":\"B01-single-clock\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 pm\",\"expected\":{\"clock\":\"8 pm\",\"span\":{\"start\":21,\"end\":25},\"choice\":false,\"call\":false}}"),
    JSON.parse("{\"id\":\"B01-choice-then-call\",\"finding\":\"B01\",\"source\":\"Reinsert the ring at 8 am or 8 pm, then call the clinic\",\"expected\":{\"clock\":\"8 am or 8 pm\",\"span\":{\"start\":21,\"end\":33},\"choice\":true,\"call\":true}}"),
  ];
  for (const fixture of procedures) it(fixture.id, () => {
    const parsed = api.parseSig(fixture.source);
    const original = structuredClone(parsed);
    const inputs = [parsed.meta.canonical.course!, fresh(api.toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const graph = api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      const action = graph.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      const times = action.args.filter(arg => arg.role === api.AdviceArgumentRole.Time);
      expect(action.args.find(arg => arg.role === api.AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(times).toHaveLength(1);
      const expected = fixture.expected;
      expect(times[0]).toMatchObject({ text: expected.clock, relation: api.AdviceRelation.On });
      if (expected.choice) {
        expect(times[0].span).toMatchObject(expected.span);
        expect(fixture.source.slice(expected.span.start, expected.span.end)).toBe(expected.clock);
        expect(times[0].normalized ?? "").not.toMatch(/^(?:08|20):00(?::00)?$/);
        const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.toLowerCase().split("8 am or 8 pm")).toHaveLength(2);
      } else expect(times[0].normalized).toBe("20:00:00");
      expect(graph.actions.filter(frame => frame.predicate.lemma === "call")).toHaveLength(expected.call ? 1 : 0);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  const states: Array<{
    id: string; condition: ReleaseGraph627484.MedicationCondition; r5: ReleaseGraph627484.FhirDosage;
    expected: { english: string; thai?: string; positive?: boolean };
  }> = [
    JSON.parse("{\"id\":\"B03-itching-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have vaginal itching\",\"thai\":\"คันช่องคลอด\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-itching-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have vaginal itching\",\"thai\":\"คันช่องคลอด\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-discharge-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal discharge\",\"text\":\"vaginal discharge\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271939006\",\"display\":\"Vaginal discharge\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have vaginal discharge\",\"thai\":\"ตกขาว\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-discharge-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal discharge\",\"text\":\"vaginal discharge\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271939006\",\"display\":\"Vaginal discharge\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have vaginal discharge\",\"thai\":\"ตกขาว\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-bleeding-positive\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"abnormal vaginal bleeding\",\"text\":\"abnormal vaginal bleeding\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"301822002\",\"display\":\"Abnormal vaginal bleeding\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you have abnormal vaginal bleeding\",\"thai\":\"เลือดออกผิดปกติทางช่องคลอด\",\"positive\":true}}"),
    JSON.parse("{\"id\":\"B03-bleeding-negative\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"abnormal vaginal bleeding\",\"text\":\"abnormal vaginal bleeding\",\"expected\":false,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"301822002\",\"display\":\"Abnormal vaginal bleeding\"}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if you do not have abnormal vaginal bleeding\",\"thai\":\"เลือดออกผิดปกติทางช่องคลอด\",\"positive\":false}}"),
    JSON.parse("{\"id\":\"B03-nominal-fasting-control\",\"finding\":\"B03\",\"condition\":{\"kind\":\"state\",\"name\":\"fasting\",\"text\":\"fasting\",\"expected\":false},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"only if not fasting\"}}"),
    JSON.parse("{\"id\":\"B03-outer-not-control\",\"finding\":\"B03\",\"condition\":{\"kind\":\"not\",\"condition\":{\"kind\":\"state\",\"name\":\"vaginal itching\",\"text\":\"vaginal itching\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"34363003\",\"display\":\"Pruritus of vagina\"}}},\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"expected\":{\"english\":\"unless you have vaginal itching\",\"thai\":\"คันช่องคลอด\"}}"),
  ];
  for (const fixture of states) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    api.setDosageCondition(row, fresh(fixture.condition));
    const originalRow = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [native, fresh([row]), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject(fixture.condition);
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase().split(fixture.expected.english)).toHaveLength(2);
      expect(en.toLowerCase()).not.toContain("not you have");
      if (fixture.expected.thai) {
        const th = api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        const prefix = fixture.condition.kind === "not" ? "เว้นแต่" :
          fixture.expected.positive ? "เฉพาะเมื่อ" : fixture.expected.thai === "คันช่องคลอด"
            ? "เฉพาะเมื่อไม่" : "เฉพาะเมื่อไม่มี";
        expect(th).toContain(prefix + fixture.expected.thai);
      }
      if (fixture.id === "B03-itching-negative") {
        const custom = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
          i18n: { course: { ...course627886, notPrefix: "no ",
            conditionFindingName: () => "reported vaginal itching" } } });
        expect(custom).toContain("only if no reported vaginal itching");
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(originalRow);
    expect(fixture).toStrictEqual(original);
  });
});

describe("FULL6280349120 selected guards, amount wording and companion coverage", () => {
  const api = ReleaseGraph627484;
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const graphs: Array<{
    id: string; finding: string; r5: FhirDosage; graph: CanonicalInstructionGraph;
    expected: { label?: string; action: string; direct: boolean; breakfast?: number; actionPhrase?: string };
  }> = [
    JSON.parse("{\"id\":\"I03-missing-measurement-text\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If low blood pressure, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":23,\"end\":38},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"condition\":{\"role\":\"condition\",\"text\":\"low blood pressure\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"low blood pressure\"}}]},\"expected\":{\"label\":\"low blood pressure\",\"action\":\"call the clinic\",\"direct\":false}}"),
    JSON.parse("{\"id\":\"I03-direct-uncovered\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If low blood pressure, call the clinic\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If low blood pressure, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If low blood pressure, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":23,\"end\":38},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If low blood pressure\",\"span\":{\"start\":0,\"end\":21},\"condition\":{\"role\":\"condition\",\"text\":\"low blood pressure\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"low blood pressure\"}}]},\"expected\":{\"label\":\"low blood pressure\",\"action\":\"call the clinic\",\"direct\":true}}"),
    JSON.parse("{\"id\":\"I03-complete-comparison\",\"finding\":\"I03\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If sbp < 90 mmHg, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":18,\"end\":33},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If sbp < 90 mmHg\",\"span\":{\"start\":0,\"end\":16},\"condition\":{\"role\":\"condition\",\"text\":\"sbp < 90 mmHg\",\"measurement\":{\"kind\":\"measurement\",\"name\":\"sbp\",\"operation\":\"lt\",\"value\":90,\"unit\":\"mmHg\"},\"normalized\":\"sbp < 90 mmHg\"}}]},\"expected\":{\"label\":\"sbp < 90 mmHg\",\"action\":\"call the clinic\",\"direct\":false}}"),
    JSON.parse("{\"id\":\"I05-direct-separate-action-deadline\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If dizzy, call the clinic before breakfast\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If dizzy, call the clinic before breakfast\"}]}]}}]},\"graph\":{\"sourceText\":\"If dizzy, call the clinic before breakfast\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}},{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"span\":{\"start\":33,\"end\":42}}],\"span\":{\"start\":10,\"end\":42},\"sourceText\":\"call the clinic before breakfast\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy\",\"span\":{\"start\":0,\"end\":8},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"call the clinic\",\"direct\":true,\"breakfast\":2,\"actionPhrase\":\"call the clinic before breakfast\"}}"),
    JSON.parse("{\"id\":\"I05-direct-guard-already-timed\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"direct-warning\",\"text\":\"If dizzy before breakfast, call the clinic\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"If dizzy before breakfast, call the clinic\"}]}]}}]},\"graph\":{\"sourceText\":\"If dizzy before breakfast, call the clinic\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"instruction\",\"predicate\":{\"lemma\":\"call\",\"display\":\"Call\",\"semanticClass\":\"communication\",\"i18n\":{\"th\":\"โทรติดต่อ\"}},\"args\":[{\"role\":\"object\",\"text\":\"the clinic\",\"i18n\":{\"th\":\"คลินิก\"}}],\"span\":{\"start\":27,\"end\":42},\"sourceText\":\"call the clinic\"}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy before breakfast\",\"span\":{\"start\":0,\"end\":25},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"call the clinic\",\"direct\":true,\"breakfast\":1,\"actionPhrase\":\"call the clinic\"}}"),
    JSON.parse("{\"id\":\"I05-replay-separate-action-deadline\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy, do not drive before breakfast\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy, do not drive before breakfast\",\"span\":{\"start\":0,\"end\":39},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":8}},{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"span\":{\"start\":30,\"end\":39}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy\",\"span\":{\"start\":0,\"end\":8},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"do not drive\",\"direct\":false,\"breakfast\":2,\"actionPhrase\":\"do not drive before breakfast\"}}"),
    JSON.parse("{\"id\":\"I05-replay-guard-already-timed\",\"finding\":\"I05\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"graph\":{\"sourceText\":\"If dizzy before breakfast, do not drive\",\"sourceLocale\":\"en\",\"actions\":[{\"force\":\"warning\",\"polarity\":\"negate\",\"predicate\":{\"lemma\":\"drive\",\"display\":\"Drive\",\"semanticClass\":\"activity\",\"i18n\":{\"th\":\"ขับรถ\"}},\"relation\":\"if\",\"sourceText\":\"If dizzy before breakfast, do not drive\",\"span\":{\"start\":0,\"end\":39},\"args\":[{\"role\":\"condition\",\"text\":\"dizzy before breakfast\",\"relation\":\"if\",\"span\":{\"start\":3,\"end\":25}}]}],\"relations\":[{\"kind\":\"if\",\"toActionIndex\":0,\"text\":\"If dizzy before breakfast\",\"span\":{\"start\":0,\"end\":25},\"condition\":{\"role\":\"condition\",\"text\":\"dizzy\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\",\"display\":\"Dizziness\"},\"i18n\":{\"en\":\"dizzy\",\"th\":\"เวียนศีรษะ\"},\"span\":{\"start\":3,\"end\":8}},\"conditionTiming\":{\"role\":\"time\",\"text\":\"breakfast\",\"normalized\":\"CM\",\"relation\":\"before\",\"i18n\":{\"en\":\"breakfast\",\"th\":\"อาหารเช้า\"},\"sourceId\":\"independent-time\",\"sourceExtensions\":[{\"url\":\"urn:clinic:timing-owner\",\"valueString\":\"retain\"}]}}]},\"expected\":{\"action\":\"do not drive\",\"direct\":false,\"breakfast\":1,\"actionPhrase\":\"do not drive\"}}")
  ];
  for (const fixture of graphs) it(fixture.id, () => {
    const original = structuredClone(fixture);
    const row = fresh(fixture.r5);
    (row.extension ??= []).push(api.buildInstructionGraphExtension(fixture.graph)!);
    const saved = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    const r6 = api.projectCanonicalCourse(native).fhirNext;
    const adapter = api.getInstructionActionLocaleAdapter("en");
    const missingHook = fixture.finding === "I03";
    if (missingHook) api.registerInstructionActionLocaleAdapter({ ...adapter, renderConditionMeasurement: undefined });
    try {
      for (const input of [native, fresh([row]), fresh(r6)]) {
        const before = structuredClone(input);
        const member = api.importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(graph.sourceText).toBe(fixture.graph.sourceText);
        expect(graph.relations).toMatchObject(fixture.graph.relations!);
        const text = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const en = text.toLowerCase();
        expect(en.split(fixture.expected.action)).toHaveLength(2);
        if (missingHook) {
          expect(api.getInstructionActionLocaleAdapter("en").renderConditionMeasurement).toBeUndefined();
          expect(en).toContain(fixture.expected.label!.toLowerCase());
          expect(text).toContain("90 mmHg");
          expect(en.match(/sbp\s*<\s*90\s*mmhg/g)).toHaveLength(1);
          expect(en.match(/\b90\b/g)).toHaveLength(1);
          if (fixture.expected.direct) expect(en).toContain(fixture.graph.sourceText.toLowerCase());
        } else {
          expect(en).toContain(fixture.expected.actionPhrase!);
          expect(en.match(/before breakfast/g)).toHaveLength(fixture.expected.breakfast!);
          expect(en.match(/if dizzy before breakfast/g)).toHaveLength(1);
          if (fixture.expected.breakfast === 2) {
            expect(en).toContain(fixture.graph.sourceText.toLowerCase() + " (if dizzy before breakfast)");
          } else expect(en.match(/dizzy/g)).toHaveLength(1);
        }
        expect(input).toStrictEqual(before);
      }
    } finally {
      if (missingHook) api.registerInstructionActionLocaleAdapter(adapter);
    }
    expect(row).toStrictEqual(saved);
    expect(fixture).toStrictEqual(original);
  });

  const views = (source: FhirR6DosageInstruction) => {
    const native = api.importCanonicalCourse(fresh(source));
    return [native, fresh(source), fresh(api.projectCanonicalCourse(native).fhirNext)];
  };
  const boundaries: Array<{
    id: string; r6: FhirR6DosageInstruction; expected: { whole: string | null; event: string | null };
  }> = [
    JSON.parse("{\"id\":\"I06-display-and-whole\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\",\"display\":\"Dialysis session\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"},\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Two hours after the second dialysis session.\"}]}]}}}]},\"expected\":{\"whole\":\"Two hours after the second dialysis session.\",\"event\":\"Dialysis session\"}}"),
    JSON.parse("{\"id\":\"I06-display-only\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\",\"display\":\"Dialysis session\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"}}}]},\"expected\":{\"whole\":null,\"event\":\"Dialysis session\"}}"),
    JSON.parse("{\"id\":\"I06-code-and-whole\",\"finding\":\"I06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"end\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"dialysis\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"hours\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"},\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Two hours after the second dialysis session.\"}]}]}}}]},\"expected\":{\"whole\":\"Two hours after the second dialysis session.\",\"event\":null}}")
  ];
  for (const fixture of boundaries) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const stage = api.importCanonicalCourse(input).stages[0];
      expect(stage.end).toMatchObject({ anchor: "coded-event", displacement: { value: 2, code: "h" },
        contextCode: fixture.r6.step![0].end!.contextCode });
      expect(stage.administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const { whole, event } = fixture.expected;
      if (whole) {
        expect(en.split(whole)).toHaveLength(2);
        expect(en).not.toContain("2 hours after " + whole);
      } else expect(en).not.toContain("second dialysis");
      expect(en.split("2 hours after " + (event ?? "the event"))).toHaveLength(2);
      expect(input).toStrictEqual(before);
    }
  });

  const expressions: Array<{
    id: string; r6: FhirR6DosageInstruction;
    expected: { field: "doseExpression" | "rateExpression"; targets: Array<{ label: string | null; detail: string }> };
  }> = [
    JSON.parse("{\"id\":\"I07-translated-pair\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}},{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Maintenance phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"},{\"label\":\"Maintenance phase\",\"detail\":\"ongoingProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-dose-pair\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}},{\"doseExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Maintenance phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"doseExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"},{\"label\":\"Maintenance phase\",\"detail\":\"ongoingProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-single-translated\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Loading phase\"}]}]}}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":\"Loading phase\",\"detail\":\"initialProtocol\"}]}}"),
    JSON.parse("{\"id\":\"I07-no-roles\",\"finding\":\"I07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"initialProtocol\"}},{\"rateExpression\":{\"language\":\"text/cql\",\"expression\":\"ongoingProtocol\"}}]}]}]},\"expected\":{\"field\":\"rateExpression\",\"targets\":[{\"label\":null,\"detail\":\"initialProtocol\"},{\"label\":null,\"detail\":\"ongoingProtocol\"}]}}")
  ];
  for (const fixture of expressions) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      const en = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const { field, targets } = fixture.expected;
      const kind = field === "doseExpression" ? "dose" : "rate";
      expect(member.amounts).toHaveLength(targets.length);
      let previous = -1;
      targets.forEach(({ label, detail }, i) => {
        const amount = member.amounts![i];
        expect(field === "doseExpression" ? amount.expression : amount.rateExpression)
          .toMatchObject({ language: "text/cql", expression: detail });
        expect(amount.quantity).toBeUndefined();
        expect(en.toLowerCase()).toContain("unevaluated " + kind + " expression: " + detail.toLowerCase());
        expect(en.split(detail)).toHaveLength(2);
        const position = en.indexOf(detail);
        expect(position).toBeGreaterThan(previous);
        if (label) {
          expect(amount.role).toMatchObject(fixture.r6.step![0].component![0].doseAndRate![i].type!);
          expect(en.split(label)).toHaveLength(2);
          expect(en.indexOf(label)).toBeGreaterThan(previous);
          expect(en.indexOf(label)).toBeLessThan(position);
        } else expect(en).not.toMatch(/Loading phase|Maintenance phase|Rate \(/i);
        previous = position;
      });
      expect(input).toStrictEqual(before);
    }
  });

  const audit: Array<{
    id: string; finding: string; r6: FhirR6DosageInstruction;
    expected: { thaiMissing: boolean; englishLabel: string | null; thaiLabel: string | null };
  }> = [
    JSON.parse("{\"id\":\"B04-foreign\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]}]}}}}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Skin beside the dressing\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B04-supplied\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ผิวหนังข้างผ้าปิดแผล\"}]}]}}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"Skin beside the dressing\",\"thaiLabel\":\"ผิวหนังข้างผ้าปิดแผล\"}}"),
    JSON.parse("{\"id\":\"B04-identifier\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\"}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B04-covered-concept\",\"finding\":\"B04\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"g\"}}],\"method\":{\"text\":\"Apply\"},\"site\":{\"reference\":{\"reference\":\"BodyStructure/application-site\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Skin beside the dressing\"}]}]}},\"concept\":{\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"368208006\",\"display\":\"Left upper arm structure\"}]}}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-local-first\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\"}]}}]}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-standard-first\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\"},{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"}]}}]}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-stock\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered\"}]}}]}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B05-supplied\",\"finding\":\"B05\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"},\"type\":{\"coding\":[{\"system\":\"urn:clinic:role\",\"code\":\"prescription\"},{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered after dialysis\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"สั่งให้ใช้หลังฟอกไต\"}]}]}}]}}]}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"Ordered after dialysis\",\"thaiLabel\":\"สั่งให้ใช้หลังฟอกไต\"}}"),
    JSON.parse("{\"id\":\"B06-foreign\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Use the spacer\"}]}]}}]}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-supplied\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"Use the spacer\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้กระบอกพ่นยา\"}]}]}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-primitive-id\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"id\":\"only\"}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B06-language-only\",\"finding\":\"B06\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"puff\"}}],\"_patientInstruction\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/language\",\"valueCode\":\"en\"}]}}]}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B07-foreign\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"First dressing change\"}]}]}}}}]},\"expected\":{\"thaiMissing\":true,\"englishLabel\":\"First dressing change\",\"thaiLabel\":null}}"),
    JSON.parse("{\"id\":\"B07-supplied\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en\"},{\"url\":\"content\",\"valueString\":\"First dressing change\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การเปลี่ยนแผลครั้งแรก\"}]}]}}}}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":\"First dressing change\",\"thaiLabel\":\"การเปลี่ยนแผลครั้งแรก\"}}"),
    JSON.parse("{\"id\":\"B07-identifier\",\"finding\":\"B07\",\"r6\":{\"step\":[{\"component\":[{\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextReference\":{\"reference\":\"Appointment/first-dressing\"}}}]},\"expected\":{\"thaiMissing\":false,\"englishLabel\":null,\"thaiLabel\":null}}")
  ];
  for (const fixture of audit) it(fixture.id, () => {
    for (const input of views(fixture.r6)) {
      const before = structuredClone(input);
      const stage = api.importCanonicalCourse(input).stages[0];
      const member = stage.administrations[0];
      const source = fixture.r6.step![0].component![0];
      expect(member.amounts?.[0].quantity).toMatchObject(source.doseAndRate![0].doseQuantity!);
      if (fixture.finding === "B04") expect(member.siteReference).toMatchObject(source.site!.reference!);
      if (fixture.finding === "B05") expect(member.amounts?.[0].role).toMatchObject(source.doseAndRate![0].type!);
      if (fixture.finding === "B06") {
        expect(member.patientInstruction).toBeUndefined();
        expect(member.provenance?.data).toMatchObject({ _patientInstruction: source._patientInstruction });
      }
      if (fixture.finding === "B07")
        expect(stage.start?.contextReference).toMatchObject(fixture.r6.step![0].start!.contextReference!);
      const { thaiMissing, englishLabel, thaiLabel } = fixture.expected;
      if (englishLabel) expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(englishLabel);
      if (thaiLabel || fixture.finding === "B05" && thaiMissing)
        expect(api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(thaiLabel ?? englishLabel!);
      if (fixture.finding !== "B05") expect(api.hasUntranslatedText(input, "en")).toBe(false);
      expect(api.hasUntranslatedText(input, "th")).toBe(thaiMissing);
      expect(input).toStrictEqual(before);
    }
  });
});

import * as full628888 from "../src/index";

describe("FULL6288888445 selected action and condition wording", () => {
  const A = AdviceArgumentRole, R = AdviceRelation;
  const call = (sourceText: string, start: number): AdviceFrame => ({
    force: AdviceForce.Instruction,
    predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
    args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
    sourceText, span: { start, end: start + sourceText.length }
  });

  function checkGraph(graph: CanonicalInstructionGraph, locale: string,
      check: (text: string, missing: boolean) => void, selected?: string) {
    const original = structuredClone(graph);
    const row = doseRow(graph);
    if (selected !== undefined) row.additionalInstruction = [{
      text: graph.sourceText, _text: translation(locale, selected)
    }];
    const source = copy([row]), saved = structuredClone(source);
    const native = importCanonicalCourse(source);
    for (const input of [native, copy(source), copy(projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
      const retained = member.syntax!.instructionGraph!;
      if (graph.relations) expect(retained.relations).toMatchObject(graph.relations);
      else expect(retained.actions[0].args[1]).toMatchObject(graph.actions[0].args[1]);
      check(formatSig(input, "long", { locale, realizationMode: "normalized" }), hasUntranslatedText(input, locale));
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(saved);
    expect(graph).toStrictEqual(original);
  }

  it("I07 keeps a single measured lead before daily meal and clock anchors", () => {
    for (const [normalized, text, expected] of [
      ["CM", "breakfast every day", "15 minutes before breakfast every day"],
      ["08:00", "08:00 every day", "15 minutes before 08:00 every day"],
      ["CM", "15 minutes before breakfast every day", "15 minutes before breakfast every day"]
    ]) {
      const action = call("", 0);
      action.args.push({ role: A.Time, text, normalized, relation: R.Before, i18n: { en: text },
        quantity: { value: 15, unit: "min" } });
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [action] }, "en", preview => {
        expect(preview).toContain("Call the clinic " + expected);
        expect(preview.match(/15 minutes before/gu)).toHaveLength(1);
      });
    }
  });

  it("I08 separates a follow-up message deadline from the timed systolic threshold", () => {
    const target = "Contact the clinic", predicate = "SBP is below 90 mmHg", guard = "if " + predicate;
    const sourceText = target + " " + guard, end = sourceText.length;
    const graph: CanonicalInstructionGraph = {
      sourceLocale: "en", sourceText, actions: [call(target, 0)],
      relations: [{ kind: R.If, toActionIndex: 0, text: guard, span: { start: target.length + 1, end },
        condition: { role: A.Condition, text: predicate, normalized: "sbp",
          measurement: { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: predicate },
          span: { start: sourceText.indexOf(predicate), end } },
        conditionTiming: { role: A.Time, text: "breakfast", normalized: "CM", relation: R.Before } }]
    };
    const selected = sourceText + " and leave a message before breakfast";
    checkGraph(graph, "en", preview => {
      expect(preview).toContain(selected);
      expect(preview.slice(preview.indexOf(selected) + selected.length))
        .toMatch(/\bif SBP (?:is below|<) 90 mmHg before breakfast\b/iu);
      expect(preview.match(/before breakfast/gu)).toHaveLength(2);
      expect(preview.match(/leave a message/gu)).toHaveLength(1);
    }, selected + ".");
    checkGraph(graph, "en", preview => {
      expect(preview).toContain(sourceText + " before breakfast");
      expect(preview.match(/before breakfast/gu)).toHaveLength(1);
      expect(preview.match(/90 mmHg/gu)).toHaveLength(1);
    }, sourceText + " before breakfast.");
  });

  it("B05 reports an English short tablet beside an authoritative long-only translation", () => {
    const locale = "x-628888-dose";
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
    }] }] };
    const before = structuredClone(input);
    const options = { locale, realizationMode: "normalized" as const };
    const long = "Prendre 1 comprimé chaque jour à 08:00.";
    let calls = 0;
    const registration = { locale, doseUnitLabels: { tab: { short: "cp", long: "comprimé" } },
      formatLong: () => { calls++; return long; } };
    full628888.registerSigLocalization(registration);
    expect(formatSig(input, "short", options)).toBe("1 tab 1x/d 08:00");
    expect(formatSig(input, "long", options)).toBe(long);
    expect(hasUntranslatedText(input, locale)).toBe(true);
    expect(calls).toBe(1);
    full628888.registerSigLocalization({ ...registration, formatShort: () => "1 cp par jour à 08:00" });
    expect(formatSig(input, "short", options)).toBe("1 cp par jour à 08:00");
    expect(hasUntranslatedText(input, locale)).toBe(false);
    expect(calls).toBe(1);
    expect(input).toStrictEqual(before);
  });

  it("B07 prints one patch amount alongside the named Thai target and on its own", () => {
    for (const sourceText of ["แปะ แผ่นยา 1 แผ่น", "แปะ 1 แผ่น"]) {
      const actions = full628888.parseInstructionActions(sourceText);
      const before = structuredClone(actions);
      expect(actions).toHaveLength(1);
      const amounts = actions[0].args.filter(arg => arg.role === A.Amount);
      expect(amounts).toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      const objects = actions[0].args.filter(arg => arg.role === A.Object);
      if (sourceText.includes("แผ่นยา")) expect(objects).toMatchObject([{ text: "แผ่นยา 1 แผ่น" }]);
      else expect(objects).toHaveLength(0);
      const preview = full628888.realizeInstructionGraph({ sourceText, actions }, "th")!;
      expect(preview).toContain("แปะ");
      if (objects.length) expect(preview).toContain("แผ่นยา");
      expect(preview.match(/\d+/gu)).toEqual(["1"]);
      expect(preview).toMatch(/1\s*แผ่น/u);
      expect(actions).toStrictEqual(before);
    }
  });

  function guardedCall(anchor: string, activity: boolean, supplied?: string, timedPredicate?: string): CanonicalInstructionGraph {
    const stem = "If dizziness", offset = activity ? "30 minutes after " : "after ";
    const sourceText = stem + " " + offset + anchor + ", call the clinic.";
    const timingStart = stem.length + 1;
    return {
      sourceText, sourceLocale: "en", actions: [call("call the clinic", sourceText.indexOf("call"))],
      relations: [{ kind: R.If, toActionIndex: 0, span: { start: 0, end: stem.length },
        ...(activity ? {} : { text: stem }),
        condition: { role: A.Condition, text: "dizziness", normalized: "dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: timedPredicate ?? "เวียนศีรษะ" } },
        conditionTiming: {
          role: activity ? A.Activity : A.Time, relation: R.After, text: anchor,
          normalized: activity ? anchor : "CM",
          ...(activity ? { quantity: { value: 30, unit: "min" },
            span: { start: timingStart, end: sourceText.indexOf(",") } } : {}),
          ...(supplied === undefined ? {} : { i18n: { th: supplied } })
        } }]
    };
  }

  it("B08 localizes an exact measured activity and flags only the retained foreign anchor", () => {
    for (const [anchor, selected, expected, missing] of [
      ["cleaning", undefined, "การทำความสะอาด", false],
      ["cleaning", "ทำความสะอาด", "ทำความสะอาด", false],
      ["cleaning the wound", undefined, "ทำความสะอาดแผล", false],
      ["changing the stoma bag", undefined, "changing the stoma bag", true]
    ] as const) {
      checkGraph(guardedCall(anchor, true, selected), "th", (text, untranslated) => {
        expect(text).toContain("คลินิก");
        expect(text).toContain("เวียนศีรษะ");
        expect(text.match(/30\s*นาที/gu)).toHaveLength(1);
        expect(text.replace(/\s+/gu, "")).toContain("30นาทีหลัง" + expected.replace(/\s+/gu, ""));
        if (!missing) expect(text).not.toContain("cleaning");
        expect(untranslated).toBe(missing);
      });
    }
  });

  it("B09 retains a single after-breakfast guard for both complete and partial Thai predicates", () => {
    for (const predicate of ["เวียนศีรษะหลังอาหารเช้า", "เวียนศีรษะ"]) {
      checkGraph(guardedCall("breakfast", false, undefined, predicate), "th", preview => {
        expect(preview).toContain("คลินิก");
        expect(preview.replace(/\s+/gu, "")).toContain("เวียนศีรษะหลังอาหารเช้า");
        expect(preview.match(/อาหารเช้า/gu)).toHaveLength(1);
      });
    }
  });
});

describe("FULL6293349824 direct and measured call guards", () => {
  function callGraph(sourceText: string): CanonicalInstructionGraph {
    const start = sourceText.indexOf("call");
    return { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, sourceText: sourceText.slice(start), span: { start, end: sourceText.length },
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
    }] };
  }

  function checkCall(row: FhirDosage, locale: string, check: (preview: string) => void) {
    const source = copy([row]), before = structuredClone(source);
    const native = importCanonicalCourse(source);
    for (const input of [native, copy(source), copy(projectCanonicalCourse(native).fhirNext)]) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
      check(formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(saved);
    }
    expect(source).toStrictEqual(before);
  }

  function driveGraph(inline: string, edge: string | undefined, timed: boolean): CanonicalInstructionGraph {
    const sourceText = "Do not drive if dizzy" + (timed ? " after breakfast" : "");
    const finding = { role: AdviceArgumentRole.Condition, text: "dizzy" };
    return { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: "Do not drive", span: { start: 0, end: 12 },
      args: [{ ...finding, relation: AdviceRelation.If, i18n: { th: inline } }]
    }], relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy", span: { start: 13, end: 21 },
      condition: { ...finding, ...(edge ? { i18n: { th: edge } } : {}) },
      ...(timed ? { conditionTiming: { role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
        text: "breakfast", normalized: "CM", span: { start: 28, end: sourceText.length } } } : {})
    }] };
  }

  it("FULL6302684421 I10 retains the more specific standing qualification on matching warning fields", () => {
    for (const [inline, edge] of [
      ["เวียนศีรษะ", "เวียนศีรษะขณะยืน"],
      ["เวียนศีรษะขณะยืน", "เวียนศีรษะ"],
      ["เวียนศีรษะขณะยืน", undefined]
    ] as const) {
      checkCall(doseRow(driveGraph(inline, edge, false)), "th", preview => {
        expect(preview).toContain("ห้ามขับรถถ้าเวียนศีรษะขณะยืน");
        expect(preview.match(/เวียนศีรษะ/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 B06 counts the breakfast time in the emitted predicate once", () => {
    for (const phrase of ["เวียนศีรษะหลังอาหารเช้า", "เวียนศีรษะ"]) {
      checkCall(doseRow(driveGraph(phrase, undefined, true)), "th", preview => {
        expect(preview).toContain("ห้ามขับรถถ้าเวียนศีรษะหลังอาหารเช้า");
        expect(preview.match(/อาหารเช้า/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 I11 keeps a translation-only dizziness trigger on a direct call exactly once", () => {
    const source = "If dizzy, call the clinic";
    for (const selected of ["โทรหาคลินิก", "ถ้าเวียนศีรษะ โทรหาคลินิก", "โทรหาคลินิกถ้าเวียนศีรษะ"]) {
      const graph = callGraph(source);
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: 8 },
        condition: { role: AdviceArgumentRole.Condition, text: "", i18n: { th: "เวียนศีรษะ" } } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("th", selected) }];
      checkCall(row, "th", preview => {
        expect(preview).toContain(selected);
        expect(preview.match(/โทรหาคลินิก/gu)).toHaveLength(1);
        expect(preview.match(/ถ้าเวียนศีรษะ/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6300431421 I11 I13 requires the complete display on a singular or repeated coded trigger", () => {
    const source = "If symptoms occur, call the clinic";
    const coding = { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness on standing" };
    for (const leaf of [{ coding }, { codings: ["a", "b"].map(id => ({ id, ...coding })) }]) {
      for (const selected of [source, "If dizziness, call the clinic", "If dizziness on standing, call the clinic"]) {
        const graph = callGraph(source);
        graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
          condition: { role: AdviceArgumentRole.Condition, text: "", ...leaf } }];
        const row = doseRow(graph);
        row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
        checkCall(row, "en", preview => {
          expect.soft(preview.toLowerCase()).toContain(selected.toLowerCase());
          expect.soft(preview.match(/\bcall the clinic\b/giu)).toHaveLength(1);
          expect.soft(preview.match(/\bif dizziness on standing\b/giu) ?? [], preview).toHaveLength(1);
        });
      }
    }
  });

  it("FULL6300431421 I12 retains the aspect through source replay and a direct action row", () => {
    for (const direct of [false, true]) for (const aspect of ["persists", "worsens"] as const) {
      for (const complete of [false, true]) {
        const guard = complete ? "if dizziness " + aspect : "if dizzy";
        const sourceText = "Do not drive " + guard;
        const span = { start: 0, end: sourceText.length };
        const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
          force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, span, sourceText,
          predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } }, args: []
        }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: guard,
          span: { start: sourceText.indexOf("if "), end: sourceText.length },
          condition: { role: AdviceArgumentRole.Condition, text: complete ? "dizziness" : "dizzy",
            normalized: "Dizziness", coding: { system: "http://snomed.info/sct", code: "404640003" }, aspect } }] };
        const row = doseRow(graph);
        if (direct) row.additionalInstruction = [{ text: sourceText, _text: translation("en", sourceText) }];
        checkCall(row, "en", preview => {
          expect.soft(preview.toLowerCase()).toContain(sourceText.toLowerCase());
          expect.soft(preview.match(/do not drive/giu) ?? [], preview).toHaveLength(1);
          expect.soft(preview.match(new RegExp("\\bif dizziness " + aspect + "\\b", "giu")) ?? [], preview)
            .toHaveLength(1);
        });
      }
    }
  });

  it("FULL6294756902 I13 preserves a shared display when the row names only generic symptoms", () => {
    const source = "If symptoms occur, call the clinic";
    const display = "Dizziness on standing";
    for (const selected of [source, "If dizziness on standing, call the clinic"]) {
      const graph = callGraph(source);
      const codings = ["a", "b"].map(id => ({ id, system: "http://snomed.info/sct", code: "404640003", display }));
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
        condition: { role: AdviceArgumentRole.Condition, text: "", codings } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
      checkCall(row, "en", preview => {
        expect(preview.toLowerCase()).toContain(selected.toLowerCase());
        expect(preview.match(/\bcall the clinic\b/giu)).toHaveLength(1);
        expect(preview.match(/\bif dizziness on standing\b/giu)).toHaveLength(1);
      });
    }
  });

  it("I10 keeps a code-only dizziness guard beside a broader row and avoids repeating a named guard", () => {
    const source = "If symptoms occur, call the clinic";
    for (const selected of [source, "If dizziness, call the clinic", "If symptoms occur, call the dizziness clinic"]) {
      const graph = callGraph(source);
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
        condition: { role: AdviceArgumentRole.Condition, text: "",
          coding: { system: "http://snomed.info/sct", code: "404640003" } } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
      checkCall(row, "en", preview => {
        expect(preview.toLowerCase()).toContain(selected.toLowerCase());
        expect(preview.match(/\bcall the\b/giu)).toHaveLength(1);
        expect(preview.match(/\bif dizziness\b/giu)).toHaveLength(1);
      });
    }
  });

  it("B05 retains one standing systolic cutoff in complete and qualitative Thai wording with UCUM mm[Hg]", () => {
    for (const complete of [true, false]) {
      const predicate = complete ? "SBP < 90 mm[Hg] while standing" : "low blood pressure while standing";
      const selected = complete ? "ความดันตัวบนต่ำกว่า 90 มม.ปรอทขณะยืน" : "ความดันต่ำขณะยืน";
      const source = "If " + predicate + ", call the clinic";
      const graph = callGraph(source);
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0,
        span: { start: 0, end: source.indexOf(",") }, text: "If " + predicate,
        condition: { role: AdviceArgumentRole.Condition, text: predicate, normalized: "sbp",
          i18n: { th: selected }, measurement: {
            kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mm[Hg]", text: predicate
          } } }];
      checkCall(doseRow(graph), "th", preview => {
        expect(preview).toContain(selected);
        expect(preview.match(/90/gu)).toHaveLength(1);
        expect(preview).toMatch(/(?:ต่ำกว่า|น้อยกว่า|<)\s*90/u);
        expect(preview).toContain("โทร");
        expect(preview).toContain("คลินิก");
      });
    }
  });
});
