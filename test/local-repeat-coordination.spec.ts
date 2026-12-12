import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
const immediate = "2027-01-01T00:00:00+00:00";
const duration = { ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const registered = { instructionActionMap: { retake: {
  code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true
} } };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "1 tablet now, repeat 2 tablets after 6 hours or call the clinic" },
  { source: "Take 1 tablet now, repeat 2 tablets after 6 hours or wash hands", wash: true },
  { source: "1 tablet now then repeat 2 tablets after 6 hours or call the clinic" },
  { source: "1 tablet now and repeat 2 tablets after 6 hours or call the clinic" },
  { source: "1 tablet now and repeat 2 tablets after 6 hours or wash hands", wash: true },
  { source: "Take 1 tablet now and repeat 2 tablets after 6 hours or wash hands", wash: true },
  { source: "1 เม็ดทันที และกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง หรือโทรติดต่อคลินิก" },
  { source: "1 tablet now and retake 2 tablets after 6 hours or call the clinic", provider: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours or wash hands", provider: true, wash: true },
  { source: "1 tablet now then retake 2 tablets after 6 hours or wash hands", provider: true, wash: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours if needed or call the clinic", provider: true, guard: "if" },
  { source: "1 tablet now and retake 2 tablets if needed after 6 hours or call the clinic", provider: true, guard: "if" },
  { source: "1 tablet now and retake 2 tablets after 6 hours when needed or call the clinic", provider: true, guard: "when" },
  { source: "Take 1 tablet now then repeat 2 tablets after 6 hours or wash hands", wash: true },
  { source: "If pain take 1 tablet now, repeat 2 tablets after 6 hours or call the clinic", reason: "pain" },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง หรือโทรหาแพทย์" },
  { source: "ถ้าปวด กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง หรือโทรหาแพทย์", reason: "ปวด" },
  { source: "1 tablet now, retake 2 tablets after 6 hours or call the clinic", provider: true },
  { source: "1 tablet now, may retake 2 tablets after 6 hours and call the clinic", provider: true, modal: true },
  { source: "1 tablet now then repeat 1 to 2 tablets after 6 hours or wash hands", range: true, wash: true }
])("keeps the selected procedure next to its own Repeat in $source", ({ source, wash, provider, modal, reason, range, guard }) => {
  for (const input of views(source, provider ? registered : undefined)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const m = course.stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    const graph = m.syntax?.instructionGraph;
    const amount = range ? { range: { low: 1, high: 2 }, unit: "tab" } : { value: 2, unit: "tab" };
    expect(graph?.actions).toMatchObject([
      { predicate: { lemma: provider ? "retry" : "repeat" }, args: [
        { role: "amount", quantity: amount },
        { role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }
      ] },
      { predicate: { lemma: wash ? "wash" : "call" } }
    ]);
    expect(graph?.actions[0].modality).toBe(modal ? "may" : undefined);
    expect(m.delayMinutes).toBeUndefined();
    if (guard) {
      expect(m.asNeeded).not.toBe(true);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: guard, toActionIndex: 0 }));
    }
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: modal ? "conjunction" : "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage: input, ...duration }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/2 tablets/g)).toHaveLength(1);
    expect(th.match(/2 เม็ด/g)).toHaveLength(1);
    expect(en).toContain(modal ? " and " : " or ");
    expect(th).toContain(modal ? " และ " : " หรือ ");
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("retains a definite second point when no choice qualifies the explicit sequence", () => {
  for (const input of views("1 tablet now then repeat 2 tablets after 6 hours")) {
    expect(nextDueDoses(input, query)).toEqual([immediate, "2027-01-01T06:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...duration }).totalUnits).toBe(3);
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets after 6 hours if needed or call the clinic" },
  { source: "1 tablet now then repeat 2 tablets after 6 hours when needed or call the clinic", when: true },
  { source: "1 tablet now then repeat 2 tablets if needed after 6 hours or call the clinic" },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็นหลัง 6 ชั่วโมง หรือโทรติดต่อคลินิก" },
  { source: "1 tablet now then retake 2 tablets if needed after 6 hours or call the clinic", custom: true, procedure: true },
  { source: "1 tablet now, repeat 2 tablets in 30 minutes if pain persists or call the clinic", pain: true },
  { source: "1 tablet now, repeat the dose after 6 hours if needed or call the clinic", reference: true },
  { source: "1 tablet now, repeat blood test after 6 hours if needed or call the clinic", procedure: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดหลัง 6 ชั่วโมงถ้าจำเป็น หรือโทรติดต่อคลินิก" },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมงเมื่อจำเป็น หรือโทรติดต่อคลินิก", when: true },
  { source: "1 tablet now, retake 2 tablets after 6 hours if needed or call the clinic", custom: true },
  { source: "1 tablet now, retake 2 tablets after 6 hours if needed or call the clinic", custom: true, procedure: true },
  { source: "Take 1 tablet now, retake 2 tablets in 30 minutes if pain persists or call the clinic", custom: true, procedure: true, pain: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours when needed or call the clinic", custom: true, procedure: true, when: true },
  { source: "1 tablet now then retake 2 tablets after 6 hours or call the clinic", custom: true, procedure: true, unguarded: true }
])("keeps the disjunction after the elapsed action in $source (procedure $procedure)",
  ({ source, when, pain, reference, procedure, custom, unguarded }) => {
    const options = custom ? { instructionActionMap: { retake: {
      ...registered.instructionActionMap.retake, acceptsAmount: !procedure, definesDose: false
    } } } : undefined;
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.asNeeded).not.toBe(true);
      expect(m.delayMinutes).toBeUndefined();
      expect(graph?.actions).toHaveLength(2);
      const [repeat, call] = graph!.actions;
      expect(call.predicate.lemma).toBe("call");
      if (procedure || reference) expect(repeat.args[0].role).toBe("object");
      else expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      expect(repeat.args[1]).toMatchObject({ role: "duration", relation: pain ? "in" : "after",
        quantity: pain ? { value: 30, unit: "min" } : { value: 6, unit: "h" } });
      if (!unguarded) expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: when ? "when" : "if", toActionIndex: 0 }));
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or call ");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(" หรือ ");
      expect(nextDueDoses(input, query)).toEqual([immediate]);
      const total = () => calculateTotalUnits({ dosage: input, ...duration });
      if (procedure) {
        expect(m.unresolvedFollowUpDose).not.toBe(true);
        expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
      } else {
        expect(m.unresolvedFollowUpDose).toBe(true);
        expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

it.each([
  { source: "1 tablet now then repeat 2 tablets if needed after 6 hours" },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็นหลัง 6 ชั่วโมง" },
  { source: "1 tablet now then retake 2 tablets if needed after 6 hours", procedure: true },
  { source: "1 tablet now then retake 2 tablets after 6 hours as needed", manner: true },
  { source: "1 tablet now then retake 2 tablets after 6 hours as needed or call the clinic", manner: true, choice: true }
])("anchors the elapsed instruction to its own action in $source", ({ source, procedure, manner, choice }) => {
  const options = procedure || manner ? { instructionActionMap: { retake: {
    ...registered.instructionActionMap.retake, acceptsAmount: !procedure, definesDose: false
  } } } : undefined;
  for (const input of views(source, options)) {
    const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.delayMinutes).toBeUndefined();
    expect(m.asNeeded).not.toBe(true);
    expect(graph?.actions).toHaveLength(choice ? 2 : 1);
    const repeat = graph!.actions[0];
    expect(repeat.args[0]).toMatchObject(procedure ? { role: "object", text: "2 tablets" } :
      { role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(repeat.args[1]).toMatchObject({ role: "duration", relation: "after", quantity: { value: 6, unit: "h" } });
    if (manner) expect(repeat.args[2]).toMatchObject({ role: "manner", text: "as needed" });
    else expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (choice) {
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      // The duration already supplies AFTER. It is not a link to Call.
      expect(graph?.connectorSpans?.map(span => span.text)).toEqual(["then", "or"]);
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split("6 hours")).toHaveLength(2);
    expect(th.split("6 ชั่วโมง")).toHaveLength(2);
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    const total = () => calculateTotalUnits({ dosage: input, ...duration });
    if (procedure) {
      expect(m.unresolvedFollowUpDose).not.toBe(true);
      expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
    } else {
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { source: "1 tablet now then repeat after 6 hours or call the clinic", then: true },
  { source: "1 tablet now then repeat after 6 hours or wash hands", then: true, wash: true },
  { source: "1 tablet now and repeat after 6 hours or call the clinic" },
  { source: "1 เม็ดทันที และกินซ้ำหลัง 6 ชั่วโมง หรือโทรติดต่อคลินิก" },
  { source: "1 tablet now and repeat the dose after 6 hours or call the clinic", object: "the dose" },
  { source: "1 tablet now and repeat blood test after 6 hours or call the clinic", object: "blood test", procedure: true },
  { source: "Take 1 tablet now and repeat blood test after 6 hours or wash hands", object: "blood test", procedure: true, wash: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours or call the clinic", object: "2 tablets", procedure: true, custom: true },
  { source: "1 tablet now and may repeat 2 tablets after 6 hours or call the clinic", modal: true }
])("keeps the first dose outside both elapsed alternatives in $source", ({ source, then, wash, object, procedure, custom, modal }) => {
  const options = custom ? { instructionActionMap: { retake: {
    ...registered.instructionActionMap.retake, acceptsAmount: false, definesDose: false
  } } } : undefined;
  for (const input of views(source, options)) {
    const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.delayMinutes).toBeUndefined();
    expect(m.asNeeded).not.toBe(true);
    expect(graph?.actions).toHaveLength(2);
    const [repeat, other] = graph!.actions;
    expect(repeat.predicate.lemma).toBe(custom ? "retry" : "repeat");
    expect(other.predicate.lemma).toBe(wash ? "wash" : "call");
    expect(repeat.args).toHaveLength(object || modal ? 2 : 1);
    if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: object });
    if (modal) {
      expect(repeat.modality).toBe("may");
      expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    }
    expect(repeat.args[repeat.args.length - 1]).toMatchObject({
      role: "duration", relation: "after", quantity: { value: 6, unit: "h" }
    });
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining(then ? { text: "then" } : { coordination: "conjunction" }));
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split("6 hours")).toHaveLength(2);
    expect(th.split("6 ชั่วโมง")).toHaveLength(2);
    expect(en).toContain(" or ");
    expect(th).toContain(" หรือ ");
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    const total = () => calculateTotalUnits({ dosage: input, ...duration });
    if (procedure) {
      expect(m.unresolvedFollowUpDose).not.toBe(true);
      expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
    } else {
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});
