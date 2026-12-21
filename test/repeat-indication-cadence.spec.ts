import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter, toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const first = ["2027-01-01T00:00:00+00:00"];
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { tail: "1 tablet now, repeat 2 tablets as needed every 6 hours", full: true, measured: true },
  { tail: "1 tablet now and repeat 2 tablets as needed every 6 hours", full: true, measured: true },
  { tail: "Take 1 tablet now and repeat 2 tablets as needed every 6 hours", full: true, measured: true },
  { tail: "1 tablet now, repeat 2 tablets as needed every 6 hours up to 3 doses", full: true, measured: true, cap: 3 },
  { tail: "1 tablet now, repeat the dose as needed every 6 hours", full: true },
  { tail: "1 tablet now, may repeat 2 tablets as needed every 6 hours for pain", full: true, measured: true, pain: true },
  { tail: "1 เม็ดทันที, กินซ้ำ 2 เม็ด PRN ทุก 6 ชั่วโมง", full: true, measured: true },
  { tail: "1 เม็ดทันที, กินซ้ำ PRN ทุก 6 ชั่วโมง", full: true },
  { tail: "may repeat as needed every 6 hours" },
  { tail: "repeat 2 tablets as needed every 6 hours", measured: true },
  { tail: "may repeat 2 tablets as needed every 6 hours for pain", measured: true, pain: true },
  { tail: "may repeat the dose as needed every 6 hours for pain", pain: true },
  { tail: "repeat as needed for pain every 6 hours", pain: true },
  { tail: "repeat 2 tablets as needed every 6 hours up to 3 doses", measured: true, cap: 3 },
  { tail: "may repeat as needed every 6 hours with food", meal: true },
  { tail: "repeat 2 tablets as needed every 6 hours with food", measured: true, meal: true },
  { tail: "may retake 2 tablets as needed every 6 hours", measured: true, custom: true },
  { tail: "อาจกินซ้ำ 2 เม็ด PRN ทุก 6 ชั่วโมง", measured: true, thai: true }
])("keeps the indication and interval together on $tail", ({ tail, full, measured, pain, cap, meal, custom, thai }) => {
  const source = full ? tail : (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.unresolvedFollowUpDose).toBe(true);
    const frame = m.syntax?.instructionGraph?.actions[0];
    expect(frame?.predicate.semanticClass).toBe("repeat");
    const args = frame!.args;
    if (measured) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    const index = args.findIndex(arg => arg.role === "manner");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(args[index + 1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/gi)).toHaveLength(1);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    expect(en).toContain(pain ? "as needed for pain" : "as needed");
    expect(th).toContain(pain ? "เมื่อปวด" : "เมื่อจำเป็น");
    if (meal) {
      expect(en).toContain("with food");
      expect(th).toContain("พร้อมอาหาร");
    }
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("requires a choice before taking the independently measured alternative", () => {
  for (const view of views("May repeat as needed every 6 hours or take 1 capsule daily")) {
    const course = importCanonicalCourse(view);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts ?? []).toEqual([]);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
    const error = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(view, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrowError(error);
  }
});

it("keeps two alternative intervals on their own repeats without scheduling an anonymous dose", () => {
  for (const view of views("Repeat 2 tablets as needed every 6 hours or repeat every 4 hours")) {
    const text = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("2 tablets as needed every 6 hours or repeat every 4 hours");
    expect(nextDueDoses(view, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each([
  { tail: "repeat blood test as needed every 6 hours" },
  { tail: "may retake 2 tablets as needed every 6 hours", custom: true }
])("does not promote the procedural object in $tail", ({ tail, custom }) => {
  const options = custom ? { instructionActionMap: { retake: { ...provider, acceptsAmount: false, definesDose: false } } } : undefined;
  for (const view of views("Take 1 tablet now, " + tail, options)) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args[0].role).toBe("object");
    expect(m.unresolvedFollowUpDose).not.toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it("keeps a configured independent administration and its indication separate", () => {
  for (const view of views("Take 1 tablet now, retake 2 tablets as needed every 6 hours",
    { instructionActionMap: { retake: provider } })) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 17, unit: "tab", quantityKind: "maximum" });
  }
});

it.each([
  { tail: "may repeat as needed every 6 hours" },
  { tail: "may repeat the dose as needed every 6 hours for pain" },
  { tail: "repeat 2 tablets as needed twice daily" },
  { tail: "repeat 2 tablets as needed q6h" },
  { tail: "may repeat as needed every 6 hours for Koryl", retained: "Koryl" },
  { tail: "may repeat Zorbix 2 tablets as needed every 6 hours", retained: "Zorbix" }
])("checks the complete translated interval without masking other wording in $tail", ({ tail, retained }) => {
  for (const view of views("Take 1 tablet now, " + tail)) {
    const before = JSON.stringify(view);
    const text = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    if (retained) expect(text.toLowerCase()).toContain(retained.toLowerCase());
    else expect(text).not.toMatch(/[a-z]/i);
    expect(hasUntranslatedText(view, "th")).toBe(Boolean(retained));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets as needed every 6 hours or call the clinic" },
  { source: "1 tablet now then repeat 2 tablets as needed every 6 hours or call the clinic" },
  { source: "1 tablet now, retake 2 tablets as needed every 6 hours or call the clinic", custom: true },
  { source: "1 tablet now then repeat blood test as needed every 6 hours or call the clinic", procedure: true },
  { source: "1 tablet now, retake 2 tablets PRN every 6 hours or call the clinic", custom: true, procedure: true }
])("keeps both local alternatives after the immediate dose in $source", ({ source, custom, procedure }) => {
  const options = custom ? { instructionActionMap: { retake: { ...provider, acceptsAmount: !procedure, definesDose: false } } } : undefined;
  for (const view of views(source, options)) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], actions = m.syntax?.instructionGraph?.actions;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(actions).toHaveLength(2);
    expect(actions![0].args.map(arg => arg.role)).toEqual([procedure ? "object" : "amount", "manner", "time"]);
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed every 6 hours or call the clinic");
    expect(nextDueDoses(view, query)).toEqual(first);
    const total = () => calculateTotalUnits({ dosage: view, ...query });
    if (procedure) {
      expect(m.unresolvedFollowUpDose).not.toBe(true);
      expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
    } else {
      expect(m.unresolvedFollowUpDose).toBe(true);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets every 6 hours as needed", amount: true },
  { source: "1 tablet now and repeat 2 tablets every 6 hours as needed", amount: true },
  { source: "1 tablet now and retake 2 tablets every 6 hours as needed", amount: true, custom: true },
  { source: "1 tablet now and retake 2 tablets every 6 hours as needed", procedure: true, custom: true },
  { source: "1 tablet now and repeat blood test every 6 hours as needed", procedure: true },
  { source: "1 เม็ดทันที และกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง PRN", amount: true },
  { source: "Take 1 tablet now, repeat 2 tablets every 6 hours as needed for pain", amount: true, pain: true },
  { source: "1 tablet now, repeat 2 tablets every 6 hours as needed up to 3 doses", amount: true, cap: 3 },
  { source: "1 tablet now then repeat 2 tablets every 6 hours as needed or call the clinic", amount: true, call: true },
  { source: "1 tablet now, repeat 2 tablets every 6 hours as needed for Koryl", amount: true, unknown: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง PRN", amount: true },
  { source: "1 tablet now, repeat every 6 hours PRN" },
  { source: "1 tablet now, repeat the dose every 6 hours as needed" },
  { source: "1 tablet now, repeat blood test every 6 hours as needed", procedure: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours as needed", custom: true, amount: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours as needed", custom: true, procedure: true }
])("selects the interval before the indication in $source (procedure $procedure)",
  ({ source, amount, pain, cap, call, unknown, custom, procedure }) => {
    const options = custom ? { instructionActionMap: { retake: { ...provider, acceptsAmount: !procedure, definesDose: false } } } : undefined;
    for (const view of views(source, options)) {
      const before = JSON.stringify(view);
      const stages = importCanonicalCourse(view).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const m = stages[0].administrations[0];
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.asNeeded).not.toBe(true);
      expect(m.schedule?.recurrence?.countMax).toBe(cap);
      const actions = m.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(call ? 2 : 1);
      const args = actions![0].args;
      if (amount) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      if (procedure) expect(args[0].role).toBe("object");
      expect(args[args.length - 2]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
      expect(args[args.length - 1].role).toBe("manner");
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      if (call) expect(en).toContain("or call the clinic");
      if (pain) expect(th).toContain("เมื่อปวด");
      if (unknown) {
        expect(th).toContain("Koryl");
        expect(hasUntranslatedText(view, "th")).toBe(true);
      }
      expect(nextDueDoses(view, query)).toEqual(first);
      const total = () => calculateTotalUnits({ dosage: view, ...query });
      if (procedure) {
        expect(m.unresolvedFollowUpDose).not.toBe(true);
        expect(total()).toMatchObject({ totalUnits: 1, unit: "tab" });
      } else {
        expect(m.unresolvedFollowUpDose).toBe(true);
        expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
      expect(JSON.stringify(view)).toBe(before);
    }
  });

it.each([
  { tail: "repeat every 6 hours as needed" },
  { tail: "repeat every 6 hours as needed up to 3 doses", cap: 3 },
  { tail: "repeat the dose as needed every 6 hours up to 3 doses", cap: 3 }
])("keeps the reference and its own limit on the right of OR in $tail", ({ tail, cap }) => {
  for (const view of views("1 tablet now or " + tail)) {
    const stages = importCanonicalCourse(view).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
    expect(members[1].amounts ?? []).toEqual([]);
    expect(members[1].schedule?.recurrence?.countMax).toBe(cap);
    expect(members[1].syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("repeat");
    const error = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(view, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrowError(error);
  }
});

it.each([
  "1 tablet now or repeat every 6 hours as needed up to 3 times",
  "1 เม็ดทันที หรือ กินซ้ำ ทุก 6 ชั่วโมง PRN ไม่เกิน 3 ครั้ง"
])("keeps the terminal occurrence cap on the undosed Repeat alternative: %s", source => {
  for (const view of views(source)) {
    const [stage] = importCanonicalCourse(view).stages;
    expect(stage.administrations).toHaveLength(2);
    const [immediate, repeat] = stage.administrations;
    expect(immediate.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(immediate.schedule?.recurrence?.countMax).toBeUndefined();
    expect(repeat.amounts ?? []).toEqual([]);
    expect(repeat.schedule?.recurrence?.countMax).toBe(3);
    expect(repeat.syntax?.instructionGraph?.actions).toEqual([
      expect.objectContaining({ predicate: expect.objectContaining({ semanticClass: "repeat" }),
        args: [expect.objectContaining({ role: "time", coding: expect.objectContaining({ code: "Q6H" }) }),
          expect.objectContaining({ role: "manner" })] }),
    ]);
    expect(immediate.choice?.groupId).toBe(repeat.choice?.groupId);
    expect(immediate.choice?.branchId).not.toBe(repeat.choice?.branchId);
    expect(() => nextDueDoses(view, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(nextDueDoses(view, { ...query, alternativeChoices: { [immediate.choice!.groupId]: immediate.choice!.branchId } })).toEqual(first);
    expect(nextDueDoses(view, { ...query, alternativeChoices: { [repeat.choice!.groupId]: repeat.choice!.branchId } })).toEqual([]);
  }
});

it.each([
  { source: "1 tablet now, retake 2 tablets every 6 hours as needed", custom: true, total: 17 },
  { source: "1 tablet now and retake 2 tablets every 6 hours as needed", custom: true, total: 17 },
  { source: "1 tablet daily, repeat 2 tablets every 6 hours as needed", total: 18 }
])("retains the separately measurable schedule in $source", ({ source, custom, total }) => {
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: total, unit: "tab", quantityKind: "maximum" });
  }
});

it.each([
  { lead: "1 tablet now, ", when: "every 6 hours if needed" },
  { lead: "1 tablet now, ", when: "if needed every 6 hours" },
  { lead: "Take 1 tablet now, ", when: "every 6 hours if pain persists", pain: true },
  { lead: "1 tablet now and ", when: "if pain persists every 6 hours", pain: true },
  { lead: "1 tablet now, ", when: "every 6 hours if Koryl", opaque: true },
  { lead: "1 tablet now then ", when: "if Koryl every 6 hours", opaque: true, later: true },
  { lead: "1 tablet now, ", when: "as needed every 6 hours" },
  { lead: "1 tablet now and ", when: "every 6 hours PRN" }
])("keeps the dose-defining Repeat's local choice after $lead and $when", ({ lead, when, pain, opaque, later }) => {
  const options = { instructionActionMap: { retake: provider } };
  const primary = lead + "retake 2 tablets " + when;
  const controls = views(primary, options);
  for (const other of ["call the clinic", "wash hands"]) {
    const inputs = views(primary + " or " + other, options);
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i], before = JSON.stringify(input);
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(later ? 2 : 1);
      expect(stages[0].administrations).toHaveLength(later ? 1 : 2);
      if (later) expect(stages[1].administrations).toHaveLength(1);
      const initial = stages[0].administrations[0];
      const repeat = later ? stages[1].administrations[0] : stages[0].administrations[1];
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(initial.asNeeded).not.toBe(true);
      expect(repeat.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(repeat.asNeeded).toBe(true);
      expect(repeat.syntax?.prn?.reason?.text).toBe(pain ? "pain persists" : opaque ? "Koryl" : undefined);
      expect(repeat.syntax?.prn?.reason?.coding?.code).toBe(pain ? "22253000" : undefined);
      const graph = repeat.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([
        { predicate: { lemma: "retry" } }, { predicate: { lemma: other === "wash hands" ? "wash" : "call" } }
      ]);
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      for (const [locale, time, connector] of [["en", "6 hours", " or "], ["th", "6 ชั่วโมง", " หรือ "]]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(time)).toHaveLength(2);
        expect(text.split(connector)).toHaveLength(2);
        expect(text.indexOf(time)).toBeLessThan(text.indexOf(connector));
        if (opaque) expect(text.split("Koryl")).toHaveLength(2);
      }
      expect(nextDueDoses(input, query)).toEqual(nextDueDoses(controls[i], query));
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
        totalUnits: later ? 15 : 17, unit: "tab", quantityKind: "maximum"
      });
      expect(JSON.stringify(input)).toBe(before);
    }
  }
});

it.each([
  ["Take 1 tablet now, retake 2 tablets every 6 hours PRN pain or wash hands", false],
  ["1 tablet now and retake 2 tablets every 6 hours as needed or wash hands", false],
  ["กิน 1 เม็ดทันที และ retake 2 เม็ดทุก 6 ชั่วโมง PRN หรือล้างมือ", false],
  ["กิน 1 เม็ดทันที แล้ว retake 2 เม็ดทุก 6 ชั่วโมง PRN หรือล้างมือ", true]
] as const)("closes the provider's own indication before ordering %s", (source, later) => {
  for (const dosage of views(source, { instructionActionMap: { retake: provider } })) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual(later ? [1, 1] : [2]);
    const repeat = later ? stages[1].administrations[0] : stages[0].administrations[1];
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["retry", "wash"]);
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.slice(0, 2).map(d => [d.time.slice(11, 16), d.asNeeded])).toEqual([
      ["00:00", false], [later ? "06:00" : "00:00", true]
    ]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({
      totalUnits: later ? 15 : 17, quantityKind: "maximum"
    });
  }
});

it.each([
  ["2 times daily", "PRN", "BID"],
  ["twice daily", "for pain", "BID"],
  ["twice daily", "for Zorbel", "BID"],
  ["twice a day", "PRN", "BID"],
  ["every 6 hours", "as needed", "Q6H"],
  ["วันละ 2 ครั้ง", "PRN", "BID"],
  ["วันละ 2 ครั้ง", "สำหรับปวด", "BID"],
  ["ทุก 6 ชั่วโมง", "PRN", "Q6H"]
])("keeps the calendar and course under the trailing indication in %s for three days %s", (time, reason, code) => {
  const thai = /[ก-๙]/u.test(time);
  const tails = time === "2 times daily" ? [undefined, provider, { ...provider, definesDose: false },
    { ...provider, acceptsAmount: false, definesDose: false }] : [undefined];
  for (const custom of tails) {
    const prefix = thai ? "กิน 1 เม็ดทันที, กินซ้ำ " : "Take 1 tablet now, " + (custom ? "retake " : "repeat ");
    const source = prefix + time + (thai ? " เป็นเวลา 3 วัน " : " for 3 days ") + reason;
    for (const dosage of views(source, custom ? { instructionActionMap: { retake: custom } } : undefined)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const initial = stages[0].administrations[0];
      expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(initial.asNeeded).toBeFalsy();
      expect(initial.unresolvedFollowUpDose).toBe(true);
      expect(initial.syntax!.instructionGraph!.actions[0].args).toMatchObject([
        { role: "time", text: time, coding: { code } },
        { role: "duration", relation: "for", quantity: { value: 3, unit: "d" } },
        { role: "manner", text: reason }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual(first);
      expect(() => calculateTotalUnits({ ...query, durationValue: 4, dosage })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("retains the planned course when no indication qualifies the repeat", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 times daily for 3 days")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages[0].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDoses(dosage, { ...query, limit: 8 })).toHaveLength(7);
    expect(calculateTotalUnits({ ...query, durationValue: 4, dosage }).totalUnits).toBe(7);
  }
});

it("keeps the bounded as-needed repeat as an alternative", () => {
  for (const dosage of views("Take 1 tablet now or repeat twice daily for 3 days PRN")) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).toBeFalsy();
    expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const error = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(error);
  }
});

it.each([
  ["repeat 2 tablets", "every 4-6 hours", "PRN"],
  ["repeat 2 tablets", "every 4–6 hours", "for pain"],
  ["repeat 2 tablets", "every 4 to 6 hours", "PRN"],
  ["repeat 2 tablets", "every 4-6 hours", "as needed"],
  ["retake 2 tablets", "every 4-6 hours", "PRN"],
  ["กินซ้ำ 2 เม็ด", "ทุก 4-6 ชั่วโมง", "PRN"],
  ["กินซ้ำ 2 เม็ด", "ทุก 4-6 ชั่วโมง", "สำหรับปวด"]
])("keeps the ranged interval with %s %s %s", (head, time, indication) => {
  const source = (head.startsWith("กิน") ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + [head, time, indication].join(" ");
  const custom = head.startsWith("retake");
  for (const acceptsAmount of custom ? [true, false] : [true]) {
    const options = custom ? { instructionActionMap: { retake: { ...provider, definesDose: false, acceptsAmount } } } : undefined;
    for (const dosage of views(source, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.courseLengthRange).toBeUndefined();
      expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
        { role: acceptsAmount ? "amount" : "object" },
        { role: "time", text: time, normalized: "recurrence-interval", quantity: { unit: "h", range: { low: 4, high: 6 } } },
        { role: "manner", text: indication }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual(first);
      if (!acceptsAmount) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each(["Take 1 tablet every 4-6 hours for 3-5 days", "กิน 1 เม็ด ทุก 4-6 ชั่วโมง เป็นเวลา 3-5 วัน"])(
  "keeps the interval and its separate duration range in %s", source => {
    for (const dosage of views(source)) {
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ period: 4, periodMax: 6, periodUnit: "h",
        courseLengthRange: { low: { value: 3 }, high: { value: 5 } } });
    }
  }
);

it.each([
  ["repeat", "twice every 6 hours", "for 3 days", "as needed", true],
  ["repeat", "2 times every 6 hours", "for 3 days", "PRN", true],
  ["repeat", "1 to 2 times every 6 hours", "for 3 days", "PRN", true],
  ["repeat", "twice every 4-6 hours", "", "PRN", true],
  ["repeat", "twice every 2 days", "", "PRN", true],
  ["repeat 2 tablets", "twice every 6 hours", "", "PRN", true],
  ["repeat 2 blood tests", "twice every 6 hours", "", "PRN", false],
  ["retake 2 tablets", "twice every 6 hours", "", "PRN", false],
  ["กินซ้ำ", "2 ครั้ง ทุก 6 ชั่วโมง", "เป็นเวลา 3 วัน", "PRN", true],
  ["กินซ้ำ 2 เม็ด", "2 ครั้ง ทุก 6 ชั่วโมง", "", "PRN", true]
] as const)("keeps both measures in the local Time of %s %s %s %s", (head, cadence, course, manner, open) => {
  const thai = head.startsWith("กิน");
  const source = (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + head + " " + cadence +
    (course ? " " + course : "") + " " + manner;
  const options = head.startsWith("retake") ? { instructionActionMap: {
    retake: { ...provider, acceptsAmount: false, definesDose: false }
  } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.period).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = row.syntax!.instructionGraph!.actions[0].args;
    const time = args.find(arg => arg.role === "time");
    expect(time).toMatchObject({ text: cadence, authoredPhrase: true });
    expect(time?.coding).toBeUndefined();
    expect(time?.quantity).toBeUndefined();
    if (course) expect(args[args.length - 2]).toMatchObject({ role: "duration", text: course });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: manner });
    expect(nextDueDoses(dosage, query)).toEqual(first);
    if (open) expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const label = formatSig(dosage, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
    expect(label.split(cadence)).toHaveLength(2);
  }
});

it("retains the full counted interval on an independent measured administration", () => {
  for (const dosage of views("Take 1 tablet now, take 2 tablets twice every 6 hours for 3 days PRN")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBeTruthy();
    expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 2, period: 6, periodUnit: "h",
      courseLength: { value: 3 } });
  }
});

it("keeps the selected modal Repeat when a provider changes only displayed wording", () => {
  const source = "1 tablet now, may repeat 2 tablets as needed every 6 hours for pain";
  const stock = getInstructionActionLocaleAdapter("en");
  const semantics = () => views(source).map(view => {
    const member = importCanonicalCourse(view).stages[0].administrations[0];
    return {
      amounts: member.amounts?.map(amount => amount.quantity), prn: member.asNeeded,
      recurrence: member.schedule?.recurrence, unresolved: member.unresolvedFollowUpDose,
      action: member.syntax?.instructionGraph?.actions.find(action => action.predicate.semanticClass === "repeat"),
      due: nextDueDoses(view, query)
    };
  });
  const expected = semantics();
  try {
    for (const sentinel of [undefined, "Review before repeating: "]) {
      let repeatCalls = 0;
      registerInstructionActionLocaleAdapter({ ...stock,
        applyPositiveModality(text, frame, modalityText) {
          const displayed = stock.applyPositiveModality(text, frame, modalityText);
          if (frame.predicate.semanticClass !== "repeat") return displayed;
          repeatCalls++;
          return (sentinel ?? "") + displayed;
        }
      });
      expect(semantics()).toEqual(expected);
      formatSig(parseSig(source), "long", { locale: "en", realizationMode: "normalized" });
      expect(repeatCalls).toBeGreaterThan(0);
    }
  } finally {
    registerInstructionActionLocaleAdapter(stock);
  }
});
