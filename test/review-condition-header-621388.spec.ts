import { buildConditionExtension, isModeledConditionExtension } from "../src/instruction-graph-fhir";
import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, combineMultilingualDosages, evaluateMedicationCondition,
  formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, compareDosages, withPrimitiveTranslation,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirCoding, type FhirDosage, type ParseOptions
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };
function views(course: CanonicalCourse) {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
}
const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

const twiceDailyGargle = /^(?:ปัจจุบัน:\s*)?กลั้วคอ\s*10\s*มิลลิลิตร[^.;\n]*วันละ\s*2\s*ครั้ง/u;

describe("FULL621388 selected conditions and rendered audit ownership", () => {
  it.each(["unless", "if"] as const)("keeps the measured procedure's selected %s polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day
      });
      expect(Boolean(members[0].asNeeded)).toBe(lead === "if");
      if (lead === "if") {
        expect(members[0].syntax?.prn?.reason?.coding)
          .toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        const en = preview(input, "en");
        expect(en).toMatch(/^Gargle\b[^.;]*\b(?:as needed for|if(?: you have)?) pain\b/iu);
        expect(en).not.toMatch(/\bunless\b[^.;]*\bpain\b/iu);
        const th = preview(input, "th");
        expect(th).toMatch(twiceDailyGargle);
        expect(th).toMatch(/ปวด|pain/iu);
      }
      if (lead === "unless") {
        expect(members[0].predicate).toMatchObject({
          kind: "not", condition: { kind: "state", name: "pain", expected: true, text: "pain" }
        });
        expect(preview(input, "en")).toMatch(/^Gargle 10 mL for 30 seconds twice daily unless pain\b/iu);
        const th = preview(input, "th");
        expect(th).toMatch(twiceDailyGargle);
        expect(th).toMatch(/เว้นแต่[^.]*pain/iu);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        for (const pain of [false, true]) {
          const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pain }) };
          expect(nextDueDoses(input, options)).toEqual(pain ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: pain ? 0 : 40, unit: "mL", quantityKind: "scheduled" });
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { tail: "in the evening after 8 PM", scheduled: "every evening at 8 PM", withheld: false },
    { tail: "in the evening at 8 PM", scheduled: "every evening at 8 PM", withheld: true },
    { tail: "after dinner", scheduled: "after dinner", withheld: true }
  ])("keeps $tail at its actual medication-target scope", ({ tail, scheduled, withheld }) => {
    const source = "Take 1 tablet " + scheduled + ". If dizzy, do not take it " + tail;
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(Boolean(member.predicate)).toBe(withheld);
      if (withheld) expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "state", finding: { code: "404640003" } }
      });
      if (tail === "in the evening after 8 PM") {
        expect(member.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        expect(preview(input, "en")).toMatch(/\bif (?:you (?:are|feel) )?dizz(?:y|iness),?\s+do not take it[^.;]*after (?:8 PM|20:00)/iu);
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy: true }) };
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  const local: FhirCoding = { system: "urn:clinic:timing", code: "bedtime", display: "At bedtime" };
  const shorthand: FhirCoding = { system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "QHS" };
  it.each([
    { label: "local first", coding: [local, shorthand], untranslated: false },
    { label: "shorthand first", coding: [shorthand, local], untranslated: false },
    { label: "shorthand only", coding: [shorthand], untranslated: false }
  ])("audits the selected timing wording with $label", ({ coding, untranslated }) => {
    const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: fresh(coding) } } };
    const saved = JSON.stringify(source);
    for (const input of views(importCanonicalCourse(source))) {
      const before = JSON.stringify(input);
      const text = preview(input, "th");
      if (untranslated) expect(text).toContain("At bedtime");
      else { expect(text).not.toContain("At bedtime"); expect(text).toContain("ก่อนนอน"); }
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.code?.coding).toEqual(coding);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps an authored measured delay when the selected Time supplies only its anchor", () => {
    const text = "15 minutes after the first dose";
    for (const label of ["the first dose", "after the first dose", text]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
          text, quantity: { value: 15, unit: "min" }, i18n: { en: label } }]
      }] };
      for (const input of views(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]))) {
        const rendered = preview(input, "en").toLowerCase();
        expect(rendered).toContain(text);
        expect(rendered.match(/15/g)).toHaveLength(1);
      }
    }
  });

  it("keeps the measured lead once with a restricted clock label", () => {
    const anchor = "08:00 only on Mondays", complete = "15 minutes before " + anchor;
    for (const label of [anchor, complete]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before,
          normalized: "08:00", text: label, quantity: { value: 15, unit: "min" }, i18n: { en: label } }]
      }] };
      for (const input of views(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]))) {
        const rendered = preview(input, "en");
        expect(rendered).toContain(complete);
        expect(rendered.match(/15/g)).toHaveLength(1);
      }
    }
  });

  function clinicCall(body: string, condition: NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"],
      translation?: string, retainRelation = false) {
    const call = "Call the clinic", source = call + " if " + body;
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: source,
      actions: [{ force: AdviceForce.Instruction, sourceText: call, span: { start: 0, end: call.length },
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: call.length + 1, end: source.length },
        ...(retainRelation ? { text: "if " + body } : {}), condition }] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    if (translation) row.additionalInstruction = [{ text: source, _text: withPrimitiveTranslation(undefined, "th", translation) }];
    return views(importCanonicalCourse([fresh(row)]));
  }

  it("checks the actual Thai trigger on a translated clinic call", () => {
    for (const label of ["โทรติดต่อคลินิก", "โทรติดต่อคลินิกถ้าผื่นหรือบวม", "โทรติดต่อคลินิกถ้ามีผื่นหรือบวม"]) {
      for (const input of clinicCall("rash or swelling", { operator: "any", operands: [
        { role: AdviceArgumentRole.Condition, text: "rash", i18n: { th: "ผื่น" } },
        { role: AdviceArgumentRole.Condition, text: "swelling", i18n: { th: "บวม" } }
      ] }, label)) {
        const result = preview(input, "th");
        expect(result).toMatch(/(?:^|[.;]\s*)โทรติดต่อคลินิก\s*\(?ถ้า(?:มี)?ผื่น\s*หรือ\s*บวม\)?(?=[.;]|$)/u);
        expect(result.match(/ผื่น|บวม/gu)).toEqual(["ผื่น", "บวม"]);
        expect(hasUntranslatedText(input, "th")).toBe(false);
      }
    }
  });

  it("uses a translated display only when it owns the whole finding", () => {
    const display = "Dizziness while standing", th = "เวียนศีรษะขณะยืน";
    for (const [text, translated] of [["", true], ["", false], [display + " in AM", true]] as const) {
      const coding: FhirCoding = { system: "urn:clinic:findings", code: "dizzy", display };
      if (translated) coding._display = withPrimitiveTranslation(undefined, "th", th);
      for (const input of clinicCall(text || display, { role: AdviceArgumentRole.Condition, text, coding })) {
        expect(preview(input, "th")).toContain(text || (translated ? th : display));
        expect(hasUntranslatedText(input, "th")).toBe(!!text || !translated);
      }
    }
  });

  it("recognizes the same pressure threshold under its full name without covering another measurement", () => {
    const text = "systolic blood pressure is below 90 mmHg";
    for (const name of ["sbp", "systolic blood pressure", "diastolic blood pressure"]) {
      for (const input of clinicCall(text, { role: AdviceArgumentRole.Condition, text,
        measurement: { kind: "measurement", name, operation: "lt", value: 90, unit: "mmHg", text }
      }, undefined, true)) {
        expect(preview(input, "en").match(/90/g)).toHaveLength(name === "diastolic blood pressure" ? 2 : 1);
      }
    }
  });

  it("inflects both observation names when a plural verb closes two symptoms", () => {
    for (const body of ["headaches and nausea persist", "headaches persist and nausea persists"]) {
      for (const input of views(parseSig("Take 1 tablet daily only when " + body).meta.canonical.course!)) {
        const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        for (const first of [false, true]) for (const second of [false, true])
          expect(evaluateMedicationCondition(predicate, { "headaches persist": first, "nausea persists": second }))
            .toBe(first && second);
      }
    }
  });

  it("keeps a timed guard with the selected clinic call in a longer instruction", () => {
    const source = "If dizzy, call the clinic", start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction, sourceText: source.slice(start), span: { start, end: source.length },
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If dizzy", span: { start: 0, end: 8 },
        condition: { role: AdviceArgumentRole.Condition, text: "dizzy" },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM",
          relation: AdviceRelation.Before } }] };
    for (const selected of ["Sit down. " + source, source + ". Sit down", "Sit down. " + source + ". Rest"]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
        extension: [buildInstructionGraphExtension(graph)!],
        additionalInstruction: [{ text: source, _text: withPrimitiveTranslation(undefined, "en", selected) }] };
      for (const input of views(importCanonicalCourse([row]))) {
        const rendered = preview(input, "en").toLowerCase();
        expect(rendered).toMatch(/if dizzy, call the clinic\s*\([^)]*before breakfast\)/u);
        expect(rendered.match(/sit down|call the clinic|rest/gu)).toEqual(
          selected.toLowerCase().match(/sit down|call the clinic|rest/gu));
        expect(rendered.match(/breakfast/gu)).toHaveLength(1);
      }
    }
  });

  it.each([false, true])("audits actual uncoded graph condition wording, translated=%s", translated => {
    const body = "menstrual bleeding is present";
    const source = "If " + body + ", call the clinic.";
    const start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "ติดต่อ" } },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start, end: source.length - 1 }, sourceText: "call the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        span: { start: 0, end: 3 + body.length },
        condition: { role: AdviceArgumentRole.Condition, text: body, conceptId: "menstruation-present",
          span: { start: 3, end: 3 + body.length }, ...(translated ? { i18n: { th: "มีเลือดประจำเดือน" } } : {}) }
      }] };
    const sourceDose: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    const saved = JSON.stringify(sourceDose);
    for (const input of views(importCanonicalCourse(sourceDose))) {
      const before = JSON.stringify(input);
      expect(preview(input, "th")).toContain(translated ? "มีเลือดประจำเดือน" : body);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      const retained = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(retained).toMatchObject({ text: body, conceptId: "menstruation-present" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(sourceDose)).toBe(saved);
  });
});


describe("complete typed conditions across fresh projections", () => {
  const dizziness = { system: "http://snomed.info/sct", code: "404640003" };
  const nausea = { ...dizziness, code: "422587007" };
  const role = AdviceArgumentRole.Condition as const;
  const name = "dizziness";
  const state = { kind: "state", text: name, name, expected: true } as const;
  type Predicate = Parameters<typeof evaluateMedicationCondition>[0];
  const course = (predicate: Predicate): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], predicate
  }] }] });

  it("uses the plural observation for chills with a shared persistence guard", () => {
    for (const term of ["chills", "palpitations"]) for (const body of [term + " or fever persist", term + " persist or fever persists"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + body);
      for (const input of views(parsed.meta.canonical.course!)) {
        const options = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          evaluateCondition: (condition: Predicate) =>
            evaluateMedicationCondition(condition, { [term + " persist"]: true, "fever persists": false }) };
        expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      }
    }
  });

  it("distinguishes the observation name from an additional posture qualifier", () => {
    for (const text of [name, "dizziness while standing"]) for (const input of views(course({ ...state, text, finding: dizziness }))) {
      expect(preview(input, "th")).toContain("เวียนศีรษะ");
      if (text !== name) expect(preview(input, "th")).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(text !== name);
    }
  });

  it("compares a single registered wording Coding identically on either carrier", () => {
    const r6 = (value: Predicate) => fresh(projectCanonicalCourse(course(value)).fhirNext);
    const plain = r6(state);
    for (const coding of [{ coding: dizziness }, { codings: [dizziness] }, { codings: [dizziness, dizziness] }]) {
      const coded = r6({ ...state, wording: { role, text: name, ...coding } });
      expect(compareDosages(coded, plain).status).toBe("equivalent");
      expect(compareDosages(plain, coded).status).toBe("equivalent");
      expect(compareDosages(coded, plain, { policy: { unknownContent: "exact" } }).status).toBe("different");
    }
    const extra = r6({ ...state, wording: { role, text: name, codings: [dizziness, nausea] } });
    expect(compareDosages(extra, plain).status).toBe("indeterminate");
  });

  it("does not merge different observations carrying the same local finding", () => {
    const order = (text: string) => fresh(projectCanonicalCourse(course({
      ...state, text, name: text,
      finding: { system: "urn:clinic", code: "rash" },
      wording: { role, text }
    })).fhirNext);
    const shower = order("rash after showering"), exercise = order("rash after exercise");
    expect(importCanonicalCourse(shower).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", name: "rash after showering" });
    expect(compareDosages(shower, exercise).status).toBe("indeterminate");
    expect(combineMultilingualDosages({ en: shower, th: exercise }).ok).toBe(false);
    expect(combineMultilingualDosages({ th: exercise, en: shower }).ok).toBe(false);
    expect(combineMultilingualDosages({ en: shower, th: fresh(shower) }).ok).toBe(true);
  });

  it("keeps different lateralized wording codes under the same broad eye finding", () => {
    const eye = (code: string) => fresh(projectCanonicalCourse(course({ ...state, name: "eye pain", text: "eye pain",
      finding: { system: "urn:clinic", code: "eye-pain" },
      wording: { role, text: "eye pain", coding: { system: "urn:clinic", code } }
    })).fhirNext);
    const left = eye("left-eye-pain"), right = eye("right-eye-pain");
    expect(compareDosages(left, right).status).toBe("indeterminate");
    expect(compareDosages(right, left, { policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(compareDosages(left, eye("left-eye-pain")).status).toBe("equivalent");
  });

  const pressure = { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg",
    text: "SBP < 90 mmHg" } as const;
  it("resolves the registered observation only after the exact key", () => {
    expect(evaluateMedicationCondition(pressure, { "systolic blood pressure": 85 })).toBe(true);
    expect(evaluateMedicationCondition(pressure, { sbp: 94, "systolic blood pressure": 85 })).toBe(false);
    expect(evaluateMedicationCondition(pressure, { SBP: 92, sbp: 85 })).toBe(false);
    expect(evaluateMedicationCondition({ ...pressure, name: "Clinic" }, { clinic: 85 })).toBeUndefined();
  });

  it("distinguishes an omitted measurement display from an unmodeled child", () => {
    const wire = buildConditionExtension({ role, text: "pressure", measurement: { ...pressure, text: "" } });
    expect(isModeledConditionExtension(wire)).toBe(true);
    const node = wire.extension!.find(field => field.url === "measurement")!;
    node.id = "qualifier";
    expect(isModeledConditionExtension(wire)).toBe(false);
    delete node.id;
    node.extension!.push({ url: "posture", valueString: "standing" });
    expect(isModeledConditionExtension(wire)).toBe(false);
  });

  function call(condition: NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"], text?: string) {
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
      sourceText: "", args: [], span: { start: 0, end: 0 }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text, condition }] };
    return views(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]));
  }

  it("preserves the posture and separately typed persistence within one OR guard", () => {
    const operands = [{ role, text: name, coding: dizziness, i18n: { th: "เวียนศีรษะ" }, aspect: "persists" as const },
      { role, text: "nausea", coding: nausea, i18n: { th: "คลื่นไส้" } }];
    const body = "if dizziness while standing or nausea";
    for (const input of call({ operator: "any", operands }, body)) {
      expect(preview(input, "th")).toContain("while standing");
      expect(preview(input, "th")).toContain("ยังเวียนศีรษะ หรือ คลื่นไส้");
      expect(preview(input, "en").match(/persists/g)).toHaveLength(1);
    }
    for (const input of call({ operator: "any", operands }, "if dizziness while standing persists or nausea"))
      expect(preview(input, "en").match(/persists/g)).toHaveLength(1);
  });

  it("retains a dialysis qualifier supplied only by the OR node once", () => {
    const operands = [{ role, text: name, coding: dizziness, i18n: { th: "เวียนศีรษะ" } },
      { role, text: "nausea", coding: nausea, i18n: { th: "คลื่นไส้" } }];
    const body = "dizziness or nausea", text = body + " after dialysis";
    const daily = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
    };
    const rows = [text, body, undefined].map(qualifier => {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
        sourceText: "", args: [], span: { start: 0, end: 0 }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { operator: "any", operands, text: qualifier } }] };
      return [{ ...daily, extension: [buildInstructionGraphExtension(graph)!] }];
    });
    expect(compareDosages(rows[0], rows[1]).status).toBe("different");
    expect(compareDosages(rows[1], rows[2]).status).toBe("equivalent");
    for (const label of [undefined, "If " + body, "if " + text]) for (const input of call({ operator: "any", operands, text }, label)) {
      expect(preview(input, "en")).toMatch(/dizziness or nausea after dialysis/i);
      expect(preview(input, "th")).toMatch(/เวียนศีรษะ หรือ คลื่นไส้|dizziness or nausea/i);
      expect(preview(input, "en").match(/after dialysis/g)).toHaveLength(1);
      expect(preview(input, "th").match(/after dialysis/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
    for (const input of call({ operator: "any", operands, text: body })) {
      expect(preview(input, "th")).toContain("เวียนศีรษะ หรือ คลื่นไส้");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("retains the onset observation while finding the rash with its article or subject", () => {
    for (const name of ["a rash develops", "you develop a rash", "a rash occurs"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + name);
      for (const input of views(parsed.meta.canonical.course!)) {
        const condition = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        expect(condition).toMatchObject({ kind: "state", name, text: name,
          finding: { system: "http://snomed.info/sct", code: "271807003" }, wording: { text: name } });
        expect(evaluateMedicationCondition(condition, { rash: true, [name]: false })).toBe(false);
        expect(evaluateMedicationCondition(condition, { rash: false, [name]: true })).toBe(true);
        expect(preview(input, "en")).toContain(name);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
    }
  });

  it("flags the retained Thai pressure abbreviation in English while allowing neutral units", () => {
    for (const unit of ["มม.ปรอท", "mmHg", "mm[Hg]"]) {
      const source = course({ ...pressure, unit, text: "SBP < 90 " + unit });
      for (const input of views(source)) {
        expect(preview(input, "en")).toContain("< 90 " + unit);
        expect(hasUntranslatedText(input, "en")).toBe(unit === "มม.ปรอท");
      }
    }
  });

  it("renders a translated pressure name with its live cutoff exactly once", () => {
    const th = "ความดันโลหิตตัวบน";
    for (const input of call({ role, text: pressure.text, measurement: pressure, i18n: { th } })) {
      expect(preview(input, "th")).toContain(th + " < 90 mmHg");
      expect(preview(input, "th").match(/90/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("uses a complete translated comparison even for a locally named unit", () => {
    const text = "pain score > 7 points", th = "คะแนนความปวดมากกว่าเจ็ดคะแนน";
    const _valueString = withPrimitiveTranslation(undefined, "th", th);
    for (const input of call({ role, text: "", measurement: { kind: "measurement", name: "pain score",
      operation: "gt", unit: "points", value: 7, text }, sourceExtensions: [{ url: "measurement",
        extension: [{ url: "text", valueString: text, _valueString }] }] })) {
      expect(preview(input, "th")).toContain(th);
      expect(preview(input, "th")).not.toContain("points");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("recognizes a translated complete cutoff and still qualifies a translated observation name", () => {
    for (const text of ["SBP", "SBP < 90 mmHg"]) {
      const translated = "the top blood pressure number" + (text === "SBP" ? "" : " is below ninety millimeters of mercury");
      const _valueString = withPrimitiveTranslation(undefined, "en-GB", translated);
      for (const input of call({ role, text: "", measurement: { kind: "measurement", name: "sbp",
        operation: "lt", unit: "mmHg", value: 90, text }, sourceExtensions: [{ url: "measurement",
          extension: [{ url: "text", valueString: text, _valueString }] }] })) {
        expect(preview(input, "en-GB")).toBe("Call if " + translated + (text === "SBP" ? " < 90 mmHg." : "."));
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
      }
    }
  });
});

describe("FULL621511 shared typed medication guard qualifiers", () => {
  it.each([
    { body: "rash or itching persists", keys: ["rash persists", "itching persists"], aspects: ["persists", "persists"], thai: "ยังมีผื่น หรือ ยังคัน" },
    { body: "rash or itching worsens", keys: ["rash worsens", "itching worsens"], aspects: ["worsens", "worsens"], thai: "ผื่นมากขึ้น หรือ คันมากขึ้น" },
    { body: "rash develops or itching persists", keys: ["rash develops", "itching persists"], aspects: [undefined, "persists"], thai: "rash develops หรือ ยังคัน" },
    { body: "rash or itching", keys: ["rash", "itching"], aspects: [undefined, undefined], thai: "มีผื่น หรือ คัน" }
  ])("retains qualifier scope in the shared guard for $body", ({ body, keys, aspects, thai }) => {
    const source = "Take 1 tablet daily only when " + body;
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      const predicate = member.predicate;
      expect(predicate).toMatchObject({ kind: "any" });
      if (predicate?.kind !== "any") throw new Error("Expected selected medication disjunction");
      expect(predicate.conditions).toHaveLength(2);
      expect(predicate.conditions.map(condition => condition.kind === "state" ? condition.wording?.aspect : undefined)).toEqual(aspects);
      for (const condition of predicate.conditions) expect(condition).toMatchObject({ kind: "state", expected: true });
      expect(predicate.conditions.map(condition => condition.kind === "state" ? condition.name : undefined)).toEqual(keys);
      for (const left of [false, true]) for (const right of [false, true]) {
        const state = { [keys[0]]: left, [keys[1]]: right };
        const options = { ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, state) };
        expect(nextDueDoses(input, options)).toEqual(left || right ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: left || right ? 2 : 0, unit: "tab" });
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (aspects[0] === "persists") expect(english).toMatch(/\brash(?: persists)? or itching persists\b/iu);
      else if (aspects[0] === "worsens") expect(english).toMatch(/\brash(?: worsens)? or itching worsens\b/iu);
      else expect(english).toContain(body);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      if (aspects[0]) {
        expect(predicate.conditions[0]).toMatchObject({ kind: "state", text: "rash" });
        const observations = { rash: true, [keys[0]]: false, [keys[1]]: false };
        expect(evaluateMedicationCondition(predicate, observations)).toBe(false);
        const options = { ...query,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, observations) };
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL621621 counted events and complete temporal ownership", () => {
  const eventQuery = { ...query, limit: 4, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" } };
  const activityOptions = { instructionConceptMap: { physiotherapy: {
    role: AdviceArgumentRole.Activity, display: "physiotherapy",
    coding: { system: "https://example.test/procedures", code: "physiotherapy" },
    i18n: { en: "physiotherapy", th: "กายภาพบำบัด" }
  } } };
  it.each([
    { end: "physiotherapy", anchor: "coded-event" },
    { end: "physiotherapy ends", anchor: "unresolved" }
  ])("keeps an authored $anchor course end beside NEXT meal positions", ({ end, anchor }) => {
    const source = "Take 1 tablet the next day before meals until " + end;
    const parsed = parseSig(source, activityOptions), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["AC"]);
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.phaseEnd).toMatchObject({ anchor, description: "until " + end });
      expect(course.stages[0].start).toMatchObject({
        anchor: "treatment-day-start", displacement: { value: 1, unit: "d" }
      });
      const english = preview(input, "en");
      expect(english).not.toContain("for 1 day");
      expect(english).toContain("until " + end);
      expect(() => nextDueDoses(input, eventQuery)).toThrow(/requires a treatment-start offset/);
      expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/requires a treatment-start offset/);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("retains twice every meal as an authored per-event count without a daily interval", () => {
    for (const phrase of ["twice every meal", "twice per meal"]) {
      const source = "Take 1 tablet " + phrase, parsed = parseSig(source), saved = structuredClone(parsed);
      for (const input of views(parsed.meta.canonical.course!)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.period).toBeUndefined();
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        for (const locale of ["en", "th"]) expect(preview(input, locale).toLowerCase()).toContain(phrase);
        expect(nextDueDoses(input, eventQuery)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
          durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/no executable frequency/);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(saved);
    }
  });

  it("preserves the selected daily interval of a named breakfast count", () => {
    for (const connector of ["every", "per"]) {
      const parsed = parseSig("Take 1 tablet twice " + connector + " breakfast");
      for (const input of views(parsed.meta.canonical.course!)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, anchors: ["CM"]
        });
        // One breakfast clock cannot locate two independent administrations.
        // Keep the useful authored suggestion; execution must not count one.
        expect(preview(input, "en")).toMatch(/twice daily.*breakfast/iu);
        expect(preview(input, "th")).toMatch(/วันละ 2 ครั้ง.*อาหารเช้า/u);
        expect(() => nextDueDoses(input, eventQuery))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(() => nextDueDosesDetailed(input, eventQuery))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
          durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(before);
      }
    }
  });

  it.each([
    { events: "breakfast", anchors: [["ACM"], ["PCM"]], clocks: ["08:00"], total: 2 },
    { events: "breakfast and dinner", anchors: [["ACM", "ACV"], ["PCM", "PCV"]], clocks: ["08:00", "18:00"], total: 4 }
  ])("keeps the complete $events list in both unmeasured alternatives", ({ events, anchors, clocks, total }) => {
    const source = "Take 1 tablet before or after " + events, parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual(anchors);
      expect(members.map(member => [member.amounts[0].quantity?.value, member.amounts[0].quantity?.unit]))
        .toEqual([[1, "tab"], [1, "tab"]]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      for (const [memberIndex, member] of members.entries()) {
        const choice = member.choice!;
        const selectedClocks = memberIndex === 0
          ? clocks.length === 1 ? ["07:30"] : ["07:30", "17:30"]
          : clocks.length === 1 ? ["08:30"] : ["08:30", "18:30"];
        const options = { ...eventQuery, limit: clocks.length * 2,
          eventClock: { ACM: "07:30", PCM: "08:30", ACV: "17:30", PCV: "18:30" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, options)).toEqual([1, 2].flatMap(day =>
          selectedClocks.map(clock => "2027-01-0" + day + "T" + clock + ":00+00:00")));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = preview(input, locale);
        expect(text).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
        expect(text).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
        const choicePrefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        const alternatives = (text.split(choicePrefix)[1] ?? "").split(/\.\s/u, 1)[0]
          .split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect.soft(alternatives).toHaveLength(2);
        for (const option of alternatives) {
          expect.soft(option.trim()).toMatch(locale === "en" ? /^take\s+1\s+tablet\b/iu : /^(?:ปัจจุบัน:\s*)?รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด/u);
          const amounts = option.match(locale === "en" ? /\d+(?:\.\d+)?\s+tablets?\b/giu : /\d+(?:\.\d+)?\s*เม็ด/gu);
          expect.soft(amounts?.map(value => value.replace(/\s+/gu, ""))).toEqual([locale === "en" ? "1tablet" : "1เม็ด"]);
        }
        expect.soft(alternatives[0]).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
        expect.soft(alternatives[1]).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
        if (clocks.length === 2) {
          expect.soft(alternatives[0]).toContain(locale === "en" ? "before dinner" : "ก่อนอาหารเย็น");
          expect.soft(alternatives[1]).toContain(locale === "en" ? "after dinner" : "หลังอาหารเย็น");
        }
        if (clocks.length === 2) {
          expect(text).toContain(locale === "en" ? "before dinner" : "ก่อนอาหารเย็น");
          expect(text).toContain(locale === "en" ? "after dinner" : "หลังอาหารเย็น");
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("retains a complete configured qualified meal list as one authored alternative", () => {
    const source = "Take 1 tablet before or after breakfast and dinner with milk";
    const parsed = parseSig(source, { instructionConceptMap: { "dinner with milk": {
      role: AdviceArgumentRole.MealState, code: "dinner-with-milk", display: "dinner with milk"
    } } });
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(preview(input, "en").toLowerCase()).toContain("before or after breakfast and dinner with milk");
      expect(nextDueDoses(input, eventQuery)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/no executable frequency/);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["exercise ends", "exercise"])("keeps the fronted %s adjunct with Call", event => {
    const source = "Take 1 tablet daily, before " + event + " call your doctor", parsed = parseSig(source);
    const saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      const en = preview(input, "en");
      expect(en).toMatch(new RegExp("before " + event + "[, ]+call your doctor", "iu"));
      expect(en).not.toMatch(/\. Ends\b/u);
      expect(nextDueDoses(input, { ...eventQuery, limit: 2 })).toEqual([
        "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL621755 value-equivalent targets and leading measured choices", () => {
  it.each([
    { standing: "08:00", target: "08:00:00.0", matched: true },
    { standing: "08:00:00.5", target: "08:00:00.500", matched: true },
    { standing: "08:00:00.5", target: "08:00:00.125", matched: false },
    { standing: "08:00", target: "08:00:30", matched: false }
  ])("binds $target to $standing by clock value", ({ standing, target, matched }) => {
    const source = "Take 1 tablet at " + standing + " daily for 2 days. Hold " + target + " if dizzy.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(Boolean(members[0].predicate)).toBe(matched);
      for (const dizzy of [false, true]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy }) };
        const due = nextDueDoses(input, options);
        expect(due).toHaveLength(matched && dizzy ? 0 : 2);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: matched && dizzy ? 0 : 2, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    { phrase: "30 minutes before or after breakfast", offsets: [30, 30], clocks: ["07:30", "08:30"] },
    { phrase: "before or 30 minutes after breakfast", offsets: [undefined, 30], clocks: ["08:00", "08:30"] }
  ])("keeps the two displacement owners in $phrase", ({ phrase, offsets, clocks }) => {
    const parsed = parseSig("Take 1 tablet " + phrase), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual(offsets);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      members.forEach((member, index) => {
        const choice = member.choice!;
        const options = { ...query, eventClock: { CM: "08:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, options)).toEqual([1, 2].map(day =>
          "2027-01-0" + day + "T" + clocks[index] + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      });
      expect(preview(input, "en")).toContain("30 minutes");
      expect(preview(input, "th")).toContain("30 นาที");
      const enPreview = preview(input, "en"), thPreview = preview(input, "th");
      const measuredBefore = offsets[0] === 30;
      expect(enPreview).toContain(measuredBefore ? "30 minutes before breakfast" : "30 minutes after breakfast");
      if (measuredBefore && offsets[1] === 30) expect(enPreview).toContain("30 minutes after breakfast");
      else expect(enPreview).not.toContain(measuredBefore ? "30 minutes after breakfast" : "30 minutes before breakfast");
      expect(enPreview).toContain(measuredBefore ? "after breakfast" : "before breakfast");
      expect(thPreview).toContain(measuredBefore ? "ก่อนอาหารเช้า 30 นาที" : "หลังอาหารเช้า 30 นาที");
      if (measuredBefore && offsets[1] === 30) expect(thPreview).toContain("หลังอาหารเช้า 30 นาที");
      else expect(thPreview).not.toContain(measuredBefore ? "หลังอาหารเช้า 30 นาที" : "ก่อนอาหารเช้า 30 นาที");
      expect(thPreview).toContain(measuredBefore ? "หลังอาหารเช้า" : "ก่อนอาหารเช้า");
      expect(enPreview).toBe(measuredBefore
        ? "Choose one: Take 1 tablet orally 30 minutes before breakfast or Take 1 tablet orally 30 minutes after breakfast."
        : "Choose one: Take 1 tablet orally before breakfast or Take 1 tablet orally 30 minutes after breakfast.");
      expect(thPreview).toMatch(measuredBefore
        ? /^เลือกอย่างใดอย่างหนึ่ง: (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด ก่อนอาหารเช้า 30 นาที(?:[.;]| หรือ )/u
        : /^เลือกอย่างใดอย่างหนึ่ง: (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด ก่อนอาหารเช้า(?:[.;]| หรือ )/u);
      expect(thPreview).toMatch(/ หรือ (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด หลังอาหารเช้า 30 นาที(?:[.;]|$)/u);
      expect(thPreview.match(/ หรือ /gu) ?? []).toHaveLength(1);
      expect(thPreview).not.toContain(" และ ");
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("keeps a leading measure with an authored qualified shared event", () => {
    const source = "Take 1 tablet 30 minutes before or after breakfast with milk";
    const parsed = parseSig(source, { instructionConceptMap: { "breakfast with milk": {
      role: AdviceArgumentRole.MealState, code: "breakfast-with-milk", display: "breakfast with milk"
    } } });
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.choice).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(preview(input, "en")).toContain("30 minutes before or after breakfast with milk");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL621954 strict measured withholding target", () => {
  it.each([
    { wording: "more than 30 minutes", withheld: [false, true] },
    { wording: "at least 30 minutes", withheld: [true, true] },
    { wording: "less than 1 hour", withheld: [true, false] },
    { wording: "at most 1 hour", withheld: [true, true] }
  ])("keeps the exact boundary of $wording before breakfast", ({ wording, withheld }) => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast. Hold the dose " +
      wording + " before breakfast if dizzy.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .filter(member => member.choice);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 1]);
      for (const [index, member] of members.entries()) for (const dizzy of [false, true]) {
        const choice = member.choice!;
        const options = { ...query, eventClock: { CM: "08:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        const expected = dizzy && withheld[index] ? [] : [1, 2].map(day =>
          "2027-01-0" + day + "T" + (index === 0 ? "07:30" : "07:00") + ":00+00:00");
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL622223 normalized shared persistence observation keys", () => {
  it.each(["persists", "PERSISTS"])("keeps both selected observation operands for %s", suffix => {
    const source = "Take 1 tablet daily only when rash or itching " + suffix;
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "any", conditions: [
        { kind: "state", name: "rash persists" }, { kind: "state", name: "itching persists" }
      ] });
      for (const observations of [
        { "rash persists": true, "itching persists": false },
        { "rash persists": false, "itching persists": true }
      ]) {
        expect(evaluateMedicationCondition(member.predicate!, observations)).toBe(true);
        const selected = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, observations) };
        expect(nextDueDoses(input, selected)).toHaveLength(2);
      }
      expect(evaluateMedicationCondition(member.predicate!, { "rash persists": false, "itching persists": false })).toBe(false);
      expect(evaluateMedicationCondition(member.predicate!, { rash: true, itching: true })).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });
});

describe("FULL622901 selected persistence finding identity", () => {
  const sourceCases = [
  {
    "id": "shared-or",
    "source": "Take 1 tablet daily only when rash or itching persists",
    "operator": "any"
  },
  {
    "id": "explicit-or",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any"
  },
  {
    "id": "shared-and",
    "source": "Take 1 tablet daily only when rash and itching persists",
    "operator": "all"
  },
  {
    "id": "explicit-and",
    "source": "Take 1 tablet daily only when rash persists and itching persists",
    "operator": "all"
  },
  {
    "id": "exact-coded-override",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any",
    "options": {
      "prnReasonMap": {
        "rash persists": {
          "text": "rash persists",
          "coding": {
            "system": "urn:clinic:findings",
            "code": "persistent-rash",
            "display": "Clinic persistent rash"
          }
        }
      }
    }
  },
  {
    "id": "exact-uncoded-override",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any",
    "options": {
      "prnReasonMap": {
        "rash persists": {
          "text": "rash persists"
        }
      }
    }
  }
];
  const sourceViews = (source: string, options?: ParseOptions) => {
    const parsed = parseSig(source, options);
    return { parsed, inputs: [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)] };
  };
  it.each(["or", "and"] as const)("keeps explicit and shared %s persistence clinically equivalent", connector => {
    const shared = sourceCases.find(item => item.id === "shared-" + connector)!;
    const explicit = sourceCases.find(item => item.id === "explicit-" + connector)!;
    const left = sourceViews(shared.source), right = sourceViews(explicit.source);
    const originals = structuredClone([left, right]);
    for (let index = 0; index < left.inputs.length; index++) {
      for (const input of [left.inputs[index], right.inputs[index]]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: connector === "or" ? "any" : "all", conditions: [
          { kind: "state", name: "rash persists", expected: true,
            wording: { aspect: "persists", coding: { system: "http://snomed.info/sct",
              code: "271807003", display: "Eruption of skin" } } },
          { kind: "state", name: "itching persists", expected: true,
            wording: { aspect: "persists", coding: { system: "http://snomed.info/sct",
              code: "418363000", display: "Itching of skin" } } }
        ] });
        if (!member.predicate || !("conditions" in member.predicate))
          throw new Error("Expected selected Boolean persistence guard");
        // Preserve the established storage contract while comparing its typed meaning.
        expect(member.predicate.conditions.map(condition => {
          if (condition.kind !== "state") throw new Error("Expected selected persistence state");
          return { present: Object.prototype.hasOwnProperty.call(condition, "finding"),
            value: condition.finding };
        })).toStrictEqual(input === left.inputs[index] ? [
          { present: true, value: { system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin" } },
          { present: false, value: undefined }
        ] : [{ present: false, value: undefined }, { present: false, value: undefined }]);
        for (const first of [false, true]) for (const second of [false, true]) {
          expect(evaluateMedicationCondition(member.predicate!, { "rash persists": first, "itching persists": second }))
            .toBe(connector === "or" ? first || second : first && second);
        }
      }
      const comparison = compareDosages(left.inputs[index], right.inputs[index], { mode: "clinical" });
      expect(comparison).toEqual({ status: "equivalent", differences: [] });
      const a = importCanonicalCourse(left.inputs[index]).stages[0].administrations[0].predicate!;
      const b = importCanonicalCourse(right.inputs[index]).stages[0].administrations[0].predicate!;
      if (!("conditions" in a) || !("conditions" in b)) throw new Error("Expected selected Boolean persistence guard");
      expect(a.conditions[0]).toMatchObject({ text: "rash" });
      expect(b.conditions[0]).toMatchObject({ text: "rash persists" });
    }
    expect([left, right]).toStrictEqual(originals);
  });
  it.each(["exact-coded-override", "exact-uncoded-override"])("keeps %s ahead of selected morphology", id => {
    const fixture = sourceCases.find(item => item.id === id)!;
    const observed = sourceViews(fixture.source, fixture.options), original = structuredClone(observed);
    for (const input of observed.inputs) {
      const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
      if (!("conditions" in predicate)) throw new Error("Expected selected Boolean persistence guard");
      const first = predicate.conditions[0];
      expect(first).toMatchObject({ kind: "state", name: "rash persists", expected: true, text: "rash persists" });
      if (first.kind !== "state") throw new Error("Expected selected rash state");
      if (id === "exact-coded-override")
        expect(first.finding).toEqual({ system: "urn:clinic:findings", code: "persistent-rash", display: "Clinic persistent rash" });
      else expect(first.finding).toBeUndefined();
    }
    expect(observed).toStrictEqual(original);
  });
});

describe("FULL6252731992 Thai selected pain polarity", () => {
  it.each(["if", "unless"] as const)("B09 gives the selected %s pain relation its Thai polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), beforeCourse = structuredClone(course);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(Boolean(member.asNeeded)).toBe(lead === "if");
      const th = preview(input, "th");
      expect(th).toMatch(twiceDailyGargle);
      if (lead === "if") {
        expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        const affirmative = /^(?:ปัจจุบัน:\s*)?กลั้วคอ\s*10\s*มิลลิลิตร\s*นาน\s*30\s*วินาที\s*วันละ\s*2\s*ครั้ง\s*ใช้เมื่อปวด(?=[.]?$|;\s*ข้อความเดิม:)/u;
        for (const negation of ["ไม่", "ไม่ควร "])
          expect("กลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง " + negation + "ใช้เมื่อปวด.").not.toMatch(affirmative);
        expect(th).toMatch(affirmative);
        expect(th).not.toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
      } else {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "pain", expected: true, text: "pain" } });
        expect(th).toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
        const gargleUnlessPain = /^กลั้วคอ[^.;\n]*นาน\s*(?<![\d.])30\s*วินาที[^.;\n]*เว้นแต่\s*(?:ปวด|pain)(?=[.;]|$)/u;
        expect("ห้ามกลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง เว้นแต่ pain.").not.toMatch(gargleUnlessPain);
        expect(th).toMatch(gargleUnlessPain);
        expect(th).not.toMatch(/(?:ใช้)?เมื่อ\s*(?:ปวด|pain)/iu);
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(parsed).toStrictEqual(saved);
  });
});

describe("Meal positions, clock windows and bounded monitoring", () => {
  const events = { ...query, eventClock: { CM: "08:00", CV: "18:00" } };
  const instructions = (p: ReturnType<typeof parseSig>) =>
    [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];

  it.each([
    ["before breakfast and dinner", ["ACM", "ACV"]],
    ["after breakfast and immediately after dinner", ["PCM", "PCV"]],
    ["before breakfast", ["ACM"]]
  ] as const)("counts daily immediately %s", (phrase, when) => {
    const p = parseSig("Take 1 tablet daily immediately " + phrase);
    expect(p.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: when.length, when, offset: 0 });
    for (const dosage of instructions(p)) {
      expect(calculateTotalUnits({ dosage, ...events, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(when.length);
    }
  });

  it.each([
    ["9 and 11 pm", "21:00:00", "23:00:00"],
    ["08:00 and 11 pm", "08:00:00", "23:00:00"],
    ["08:30 and 11 pm", "08:30:00", "23:00:00"],
    ["8:30 and 11 pm", "20:30:00", "23:00:00"],
    ["8:30 am and 11 pm", "08:30:00", "23:00:00"],
    ["13:00 and 2 pm", "13:00:00", "14:00:00"],
    ["12:15 and 1 am", "00:15:00", "01:00:00"],
    ["11:30 and 1 am", "23:30:00", "01:00:00"],
    ["11 and 1 am", "23:00:00", "01:00:00"],
    ["9 am and 11 pm", "09:00:00", "23:00:00"]
  ])("preserves the authored clock interval between %s", (phrase, start, end) => {
    const p = parseSig("Take 1 tablet daily between " + phrase);
    const window = { start, end, endInclusive: true };
    expect(p.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, clockWindow: window });
    for (const wire of [fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
      expect(importCanonicalCourse(wire).stages[0].administrations[0].schedule?.recurrence?.clockWindow).toEqual(window);
    }
  });

  it("keeps the end of monitoring with its own observation", () => {
    const p = parseSig("Take 1 tablet now, then monitor for bleeding every 6 hours for 3 days");
    for (const dosage of instructions(p)) {
      expect(preview(dosage, "en")).toContain("bleeding every 6 hours for 3 days");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    }
  });

  it("inherits the adjusted dinner offset separately from breakfast in each meal choice", () => {
    const p = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times");
    for (const dosage of instructions(p)) for (const after of [false, true]) {
      const options = { ...events, from: "2027-01-15T00:00:00Z",
        alternativeChoices: { "event-choice-1": after ? "branch-2" : "branch-1" } };
      const due = nextDueDosesDetailed(dosage, options);
      expect(due.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value])).toEqual(
        (after ? ["09:00", "19:00"] : ["07:30", "17:15"]).map(clock => ["2027-01-15T" + clock + ":00+00:00", 3]));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(6);
    }
  });
});

describe("Unmeasured range governors after a complete amount", () => {
  it.each(["between 9 and 11", "between 9 and 11 on Fridays"])(
    "retains the numeric phrase %s outside the body site", phrase => {
      const p = parseSig("Take 1 tablet daily " + phrase);
      const first = p.meta.canonical.clauses[0];
      expect(first.site).toBeUndefined();
      for (const dosage of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
        const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].target).toBeUndefined();
        expect(members[0].syntax?.site).toBeUndefined();
        expect(members[0].schedule?.recurrence?.clockWindow).toBeUndefined();
        expect(preview(dosage, "en")).toMatch(/between 9 and 11/i);
      }
    });

  it("keeps a genuine anatomical complement", () => {
    const p = parseSig("Apply between the toes daily");
    expect(p.meta.canonical.clauses[0].site?.text).toMatch(/toe/i);
  });
});
