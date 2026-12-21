import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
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

it.each([
  { source: "1 tablet now and repeat 2 tablets after 6 hours" },
  { source: "1 เม็ดทันที และกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง" },
  { source: "1 tablet now and repeat after 6 hours", omitted: true },
  { source: "1 เม็ดทันที และกินซ้ำหลัง 6 ชั่วโมง", omitted: true },
  { source: "1 tablet now and repeat the dose after 6 hours", object: "the dose" },
  { source: "1 tablet now and repeat blood test after 6 hours", object: "blood test", procedure: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours", custom: true },
  { source: "1 tablet now and retake 2 tablets after 6 hours", custom: true, procedure: true, object: "2 tablets" },
  { source: "1 tablet now and may repeat 2 tablets after 6 hours", modal: true },
  { source: "1 tablet now and repeat 1 to 2 tablets after 6 hours", range: true },
  { source: "1 tablet now and repeat 2 tablets after 6 hours up to 3 doses", cap: 3 },
  { source: "1 tablet now and repeat 2 tablets after 6 hours and call the clinic", call: true },
  { source: "Take 1 tablet now and repeat 2 tablets after 6 hours and call the clinic", call: true },
  { source: "1 tablet now and repeat after 6 hours and call the clinic", call: true, omitted: true }
])("keeps an elapsed conjunct on the immediate administration in $source (object $object)",
  ({ source, omitted, object, custom, procedure, modal, range, cap, call }) => {
    const options = custom ? { instructionActionMap: { retake: {
      ...registered.instructionActionMap.retake, acceptsAmount: !procedure, definesDose: !procedure
    } } } : undefined;
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.delayMinutes).toBeUndefined();
      expect(m.asNeeded).not.toBe(true);
      expect(m.schedule?.recurrence?.countMax).toBe(cap);
      expect(graph?.actions).toHaveLength(call ? 2 : 1);
      const repeat = graph!.actions[0];
      expect(repeat.predicate.lemma).toBe(custom ? "retry" : "repeat");
      expect(repeat.modality).toBe(modal ? "may" : undefined);
      expect(repeat.args).toHaveLength(omitted ? 1 : 2);
      if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: object });
      else if (!omitted) expect(repeat.args[0]).toMatchObject({
        role: "amount", quantity: range ? { range: { low: 1, high: 2 }, unit: "tab" } : { value: 2, unit: "tab" }
      });
      expect(repeat.args[repeat.args.length - 1]).toMatchObject({
        role: "duration", relation: "after", quantity: { value: 6, unit: "h" }
      });
      if (call) {
        expect(graph!.actions[1].predicate.lemma).toBe("call");
        expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
          coordination: "conjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
        }));
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("6 hours")).toHaveLength(2);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("6 ชั่วโมง")).toHaveLength(2);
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
  { lead: "1 tablet now and repeat 2 tablets after 6 hours" },
  { lead: "1 tablet now and repeat in 30 minutes" },
  { lead: "1 tablet now and repeat blood test after 6 hours", procedure: true },
  { lead: "1 tablet now then repeat after 6 hours" },
  { lead: "1 tablet now then repeat 2 tablets after 6 hours", minutes: 360 },
  { lead: "1 tablet now then repeat 2 tablets in 30 minutes", minutes: 30 },
  { lead: "1 tablet now then retake 2 tablets after 6 hours", accepts: false, procedure: true },
  { lead: "1 tablet now then retake 2 tablets after 6 hours", accepts: true },
  { lead: "1 tablet now then retake 2 tablets in 30 minutes", accepts: true }
])("keeps bedtime on the selected alternative after $lead (accepts $accepts)", ({ lead, minutes, procedure, accepts }) => {
  const options = accepts === undefined ? undefined : { instructionActionMap: { retake: {
    ...registered.instructionActionMap.retake, acceptsAmount: accepts, definesDose: false
  } } };
  const source = lead + " or take 3 tablets at bedtime";
  for (const input of views(source, options)) {
    const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    const members: typeof stages[0]["administrations"] = [];
    for (const stage of stages) for (const member of stage.administrations) members.push(member);
    const bedtime = members[members.length - 1], left = members[members.length - 2];
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual(minutes ? [1, 2, 3] : [1, 3]);
    expect(bedtime.delayMinutes).toBeUndefined();
    expect(bedtime.choice?.groupId).toBeTruthy();
    expect(left.choice?.groupId).toBe(bedtime.choice?.groupId);
    expect(left.choice?.branchId).not.toBe(bedtime.choice?.branchId);
    expect(left.delayMinutes).toBe(minutes);
    if (minutes) {
      expect(members[0].choice).toBeUndefined();
      expect(members[0].syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    } else {
      const first = left.syntax?.instructionGraph?.actions[0];
      expect(first?.predicate.semanticClass).toBe("repeat");
      expect(first?.args.some(arg => arg.role === "duration")).toBe(true);
      if (procedure) expect(first?.args[0].role).toBe("object");
    }
    const plan = { ...duration, eventClock: { HS: "22:00" } };
    const blocked = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(input, plan)).toThrowError(blocked);
    expect(() => calculateTotalUnits({ dosage: input, ...plan })).toThrowError(blocked);
    const select = (branch: string) => ({ ...plan, alternativeChoices: { [left.choice!.groupId]: branch } });
    const a = select(left.choice!.branchId), b = select(bedtime.choice!.branchId);
    const elapsed = minutes === 30 ? "2027-01-01T00:30:00+00:00" : "2027-01-01T06:00:00+00:00";
    expect(nextDueDoses(input, a)).toEqual(minutes ? [immediate, elapsed] : [immediate]);
    const firstNight = "2027-01-01T22:00:00+00:00";
    expect(nextDueDoses(input, b).slice(0, minutes ? 2 : 1)).toEqual(minutes ? [immediate, firstNight] : [firstNight]);
    const total = () => calculateTotalUnits({ dosage: input, ...a });
    if (minutes || procedure) expect(total().totalUnits).toBe(minutes ? 3 : 1);
    else expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(calculateTotalUnits({ dosage: input, ...b }).totalUnits).toBe(minutes ? 7 : 6);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets every 6 hours or call the clinic", amount: true },
  { source: "Take 1 tablet now, repeat every 6 hours or wash hands", wash: true },
  { source: "1 tablet now and repeat the dose every 6 hours or call the clinic", object: "the dose" },
  { source: "1 tablet now then repeat 2 tablets every 6 hours or wash hands", amount: true, wash: true },
  { source: "1 tablet now, repeat blood test every 6 hours or wash hands", object: "blood test", wash: true, procedure: true },
  { source: "Take 1 tablet now, repeat blood test every 6 hours or call the clinic", object: "blood test", procedure: true },
  { source: "1 tablet now and retake 2 tablets every 6 hours or call the clinic", amount: true, defines: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours or wash hands", amount: true, defines: false, wash: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours or call the clinic", object: "2 tablets", defines: false, procedure: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง หรือโทรติดต่อคลินิก", amount: true },
  { source: "กิน 1 เม็ดทันที, กินซ้ำทุก 6 ชั่วโมง หรือล้างมือ", wash: true },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง หรือล้างมือ", amount: true, wash: true }
])("keeps the recurrence inside the first procedure alternative in $source",
  ({ source, amount, object, procedure, defines, wash }) => {
    const options = defines === undefined ? undefined : { instructionActionMap: { retake: {
      ...registered.instructionActionMap.retake, acceptsAmount: !procedure, definesDose: defines
    } } };
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.asNeeded).not.toBe(true);
      expect(graph?.actions).toHaveLength(2);
      const [repeat, other] = graph!.actions;
      expect(repeat.predicate.lemma).toBe(defines === undefined ? "repeat" : "retry");
      expect(other.predicate.lemma).toBe(wash ? "wash" : "call");
      expect(repeat.args).toHaveLength(object || amount ? 2 : 1);
      if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: object });
      if (amount) expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      expect(repeat.args[repeat.args.length - 1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      for (const [locale, time, connector] of [["en", "6 hours", " or "], ["th", "6 ชั่วโมง", " หรือ "]]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(time)).toHaveLength(2);
        expect(text).toContain(connector);
        expect(text.indexOf(time)).toBeLessThan(text.indexOf(connector));
        if (locale === "th" && object === "blood test") {
          expect(text).toContain("ทำซ้ำ blood test ทุก 6 ชั่วโมง");
          expect(hasUntranslatedText(input, locale)).toBe(true);
        }
      }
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
  { source: "Take 1 tablet now and repeat every 6 hours after 6 hours or call the clinic", delay: 6 },
  { source: "1 tablet now then repeat every 6 hours after 6 hours or wash hands", delay: 6 },
  { source: "1 tablet now and repeat 2 tablets every 6 hours after 4 hours or call the clinic", amount: true },
  { source: "Take 1 tablet now and repeat 2 tablets every 6 hours after 4 hours or wash hands", amount: true },
  { source: "1 tablet now, repeat 2 tablets after 4 hours every 6 hours or wash hands", amount: true },
  { source: "1 tablet now then repeat the dose after 4 hours every 6 hours or call the clinic", object: "the dose" },
  { source: "1 tablet now, repeat blood test every 6 hours after 4 hours or wash hands", object: "blood test", procedure: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours after 4 hours or wash hands", amount: true, defines: true },
  { source: "1 tablet now, retake 2 tablets after 4 hours every 6 hours or call the clinic", amount: true, defines: false },
  { source: "1 tablet now, retake 2 tablets every 6 hours after 4 hours or wash hands", object: "2 tablets", procedure: true, defines: false },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง ใน 30 นาที หรือล้างมือ", amount: true, minutes: true },
  { source: "1 เม็ดทันที แล้วกินซ้ำใน 30 นาที ทุก 6 ชั่วโมง หรือโทรติดต่อคลินิก", minutes: true }
])("keeps both elapsed and recurring time on the same Repeat operand in $source",
  ({ source, amount, object, procedure, defines, delay = 4, minutes }) => {
    const options = defines === undefined ? undefined : { instructionActionMap: { retake: {
      ...registered.instructionActionMap.retake, acceptsAmount: !procedure, definesDose: defines
    } } };
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0], graph = m.syntax!.instructionGraph!;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.delayMinutes).toBeUndefined();
      expect(graph.actions).toHaveLength(2);
      const repeat = graph.actions[0];
      expect(repeat.predicate.lemma).toBe(defines === undefined ? "repeat" : "retry");
      expect(repeat.args).toHaveLength(object || amount ? 3 : 2);
      if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: object });
      if (amount) expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      expect(repeat.args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
      expect(repeat.args.find(a => a.role === "duration")).toMatchObject({
        relation: minutes ? "in" : "after", quantity: minutes ? { value: 30, unit: "min" } : { value: delay, unit: "h" }
      });
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      for (const [locale, cadence, interval, connector] of [
        ["en", "every 6 hours", minutes ? "in 30 minutes" : `after ${delay} hours`, " or "],
        ["th", "ทุก 6 ชั่วโมง", minutes ? "ในอีก 30 นาที" : `หลัง ${delay} ชั่วโมง`, " หรือ "]
      ]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(connector)).toHaveLength(2);
        for (const part of [cadence, interval]) {
          expect(text.split(part)).toHaveLength(2);
          expect(text.indexOf(part)).toBeLessThan(text.indexOf(connector));
        }
        if (object === "blood test" && locale === "th") {
          expect(text).toContain("ทำซ้ำ blood test หลัง 4 ชั่วโมง");
          expect(hasUntranslatedText(input, locale)).toBe(true);
        }
      }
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
  ["and", "wash hands", "wash"],
  ["then", "call the clinic", "call"]
] as const)("keeps a provider's elapsed recurring Repeat unresolved before %s / %s", (join, peer, action) => {
  const source = "1 tablet now " + join + " retake 2 tablets after 6 hours every 8 hours or " + peer;
  for (const input of views(source, registered)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["retry", action]);
    expect(graph.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "duration", relation: "after", quantity: { value: 6, unit: "h" } },
      { role: "time", coding: { code: "Q8H" } }
    ]);
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(nextDueDoses(input, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage: input, ...duration }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps an explicit scheduled sequence without a competing procedure executable", () => {
  for (const input of views("1 tablet now then repeat 2 tablets every 6 hours")) {
    expect(nextDueDoses(input, query)).toEqual([
      immediate, "2027-01-01T06:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-01T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...duration })).toMatchObject({ totalUnits: 15, unit: "tab" });
  }
});

it("keeps an explicit choice before a separately dose-defining recurring action", () => {
  for (const input of views("1 tablet now or retake 2 tablets every 6 hours", registered)) {
    const blocked = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(input, query)).toThrowError(blocked);
    expect(() => calculateTotalUnits({ dosage: input, ...duration })).toThrowError(blocked);
  }
});

it.each([
  { source: "1 tablet now then repeat 2 tablets every 8 hours for 3 days or wash hands", amount: true },
  { source: "1 tablet now then repeat 2 tablets twice daily for 3 days or wash hands", amount: true, twice: true },
  { source: "1 tablet now then repeat for 3 days every 8 hours or call the clinic" },
  { source: "1 tablet now and repeat 2 tablets for 3 days every 8 hours or call the clinic", amount: true },
  { source: "Take 1 tablet now, repeat the dose for 3 days every 8 hours or wash hands", object: "the dose" },
  { source: "1 tablet now then repeat blood test for 3 days every 8 hours or call the clinic", object: "blood test", procedure: true },
  { source: "1 tablet now then retake 2 tablets every 8 hours for 3 days or wash hands", object: "2 tablets", procedure: true, registeredObject: true },
  { source: "1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดทุก 8 ชั่วโมง นาน 3 วัน หรือล้างมือ", amount: true },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดนาน 3 วัน ทุก 8 ชั่วโมง หรือโทรติดต่อคลินิก", amount: true }
])("keeps the course and cadence together on the Repeat operand in $source",
  ({ source, amount, twice, object, procedure, registeredObject }) => {
    const options = registeredObject ? { instructionActionMap: { retake: {
      ...registered.instructionActionMap.retake, acceptsAmount: false, definesDose: false
    } } } : undefined;
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0], graph = m.syntax!.instructionGraph!;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.delayMinutes).toBeUndefined();
      expect(graph.actions).toHaveLength(2);
      const repeat = graph.actions[0];
      expect(repeat.predicate.lemma).toBe(registeredObject ? "retry" : "repeat");
      expect(repeat.args).toHaveLength(object || amount ? 3 : 2);
      if (amount) expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: object });
      expect(repeat.args.find(a => a.role === "time")).toMatchObject({ coding: { code: twice ? "BID" : "Q8H" } });
      expect(repeat.args.find(a => a.role === "duration")).toMatchObject({
        relation: "for", quantity: { value: 3, unit: "d" }
      });
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      for (const [locale, cadence, course, connector] of [
        ["en", twice ? "twice daily" : "every 8 hours", "for 3 days", " or "],
        ["th", twice ? "วันละ 2 ครั้ง" : "ทุก 8 ชั่วโมง", "เป็นเวลา 3 วัน", " หรือ "]
      ]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(course)).toHaveLength(2);
        expect(text.split(cadence)).toHaveLength(2);
        expect(text.indexOf(cadence)).toBeLessThan(text.indexOf(course));
        expect(text.indexOf(course)).toBeLessThan(text.indexOf(connector));
        if (locale === "th" && object === "blood test") {
          expect(text).toContain("ทำซ้ำ blood test ทุก 8 ชั่วโมง");
          expect(hasUntranslatedText(input, locale)).toBe(true);
        }
      }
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
