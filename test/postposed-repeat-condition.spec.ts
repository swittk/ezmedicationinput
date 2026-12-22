import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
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
  { lead: "1 tablet now then ", tail: "repeat 2 tablets every 6 hours if needed", amount: 2 },
  { lead: "1 tablet now then ", tail: "repeat 2 tablets every 6 hours if pain persists", amount: 2, pain: true },
  { lead: "1 tablet now ", tail: "repeat 2 tablets if needed every 6 hours", amount: 2 },
  { lead: "1 tablet now, ", tail: "repeat every 6 hours if needed" },
  { lead: "1 tablet now, ", tail: "repeat 2 tablets every 6 hours if needed up to 3 doses", amount: 2, cap: 3 },
  { lead: "Take 1 tablet now then ", tail: "repeat 2 tablets if needed every 6 hours", amount: 2 },
  { lead: "1 เม็ดทันที แล้ว", tail: "กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงถ้าปวด", thai: true, amount: 2, pain: true },
  { lead: "1 เม็ดทันที, ", tail: "กินซ้ำ 2 เม็ด ถ้าจำเป็นทุก 6 ชั่วโมง", thai: true, amount: 2 },
  { tail: "may repeat if needed every 6 hours" },
  { tail: "repeat if needed every 6 hours" },
  { tail: "repeat 1 tablet if needed every 6 hours", amount: 1 },
  { tail: "repeat 1 tablet every 6 hours if needed", amount: 1 },
  { tail: "may repeat 2 tablets if pain persists every 6 hours", amount: 2, pain: true },
  { tail: "repeat 1 tablet if needed every 6 hours up to 3 doses", amount: 1, cap: 3 },
  { tail: "may retake 2 tablets if needed every 6 hours", amount: 2, custom: true },
  { tail: "อาจกินซ้ำถ้าจำเป็นทุก 6 ชั่วโมง", thai: true },
  { tail: "กินซ้ำ 1 เม็ด ถ้าปวด ทุก 6 ชั่วโมง", thai: true, amount: 1, pain: true }
])("keeps the predicate and cadence on $tail", ({ lead, tail, amount, pain, cap, custom, thai }) => {
  const source = (lead ?? (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ")) + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions).toHaveLength(1);
    const action = graph!.actions[0];
    expect(action.predicate.semanticClass).toBe("repeat");
    if (amount) expect(action.args[0]).toMatchObject({ role: "amount", quantity: { value: amount, unit: "tab" } });
    expect(action.args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    const condition = graph?.relations?.find(r => r.kind === "if");
    expect(condition).toMatchObject({ toActionIndex: 0, condition: pain
      ? { coding: { code: "22253000" }, ...(!thai ? { aspect: "persists" } : {}) } : { conceptId: "needed" } });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/every 6 hours/gi)).toHaveLength(1);
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    expect(en).toContain(pain ? thai ? "if painful" : "if pain persists" : "if needed");
    expect(th).toContain(pain ? thai ? "ถ้าปวด" : "ถ้ายังปวด" : "ถ้าจำเป็น");
    if (!custom) expect(hasUntranslatedText(view, "th")).toBe(false);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("keeps a bounded recurrence on the repeat and off the first tablet", () => {
  for (const view of views("Take 1 tablet now, repeat 1 tablet if needed twice daily for 3 days")) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const frame = m.syntax?.instructionGraph?.actions[0];
    expect(frame?.args.map(a => a.role)).toEqual(["amount", "time", "duration"]);
    expect(frame?.args[2].quantity).toMatchObject({ value: 3, unit: "d" });
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Take 1 tablet now, do not apply the gel if needed every 6 hours",
  "Take 1 tablet now, do not apply the gel if needed every 6 hours up to 3 doses",
  "กิน 1 เม็ดทันที, ห้ามทาเจลถ้าจำเป็นทุก 6 ชั่วโมง"
])("keeps the conditional prohibition outside the executable schedule in %s", source => {
  for (const view of views(source)) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const graph = m.syntax?.instructionGraph;
    expect(graph?.actions[0].polarity).toBe("negate");
    expect(graph?.actions[0].args.find(a => a.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าจำเป็น");
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  ["Take 1 tablet now, do not apply the gel if needed every 6 hours up to 3 doses per day", "up to 3 doses per day"],
  ["กิน 1 เม็ดทันที, ห้ามทาเจลถ้าจำเป็นทุก 6 ชั่วโมง ไม่เกิน 3 ครั้ง", "ไม่เกิน 3 ครั้ง"]
])("keeps a signed local bound and predicate off the initial dose: %s", (source, bound) => {
  for (const view of views(source)) {
    const [firstDose, ...rest] = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rest).toEqual([]);
    expect(firstDose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(firstDose.schedule?.recurrence?.countMax).toBeUndefined();
    expect(firstDose.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    const graph = firstDose.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].polarity).toBe("negate");
    expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "time", coding: expect.objectContaining({ code: "Q6H" }) }),
      expect.objectContaining({ role: "time", text: bound })
    ]));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
    }));
    for (const satisfied of [false, true])
      expect(nextDueDoses(view, { ...query, evaluateCondition: () => satisfied })).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it("keeps a lab procedure outside the medication quantity", () => {
  for (const view of views("Take 1 tablet now, repeat blood test if needed every 6 hours")) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    expect(m.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", text: "blood test" });
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(1);
  }
});

it("keeps an unknown predicate visible for translation", () => {
  for (const view of views("Take 1 tablet now, may repeat if Zorbix every 6 hours")) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("Zorbix");
    expect(hasUntranslatedText(view, "th")).toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
  }
});

it("retains the alternative to a timed Repeat after a headless immediate dose", () => {
  for (const view of views("1 tablet now, repeat 2 tablets every 6 hours if needed or call the clinic")) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].unresolvedFollowUpDose).toBe(true);
    expect(members[0].syntax?.instructionGraph?.actions).toHaveLength(2);
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("repeat 2 tablets every 6 hours if needed or call the clinic");
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ทำซ้ำ 2 เม็ดทุก 6 ชั่วโมงถ้าจำเป็น หรือ โทรติดต่อคลินิก");
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  { object: "blood test", verb: "repeat" },
  { object: "Koryl", verb: "repeat" },
  { object: "2 tablets", verb: "retake" }
])("keeps the calendar on a procedural Object after the immediate dose in $verb $object", ({ object, verb }) => {
  const options = verb === "retake"
    ? { instructionActionMap: { retake: { ...provider, definesDose: false, acceptsAmount: false } } } : undefined;
  for (const view of views("1 tablet now, " + verb + " " + object + " every 6 hours if needed", options)) {
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const frame = m.syntax?.instructionGraph?.actions[0];
    expect(frame?.args[0]).toMatchObject({ role: "object", text: object });
    expect(frame?.args[1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    expect(m.unresolvedFollowUpDose).toBeUndefined();
    if (object === "Koryl") expect(hasUntranslatedText(view, "th")).toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets every 6 hours when needed" },
  { source: "1 tablet now then repeat every 6 hours when needed", bare: true },
  { source: "1 tablet now and repeat 2 tablets every 6 hours if needed", conditional: true },
  { source: "Take 1 tablet now and repeat 2 tablets every 6 hours if pain persists", conditional: true, pain: true },
  { source: "1 tablet now and repeat 2 tablets if needed every 6 hours", conditional: true },
  { source: "1 tablet now and repeat 2 tablets every 6 hours when needed up to 3 doses", cap: 3 },
  { source: "1 tablet now and may repeat 2 tablets every 6 hours when needed", modal: true },
  { source: "1 tablet now and repeat 2 tablets every 6 hours if Koryl", conditional: true, unknown: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงเมื่อจำเป็น" },
  { source: "1 เม็ดทันที แล้วกินซ้ำ ทุก 6 ชั่วโมงเมื่อจำเป็น", bare: true },
  { source: "1 เม็ดทันที และกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงเมื่อปวด", pain: true },
  { source: "1 เม็ดทันที และกินซ้ำ 2 เม็ด เมื่อจำเป็นทุก 6 ชั่วโมง" }
])("keeps the timed reference and its own predicate in $source", ({ source, bare, conditional, pain, cap, modal, unknown }) => {
  for (const view of views(source)) {
    const before = JSON.stringify(view), stages = importCanonicalCourse(view).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const m = stages[0].administrations[0], graph = m.syntax?.instructionGraph;
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.asNeeded).not.toBe(true);
    expect(m.unresolvedFollowUpDose).toBe(true);
    expect(m.schedule?.recurrence?.countMax).toBe(cap);
    expect(graph?.actions).toHaveLength(1);
    const frame = graph!.actions[0];
    expect(frame.predicate.semanticClass).toBe("repeat");
    if (modal) expect(frame.modality).toBeDefined();
    if (!bare) expect(frame.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(frame.args[bare ? 0 : 1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    const guard = graph!.relations?.find(r => r.kind === (conditional ? "if" : "when"));
    expect(guard?.toActionIndex).toBe(0);
    if (pain) expect(guard?.condition).toMatchObject({ coding: { code: "22253000" } });
    else if (!unknown) expect(guard?.condition).toMatchObject({ conceptId: "needed" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
    if (unknown) expect(th).toContain("Koryl");
    else if (!conditional) expect(th).toContain(pain ? "เมื่อปวด" : "เมื่อจำเป็น");
    expect(hasUntranslatedText(view, "th")).toBe(Boolean(unknown));
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it.each([
  { lead: "1 tablet now, ", definesDose: false },
  { lead: "1 tablet now then ", definesDose: false },
  { lead: "Take 1 tablet now and ", definesDose: false },
  { lead: "Take 1 tablet now and ", definesDose: true }
])("keeps the occurrence cap on its selected role for $lead retake (definesDose $definesDose)", ({ lead, definesDose }) => {
  const options = { instructionActionMap: { retake: { ...provider, definesDose } } };
  for (const view of views(lead + "retake 2 tablets every 6 hours when needed up to 3 doses", options)) {
    const stages = importCanonicalCourse(view).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(definesDose ? 2 : 1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[members.length - 1].schedule?.recurrence?.countMax).toBe(3);
    const total = () => calculateTotalUnits({ dosage: view, ...query });
    if (definesDose) {
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[1].asNeeded).toBe(true);
      expect(total()).toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "maximum" });
    } else {
      expect(members[0].unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(view, query)).toEqual(first);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([
  { tail: "repeat blood test every 6 hours when needed", object: "blood test" },
  { tail: "repeat Koryl every 6 hours if needed", object: "Koryl" },
  { tail: "retake 2 tablets every 6 hours when needed", object: "2 tablets", custom: true }
])("keeps the direct Object of $tail outside the medication total", ({ tail, object, custom }) => {
  const options = custom ? { instructionActionMap: { retake: { ...provider, definesDose: false, acceptsAmount: false } } } : undefined;
  for (const view of views("1 tablet now and " + tail, options)) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(1);
    const action = members[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args).toMatchObject([{ role: "object", text: object }, { role: "time", coding: { code: "Q6H" } }]);
    expect(members[0].unresolvedFollowUpDose).not.toBe(true);
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});

it.each([
  { source: "1 tablet now or repeat if needed", untimed: true },
  { source: "1 tablet now or repeat every 6 hours if needed" },
  { source: "1 tablet now or repeat if needed every 6 hours" },
  { source: "1 tablet now or repeat every 6 hours if pain persists", pain: true },
  { source: "Take 1 tablet now or repeat the dose every 6 hours when needed", when: true },
  { source: "1 tablet now or repeat every 6 hours when needed up to 3 doses", when: true, cap: 3 },
  { source: "1 tablet now or repeat every 6 hours if Koryl", unknown: true },
  { source: "1 tablet now or repeat 2 tablets after 6 hours if needed", amount: true, elapsed: true },
  { source: "Take 1 tablet now or repeat 2 tablets if needed after 6 hours", amount: true, elapsed: true },
  { source: "1 tablet now or retake 2 tablets every 6 hours when needed", amount: true, when: true, custom: true },
  { source: "1 เม็ดทันที หรือกินซ้ำ ทุก 6 ชั่วโมงเมื่อจำเป็น", when: true },
  { source: "1 เม็ดทันที หรือกินซ้ำ เมื่อจำเป็นทุก 6 ชั่วโมง", when: true },
  { source: "1 เม็ดทันที หรืออาจกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงถ้าจำเป็น", amount: true, modal: true }
])("requires a choice before scheduling either operand of $source",
  ({ source, untimed, when, cap, unknown, pain, amount, elapsed, custom, modal }) => {
    const options = custom ? { instructionActionMap: { retake: { ...provider, definesDose: false } } } : undefined;
    for (const view of views(source, options)) {
      const before = JSON.stringify(view), stages = importCanonicalCourse(view).stages;
      expect(stages).toHaveLength(1);
      const members = stages[0].administrations;
      expect(members).toHaveLength(2);
      const [initial, branch] = members;
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(initial.asNeeded).not.toBe(true);
      expect(initial.schedule?.recurrence?.countMax).toBeUndefined();
      expect(initial.schedule?.recurrence?.period).toBeUndefined();
      expect(initial.delayMinutes).toBeUndefined();
      expect(branch.amounts ?? []).toEqual([]);
      expect(branch.schedule?.recurrence?.countMax).toBe(cap);
      const graph = branch.syntax?.instructionGraph, frame = graph!.actions[0];
      expect(frame.predicate.semanticClass).toBe("repeat");
      if (amount) expect(frame.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      if (modal) expect(frame.modality).toBeDefined();
      if (untimed) expect(frame.args).toEqual([]);
      else if (elapsed) expect(frame.args[1]).toMatchObject({ role: "duration", relation: "after", quantity: { value: 6, unit: "h" } });
      else expect(frame.args[frame.args.length - 1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
      const guard = graph?.relations?.find(r => r.kind === (when ? "when" : "if"));
      expect(guard?.toActionIndex).toBe(0);
      if (pain) expect(guard?.condition).toMatchObject({ coding: { code: "22253000" }, aspect: "persists" });
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("immediately or ");
      expect(th).toContain("ทันที หรือ ");
      if (!untimed && !elapsed) expect(th.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
      if (unknown) {
        expect(th).toContain("Koryl");
        expect(hasUntranslatedText(view, "th")).toBe(true);
      }
      const error = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => nextDueDoses(view, query)).toThrowError(error);
      expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrowError(error);
      expect(JSON.stringify(view)).toBe(before);
    }
  });

it.each([
  { source: "1 tablet now or repeat 2 tablets every 6 hours when needed or call the clinic" },
  { source: "Take 1 tablet now or repeat 2 tablets every 6 hours if pain persists or call the clinic", pain: true },
  { source: "1 tablet now or repeat 2 tablets every 6 hours as needed or call the clinic" },
  { source: "Take 1 tablet now or repeat 2 tablets as needed every 6 hours or call the clinic" },
  { source: "1 tablet now or retake 2 tablets every 6 hours when needed or call the clinic", object: true },
  { source: "1 เม็ดทันที หรือกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงเมื่อจำเป็น หรือโทรติดต่อคลินิก" },
  { source: "กิน 1 เม็ดทันที หรือกินซ้ำ 2 เม็ด ทุก 6 ชั่วโมงถ้าจำเป็น หรือโทรติดต่อคลินิก" }
])("binds both ends of the local disjunction in $source", ({ source, object, pain }) => {
  const options = object ? { instructionActionMap: { retake: { ...provider, acceptsAmount: false, definesDose: false } } } : undefined;
  for (const view of views(source, options)) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(2);
    const other = members[1], graph = other.syntax?.instructionGraph;
    expect(other.amounts ?? []).toEqual([]);
    expect(graph?.actions).toHaveLength(2);
    const repeat = graph!.actions[0];
    expect(repeat.predicate.semanticClass).toBe("repeat");
    if (object) expect(repeat.args[0]).toMatchObject({ role: "object", text: "2 tablets" });
    else expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(repeat.args.find(arg => arg.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    if (pain) expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ aspect: "persists" })
    }));
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/2 tablets/gi)).toHaveLength(1);
    expect(en.match(/ or /gi)).toHaveLength(2);
    expect(th.match(/ หรือ /gu)).toHaveLength(2);
    expect(th).toContain("โทรติดต่อคลินิก");
    expect(() => nextDueDoses(view, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  { action: "repeat 2 tablets" },
  { action: "repeat the dose" },
  { action: "repeat blood test" },
  { action: "retake 2 tablets", definesDose: false },
  { action: "retake 2 tablets", definesDose: true }
])("keeps the maximum separate from the Amount for $action (definesDose $definesDose)", ({ action, definesDose }) => {
  const options = definesDose === undefined ? undefined : { instructionActionMap: { retake: { ...provider, definesDose } } };
  for (const view of views("1 tablet now or " + action + " every 6 hours when needed up to 3 doses", options)) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
    expect(members[1].schedule?.recurrence?.countMax).toBe(3);
    if (definesDose) expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    else expect(members[1].amounts ?? []).toEqual([]);
    expect(() => nextDueDoses(view, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  { source: "1 tablet now, repeat 2 tablets if Koryl every 6 hours", unknown: true },
  { source: "1 tablet now, repeat 2 tablets if Koryl every 6 hours or call the clinic", unknown: true, call: true },
  { source: "Take 1 tablet now, repeat 2 tablets if Koryl every 6 hours or wash hands", unknown: true, wash: true },
  { source: "1 tablet now then repeat 2 tablets if Koryl every 6 hours or wash hands", unknown: true, wash: true },
  { source: "1 tablet now and repeat 2 tablets if pain persists every 6 hours or wash hands", pain: true, wash: true },
  { source: "Take 1 tablet now, repeat 2 tablets every 6 hours if needed or wash hands", wash: true },
  { source: "1 tablet now and repeat 2 tablets as needed every 6 hours or wash hands", manner: true, wash: true },
  { source: "1 tablet now then repeat 2 tablets every 6 hours PRN or wash hands", manner: true, wash: true },
  { source: "1 tablet now and retake 2 tablets every 6 hours if needed or wash hands", custom: true, wash: true },
  { source: "Take 1 tablet now, retake 2 tablets if Koryl every 6 hours or wash hands", unknown: true, custom: true, wash: true },
  { source: "1 tablet now then retake 2 tablets if Koryl every 6 hours or wash hands", unknown: true, custom: true, procedure: true, wash: true },
  { source: "1 tablet now, retake 2 tablets every 6 hours if pain persists or wash hands", custom: true, procedure: true, pain: true, wash: true },
  { source: "1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมงถ้าจำเป็น หรือล้างมือ", wash: true },
  { source: "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมงถ้าจำเป็น หรือล้างมือ", wash: true },
  { source: "1 เม็ดทันที, กินซ้ำทุก 6 ชั่วโมงถ้ายังปวด หรือล้างมือ", bare: true, pain: true, wash: true }
])("binds the indication and recurrence to the dependent action in $source",
  ({ source, unknown, pain, manner, custom, procedure, bare, call, wash }) => {
    const options = custom ? { instructionActionMap: { retake: {
      ...provider, acceptsAmount: !procedure, definesDose: false
    } } } : undefined;
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const m = course.stages[0].administrations[0], graph = m.syntax?.instructionGraph;
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.asNeeded).not.toBe(true);
      expect(graph?.actions).toHaveLength(wash || call ? 2 : 1);
      const [repeat, other] = graph!.actions;
      expect(repeat.predicate.lemma).toBe(custom ? "retry" : "repeat");
      if (procedure) expect(repeat.args[0]).toMatchObject({ role: "object", text: "2 tablets" });
      else if (!bare) expect(repeat.args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
      expect(repeat.args.find(arg => arg.role === "time")).toMatchObject({ coding: { code: "Q6H" } });
      if (manner) expect(repeat.args.some(arg => arg.role === "manner")).toBe(true);
      else {
        const guard = graph?.relations?.find(r => r.kind === "if");
        expect(guard?.toActionIndex).toBe(0);
        const condition = guard?.condition;
        if (!condition || "operator" in condition) throw new Error("Expected the local predicate");
        if (unknown) {
          expect(condition.text).toBe("Koryl");
          expect(condition.coding).toBeUndefined();
          expect(hasUntranslatedText(input, "th")).toBe(true);
        } else if (pain) expect(condition.coding?.code).toBe("22253000");
        else expect(condition.conceptId).toBe("needed");
      }
      if (wash || call) {
        expect(other.predicate.lemma).toBe(wash ? "wash" : "call");
        expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
          coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
        }));
      }
      for (const [locale, time, connector] of [["en", "6 hours", " or "], ["th", "6 ชั่วโมง", " หรือ "]]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(time)).toHaveLength(2);
        if (unknown) expect(text.split("Koryl")).toHaveLength(2);
        if (wash || call) {
          expect(text.split(connector)).toHaveLength(2);
          expect(text.indexOf(time)).toBeLessThan(text.indexOf(connector));
        }
      }
      expect(nextDueDoses(input, query)).toEqual(first);
      const total = () => calculateTotalUnits({ dosage: input, ...query });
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

it.each(["vomiting more than 3 times a day", "Koryl twice daily"])(
  "keeps the entire observed or registered predicate %s outside the repeat's Time", text => {
    const registered = text === "Koryl twice daily";
    const options = registered ? { symptomMap: { [text]: {
      text, coding: { system: "urn:clinic:condition", code: "whole" }, i18n: { en: text, th: "เงื่อนไขเฉพาะ" }
    } } } : undefined;
    for (const input of views("Take 1 tablet now, repeat 2 tablets if " + text, options)) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      const graph = m.syntax?.instructionGraph;
      expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
        toActionIndex: 0, condition: { text, ...(registered ? { coding: { code: "whole" } } : {}) }
      });
      expect(graph?.actions[0].args.some(a => a.role === "time")).toBe(false);
      expect(nextDueDoses(input, query)).toEqual(first);
    }
  });
