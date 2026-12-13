import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 12, durationValue: 4, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = options === undefined ? parseSig(source) : parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

function bounded(source: string, limit: { count: number } | { countMax: number }, terminal = false) {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, rest] = c.stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.asNeeded).toBeFalsy();
    expect(rest.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", ...limit });
    expect(rest.amounts?.[0].quantity?.value).toBe(1);
    if (terminal) expect(rest.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
    expect(nextDueDoses(dosage, query).map(t => t.slice(11, 16))).toEqual(["00:00", "06:00", "12:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
  }
}

it("applies a leading occurrence count only to the later administrations", () => {
  bounded("Take 1 tablet now, then repeat for 2 doses every 6 hours", { count: 2 });
});

it("retains the initial dose outside a trailing occurrence count", () => {
  bounded("Take 1 tablet now, then repeat every 6 hours for 2 doses", { count: 2 });
});

it("distinguishes a trailing additional count from a second amount", () => {
  bounded("Take 1 tablet now and repeat q6h 2 more times", { count: 2 });
});

it("keeps an additional occurrence noun before compact cadence", () => {
  bounded("Take 1 tablet now; repeat 2 more doses q6h", { count: 2 });
});

it("restricts the upper bound to Repeat after a comma", () => {
  bounded("Take 1 tablet now, repeat up to 2 doses q6h", { countMax: 2 });
});

it("retains the eye recipient when the count precedes the interval", () => {
  for (const dosage of views("Instill 1 drop in the right eye now, then repeat for 2 doses every 6 hours")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations[0].target?.coding?.[0]?.code)).toEqual(["1290032005", "1290032005"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
  }
});

it("starts the two-day course on the first repeated dose", () => {
  for (const dosage of views("Take 1 tablet now, then repeat for 2 days every 6 hours")) {
    const due = nextDueDoses(dosage, query);
    expect(due).toHaveLength(9);
    expect(due[8].slice(0, 16)).toBe("2027-01-03T00:00");
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(9);
  }
});

it("preserves a prohibition without scheduling more doses", () => {
  for (const dosage of views("Take 1 tablet now, then do not repeat for 2 doses every 6 hours")) {
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not repeat/i);
  }
});

it.each([
  "every 6 hours for 2 doses then stop",
  "for 2 doses every 6 hours; then stop",
  "2 more doses q6h and stop",
  "up to 2 doses q6h then stop"
])("retains the occurrence bound and terminal action in %s", tail => {
  const source = "Take 1 tablet now, then repeat " + tail;
  bounded(source, tail.startsWith("up to") ? { countMax: 2 } : { count: 2 }, true);
});

it.each([
  "Take 1 tablet now, then repeat for 3 doses every 6 hours then stop",
  "Instill 1 drop in the right eye now, then repeat for 3 doses every 6 hours then stop",
  "กิน 1 เม็ดทันที, กินซ้ำ ทุก 6 ชั่วโมง จำนวน 3 ครั้ง แล้วหยุดยา"
])("keeps the immediate administration outside the three repeats in %s", source => {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, rest] = c.stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.syntax?.instructionGraph).toBeUndefined();
    expect(rest.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", count: 3 });
    expect(rest.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
    expect(rest.target).toEqual(initial.target);
    expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16))).toEqual(["01T00:00", "01T06:00", "01T12:00", "01T18:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});

it("keeps a postposed condition on the following directive of a registered Repeat", () => {
  const options = { instructionActionMap: { retake: { code: "redo", display: "Retake", procedural: true,
    semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, then retake for 3 doses every 6 hours then stop if dizzy", options)) {
    const [initial, rest] = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
    expect(initial.asNeeded).toBeFalsy();
    expect(rest.asNeeded).toBeFalsy();
    const graph = rest.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0, condition: { text: "dizzy" } });
    expect(nextDueDoses(dosage, query)).toHaveLength(4);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});

it("retains a guarded repeat as a dependent instruction even before a terminal directive", () => {
  for (const dosage of views("Take 1 tablet now, then repeat every 6 hours for 2 doses PRN then stop")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1]);
    const dose = c.stages[0].administrations[0];
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["repeat", "stop"]);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("closes the bounded course before a prohibition on further repetition", () => {
  for (const dosage of views("Take 1 tablet now, then repeat up to 3 doses q6h then do not repeat")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const rest = c.stages[1].administrations[0];
    expect(rest.schedule?.recurrence).toMatchObject({ countMax: 3, period: 6, periodUnit: "h" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not repeat/i);
    expect(nextDueDoses(dosage, query)).toHaveLength(4);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});

const measured = "Take 1 tablet now, then repeat 2 tablets ";
it.each([
  [measured + "for 3 doses every 6 hours", false, false],
  [measured + "for 3 doses every 6 hours then stop", false, true],
  [measured + "every 6 hours for 3 doses then stop", false, true],
  [measured + "for 3 doses q6h and stop", false, true],
  [measured + "for 3 doses every 6 hours then stop if dizzy", false, true],
  [measured + "up to 3 doses q6h then stop", true, true],
  [measured + "3 more times q6h then stop", false, true],
  [measured + "an additional 3 doses every 6 hours", false, false],
  [measured + "q6h 3 more doses", false, false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง อีก 3 ครั้ง", false, false],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด จำนวน 3 ครั้ง ทุก 6 ชั่วโมง แล้วหยุดยา", false, true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด อีก 3 ครั้ง ทุก 6 ชั่วโมง แล้วหยุดยา", false, true]
] as const)("selects the repeat's own measured dose and occurrence bound in %s", (source, cap, stop) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.map(a => a.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const [initial, repeated] = stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(repeated.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h",
      ...(cap ? { countMax: 3 } : { count: 3 }) });
    const graph = repeated.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.semanticClass) ?? []).toEqual(stop ? ["stop"] : []);
    if (source.endsWith("if dizzy")) expect(graph?.relations?.find(r => r.kind === "if"))
      .toMatchObject({ toActionIndex: 0, condition: { text: "dizzy" } });
    expect(nextDueDoses(dosage, query).map(t => t.slice(11, 16))).toEqual(["00:00", "06:00", "12:00", "18:00"]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({
      totalUnits: 7, quantityKind: cap ? "maximum" : "scheduled"
    });
  }
});

it("keeps the interval and count on the indicated measured repeat before a sequel", () => {
  for (const dosage of views(measured + "for 3 doses every 6 hours PRN then stop")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const initial = stages[0].administrations[0], actions = initial.syntax!.instructionGraph!.actions;
    expect(initial.asNeeded).toBeFalsy();
    expect(actions.map(a => a.predicate.semanticClass)).toEqual(["repeat", "stop"]);
    expect(actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", text: "every 6 hours" },
      { role: "time", text: "for 3 doses", quantity: { value: 3 } },
      { role: "manner", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["for 3 doses every 6 hours", "every 6 hours for 3 doses", "2 more times q6h", "up to 3 doses q6h"])
  ("keeps an ungrounded repeat as a single instruction with %s", tail => {
    for (const dosage of views("Repeat 2 tablets " + tail)) {
      const a = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(a.schedule?.recurrence?.period).toBeUndefined();
      expect(a.syntax?.instructionGraph?.actions).toMatchObject([{ args: [
        { role: "amount", quantity: { value: 2, unit: "tab" } }, { role: "time" }, { role: "time" }
      ] }]);
      expect(nextDueDoses(dosage, query)).toHaveLength(0);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

it.each(["repeat blood tests", "retake 2 tablets", "repeat the dose"])
  ("keeps the cadence and count local to the object of %s", action => {
    const options = { instructionActionMap: { retake: { code: "recheck", display: "Retake", procedural: true,
      semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: false, definesDose: false } } };
    for (const dosage of views("Take 1 tablet now, then " + action + " for 3 doses every 6 hours", options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const a = stages[0].administrations[0];
      expect(a.schedule?.recurrence?.period).toBeUndefined();
      expect(a.syntax?.instructionGraph?.actions).toMatchObject([{ args: [
        { role: "object", text: action.slice(action.indexOf(" ") + 1) },
        { role: "time", text: "every 6 hours" }, { role: "time", text: "for 3 doses", quantity: { value: 3 } }
      ] }]);
      expect(nextDueDoses(dosage, query)).toHaveLength(1);
      if (action === "repeat the dose") {
        expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      } else expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    }
  });

it("selects the count once on an independent provider dose before its indication", () => {
  const options = { instructionActionMap: { retake: { code: "recheck", display: "Retake", procedural: true,
    semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, then retake 2 tablets 2 more times q6h PRN", options)) {
    const [initial, repeated] = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
    expect(initial.asNeeded).toBeFalsy();
    expect(repeated.asNeeded).toBeTruthy();
    expect(repeated.schedule?.recurrence).toMatchObject({ period: 6, count: 2 });
    expect(repeated.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } }
    ]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 5, quantityKind: "maximum" });
  }
});

it.each(["every 8 hours for 3 days", "for 3 days every 8 hours then stop", "for 3 doses every 8 hours and stop",
  "for 3 doses every 8 hours or wash hands"])
  ("uses a procedural Object once after a verbless dose with %s", tail => {
    const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", procedural: true,
      semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: false, definesDose: false } } };
    for (const dosage of views("1 tablet now then retake 2 tablets " + tail, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const a = stages[0].administrations[0], graph = a.syntax!.instructionGraph!;
      expect(a.amounts?.[0].quantity?.value).toBe(1);
      expect(a.schedule?.recurrence?.period).toBeUndefined();
      expect(graph.actions[0].args[0]).toMatchObject({ role: "object", text: "2 tablets" });
      expect(graph.actions[0].args.some(arg => arg.text === "every 8 hours")).toBe(true);
      if (tail.includes(" or ")) expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(nextDueDoses(dosage, query)).toHaveLength(1);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    }
  });

it("keeps a fronted count inside the repeated alternative to a separate procedure", () => {
  for (const dosage of views("1 tablet now then repeat 2 tablets for 3 doses every 8 hours or wash hands")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const graph = stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "time", text: "every 8 hours" }, { role: "time", text: "for 3 doses" }
    ]);
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet now, then repeat ", "for 2 to 3 doses", "every 6 hours", "", false],
  ["Take 1 tablet now, then repeat 2 tablets ", "for 2 to 3 doses", "every 6 hours", " then stop", false],
  ["Take 1 tablet now, then repeat 2 tablets ", "for 2-3 doses", "q6h", " PRN", false],
  ["Take 1 tablet now, then repeat 2 tablets ", "for 2-3 doses", "q6h", " if vomiting", true],
  ["Take 1 tablet now, then repeat ", "for 2 to 3 doses", "every 6 hours", " PRN then stop", true],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ", "จำนวน 2-3 ครั้ง", "ทุก 6 ชั่วโมง", " เมื่อจำเป็น", false],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "จำนวน 2-3 ครั้ง", "ทุก 6 ชั่วโมง", " แล้วหยุดยา", true]
] as const)("retains an unresolved count on %s%s with its own %s%s", (lead, bound, time, tail, reverse) => {
  const source = lead + (reverse ? time + " " + bound : bound + " " + time) + tail;
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(a.asNeeded).toBeFalsy();
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.count).toBeUndefined();
    expect(a.schedule?.recurrence?.countMax).toBeUndefined();
    const graph = a.syntax!.instructionGraph!, repeat = graph.actions[0];
    expect(repeat.predicate.semanticClass).toBe("repeat");
    const times = repeat.args.filter(arg => arg.role === "time");
    expect(times.map(arg => arg.text)).toEqual([time, bound]);
    expect(times[1].quantity).toBeUndefined();
    expect(times[1].normalized).toBeUndefined();
    expect(times[1].span).toEqual({ start: source.indexOf(bound), end: source.indexOf(bound) + bound.length });
    if (tail.includes("stop") || tail.includes("หยุดยา")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    if (tail.includes("PRN")) expect(repeat.args.some(arg => arg.asNeeded)).toBe(true);
    if (tail.includes("เมื่อจำเป็น")) expect(graph.relations?.find(r => r.kind === "when"))
      .toMatchObject({ toActionIndex: 0, condition: { conceptId: "needed" } });
    if (tail.includes("vomiting")) expect(graph.relations?.find(r => r.kind === "if"))
      .toMatchObject({ toActionIndex: 0, condition: { text: "vomiting" } });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(bound);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["repeat", "repeat 2 tablets", "repeat the dose", "repeat 2 blood tests"])
  ("retains a range without a cadence for %s", head => {
    for (const dosage of views("Take 1 tablet now, then " + head + " for 2-3 doses")) {
      const a = importCanonicalCourse(dosage).stages[0].administrations[0];
      const args = a.syntax!.instructionGraph!.actions[0].args;
      const bound = args[args.length - 1];
      expect(bound).toMatchObject({ role: "time", text: "for 2-3 doses" });
      expect(bound.quantity).toBeUndefined();
      expect(bound.normalized).toBeUndefined();
      expect(nextDueDoses(dosage, query)).toHaveLength(1);
      if (head === "repeat 2 blood tests") expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  ["Take 1 tablet now, then repeat for 2 to 3 doses after 6 hours", "for 2 to 3 doses", "after", undefined],
  ["Take 1 tablet now, then repeat after 6 hours for 2 to 3 doses PRN", "for 2 to 3 doses", "after", undefined],
  [measured + "for 2-3 doses in 6 hours", "for 2-3 doses", "in", undefined],
  [measured + "after 6 hours for 3 doses", "for 3 doses", "after", 3],
  [measured + "for 3 doses after 6 hours then stop", "for 3 doses", "after", 3],
  [measured + "after 6 hours 2 more times", "2 more times", "after", 2],
  [measured + "up to 3 doses after 6 hours", "up to 3 doses", "after", 3],
  ["กิน 1 เม็ดทันที, กินซ้ำ จำนวน 2-3 ครั้ง หลังจาก 6 ชั่วโมง", "จำนวน 2-3 ครั้ง", "after", undefined],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด หลังจาก 6 ชั่วโมง จำนวน 3 ครั้ง", "จำนวน 3 ครั้ง", "after", 3]
] as const)("keeps the point distinct from an interval in %s", (source, phrase, relation, count) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.count).toBeUndefined();
    expect(a.schedule?.recurrence?.countMax).toBeUndefined();
    const graph = a.syntax!.instructionGraph!, args = graph.actions[0].args;
    const bound = args.find(arg => arg.role === "time")!;
    expect(bound.text).toBe(phrase);
    expect(bound.quantity?.value).toBe(count);
    expect(bound.quantity?.comparator).toBe(phrase.startsWith("up to") ? "<=" : undefined);
    expect(args.filter(arg => arg.role === "duration")).toMatchObject([
      { relation, quantity: { value: 6, unit: "h" } }
    ]);
    if (source.endsWith("PRN")) expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (source.endsWith("stop")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(text.match(/6 hours/g)).toHaveLength(1);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("prevents an occurrence numeral from also heading a medication amount", () => {
  const options = { instructionActionMap: { retake: { code: "again", display: "Retake", procedural: true,
    semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: false, definesDose: false } } };
  for (const dosage of views("Take 1 tablet now, then retake 2 tablets after 6 hours 2 more times PRN", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 tablets" }, { role: "time", text: "2 more times", quantity: { value: 2 } },
      { role: "duration", relation: "after" }, { role: "manner", asNeeded: true }
    ]);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  "1 tablet now, repeat after 6 hours up to 3 doses then stop",
  "1 tablet now, repeat after 6 hours, up to 3 doses then stop",
  "1 tablet now, repeat 2 tablets after 6 hours up to 3 doses then stop",
  "1 tablet now, repeat 2 tablets after 6 hours, up to 3 doses then stop",
  "1 tablet now, repeat 2 tablets after 6 hours, up to 3 doses PRN",
  "1 tablet now, repeat 2 tablets after 6 hours, up to 3 doses if vomiting",
  "1 tablet now, repeat 2 tablets after 6 hours, up to 3 doses for pain",
  "1 tablet now, repeat 2 blood tests after 6 hours, up to 3 doses PRN",
  "Take 1 tablet now then repeat after 6 hours up to 3 doses PRN",
  "Take 1 tablet now then repeat 2 tablets after 6 hours up to 3 doses PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด หลัง 6 ชั่วโมง ไม่เกิน 3 ครั้ง แล้วหยุดยา"
])("closes the elapsed repeat with its own limit before the continuation in %s", source => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.amounts?.[0].quantity?.value).toBe(1);
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.countMax).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    const graph = a.syntax!.instructionGraph!, args = graph.actions[0].args;
    expect(args.filter(arg => arg.role === "time")).toMatchObject([{ quantity: { value: 3, comparator: "<=" } }]);
    expect(args.filter(arg => arg.role === "duration")).toMatchObject([
      { relation: "after", quantity: { value: 6, unit: "h" } }
    ]);
    if (source.endsWith("PRN")) expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (source.endsWith("for pain")) expect(args.find(arg => arg.role === "manner")?.text).toBe("for pain");
    if (source.endsWith("vomiting")) expect(graph.relations?.find(r => r.kind === "if"))
      .toMatchObject({ toActionIndex: 0, condition: { text: "vomiting" } });
    if (source.endsWith("stop") || source.endsWith("หยุดยา")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet now, then repeat for 2-3 doses", "ทำซ้ำ for 2-3 doses"],
  [measured + "for 2-3 doses", "2 เม็ด for 2-3 doses"],
  [measured + "for 2 to 3 doses every 6 hours then stop", "ทุก 6 ชั่วโมง for 2 to 3 doses"],
  [measured + "every 6 hours for 2-3 doses PRN", "ทุก 6 ชั่วโมง for 2-3 doses"],
  [measured + "after 6 hours for 2-3 doses", "หลัง 6 ชั่วโมง for 2-3 doses"],
  ["กิน 1 เม็ดทันที, กินซ้ำ จำนวน 2-3 ครั้ง", "ทำซ้ำจำนวน 2-3 ครั้ง"]
])("respects the word boundary of an untranslated Time in %s", (source, phrase) => {
  for (const dosage of views(source)) {
    for (const style of ["long", "short"] as const) {
      expect(formatSig(dosage, style, { locale: "th", realizationMode: "normalized" })).toContain(phrase);
    }
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["1 tablet now, repeat ", "at most 3 times in 6 hours", ""],
  ["1 tablet now, repeat ", "at most 3 times in 6 hours", " then stop"],
  ["Take 1 tablet now then repeat ", "at most 3 times in 6 hours", " PRN"],
  ["Take 1 tablet now then repeat ", "max 3 doses per day", " for pain"],
  [measured, "at most 3 times in 6 hours", " then stop"],
  [measured, "up to 3 times a day", " if vomiting"],
  [measured, "up to 3 doses within 24 hours", ""],
  ["Take 1 tablet now, repeat the dose ", "at most 3 times in any 6 hours", ""],
  ["Take 1 tablet now, repeat 2 blood tests ", "at most 3 times in 6 hours", " PRN"],
  ["กิน 1 เม็ดทันที, กินซ้ำ ", "ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง", ""],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ", "ไม่เกิน 3 ครั้ง ภายใน 24 ชั่วโมง", " แล้วหยุดยา"]
])("keeps the entire maximum window with %s%s%s", (lead, bound, tail) => {
  for (const dosage of views(lead + bound + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.amounts?.[0].quantity?.value).toBe(1);
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    const graph = a.syntax!.instructionGraph!, args = graph.actions[0].args;
    if (lead === measured || lead.includes("2 เม็ด")) expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2 } });
    expect(args.filter(arg => arg.role === "duration")).toHaveLength(0);
    expect(args.filter(arg => arg.role === "time")).toMatchObject([
      { text: bound, authoredPhrase: true, span: { start: lead.length, end: lead.length + bound.length } }
    ]);
    if (tail === " PRN") expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (tail === " for pain") expect(args.find(arg => arg.role === "manner")?.text).toBe("for pain");
    if (tail === " if vomiting") expect(graph.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    if (tail.includes("stop") || tail.includes("หยุดยา")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    if (lead.includes("blood tests")) expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["1 tablet now, repeat ", "Take 1 tablet now, repeat the dose "])(
  "distinguishes a preceding elapsed reference from a maximum denominator in %s", lead => {
    for (const dosage of views(lead + "in 6 hours at most 3 times")) {
      const a = importCanonicalCourse(dosage).stages[0].administrations[0];
      const args = a.syntax!.instructionGraph!.actions[0].args;
      expect(args.find(arg => arg.role === "duration")).toMatchObject({ relation: "in", quantity: { value: 6, unit: "h" } });
      expect(args.find(arg => arg.role === "time")).toMatchObject({ quantity: { value: 3, comparator: "<=" } });
      expect(nextDueDoses(dosage, query)).toHaveLength(1);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it("keeps a complete registered object even when its suffix resembles a maximum", () => {
  const nominal = "2 tablets up to 3 doses in 24 hours";
  const options = { instructionConceptMap: {
    [nominal]: { code: "plan-x", display: "Plan X", role: AdviceArgumentRole.Object, system: "urn:clinic" }
  } };
  for (const dosage of views("Take 1 tablet now, repeat " + nominal, options)) {
    const a = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(a.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "object", text: nominal }]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  ["Take 1 tablet now, then repeat every 8 hours max 3 doses per day", 1],
  ["Take 1 tablet now, then repeat q8h, max 3 doses per day", 1],
  ["Take 1 tablet now, then repeat max 3 doses per day every 8 hours", 1],
  ["Take 1 tablet now, then repeat max 3 doses per day, every 8 hours", 1],
  ["1 tablet now then repeat max 3 doses per day every 8 hours", 1],
  [measured + "max 3 doses per day every 8 hours then stop", 2],
  [measured + "every 8 hours, max 3 doses per day", 2],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ไม่เกิน 3 ครั้งต่อวัน ทุก 8 ชั่วโมง", 2],
  ["กิน 1 เม็ดทันที, กินซ้ำ ทุก 8 ชั่วโมง ไม่เกิน 3 ครั้งต่อวัน", 1]
] as const)("licenses a separate recurrence and keeps its period limit local in %s", (source, amount) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, later] = stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(later.amounts?.[0].quantity?.value).toBe(amount);
    expect(later.schedule?.recurrence).toMatchObject({
      period: 8, periodUnit: "h", occurrenceCap: { max: 3, period: 1, periodUnit: "d" }
    });
    if (source.endsWith("stop")) expect(later.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("stop");
    const due = nextDueDoses(dosage, query);
    expect(due.slice(0, 4).map(t => t.slice(8, 16))).toEqual(["01T00:00", "01T08:00", "01T16:00", "02T00:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1 + 11 * amount);
  }
});

it.each([
  ["Take 1 tablet now, then repeat q8h, max 3 doses per day PRN", "max 3 doses per day"],
  [measured + "up to 3 times in 24 hours every 8 hours if vomiting", "up to 3 times in 24 hours"],
  ["Take 1 tablet now, then repeat 2 blood tests every 8 hours max 3 doses per day", "max 3 doses per day"]
])("keeps a dependent or procedural interval and window on the same action in %s", (source, bound) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    const g = a.syntax!.instructionGraph!, args = g.actions[0].args;
    expect(args.filter(arg => arg.role === "time").map(arg => arg.text)).toEqual([
      source.includes("q8h") ? "q8h" : "every 8 hours", bound
    ]);
    if (source.endsWith("PRN")) expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (source.endsWith("vomiting")) expect(g.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Take 1 tablet now, repeat at most 3 times in 6 hours for 2 days",
  "Take 1 tablet now, repeat for 2 days, at most 3 times in 6 hours",
  measured + "at most 3 times in 6 hours, for 2 days",
  measured + "for 2 days at most 3 times in 6 hours",
  measured + "for 2 days at most 3 times in 6 hours PRN",
  measured + "at most 3 times in 6 hours for 2 days then stop",
  measured + "after 6 hours up to 3 doses per day for 2 days",
  "Take 1 tablet now, repeat 2 blood tests at most 3 times in 6 hours for 2 days",
  "กิน 1 เม็ดทันที, กินซ้ำ ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง เป็นเวลา 2 วัน",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด เป็นเวลา 2 วัน ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง"
])("keeps a course and a period maximum on one dependent action in %s", source => {
  const window = source.includes("ไม่เกิน") ? "ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง" :
    source.includes("up to") ? "up to 3 doses per day" : "at most 3 times in 6 hours";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const a = stages[0].administrations[0];
    expect(a.amounts?.[0].quantity?.value).toBe(1);
    expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    const graph = a.syntax!.instructionGraph!, args = graph.actions[0].args;
    if (source.startsWith(measured) || source.includes("2 เม็ด")) {
      expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2 } });
    }
    expect(args.filter(arg => arg.role === "time")).toMatchObject([
      { text: window, authoredPhrase: true, span: { start: source.indexOf(window), end: source.indexOf(window) + window.length } }
    ]);
    expect(args.find(arg => arg.relation === "for")).toMatchObject({ role: "duration", quantity: { value: 2, unit: "d" } });
    if (source.includes("after")) expect(args.find(arg => arg.relation === "after")).toMatchObject({ quantity: { value: 6, unit: "h" } });
    if (source.endsWith("PRN")) expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (source.endsWith("stop")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    if (source.includes("blood tests")) expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet now, then repeat in 6 hours max 3 times a day", "in", "max 3 times a day"],
  ["Take 1 tablet now, then repeat after 6 hours max 3 times a day PRN", "after", "max 3 times a day"],
  [measured + "in 6 hours max 3 doses per day then stop", "in", "max 3 doses per day"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ใน 6 ชั่วโมง ไม่เกิน 3 ครั้งต่อวัน แล้วหยุดยา", "in", "ไม่เกิน 3 ครั้งต่อวัน"]
])("distinguishes a relative point and a separate period maximum in %s", (source, relation, text) => {
  for (const dosage of views(source)) {
    const a = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(a.asNeeded).toBeFalsy();
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    const graph = a.syntax!.instructionGraph!, args = graph.actions[0].args;
    expect(args.find(arg => arg.role === "duration")).toMatchObject({ relation, quantity: { value: 6, unit: "h" } });
    expect(args.find(arg => arg.role === "time")).toMatchObject({ text, authoredPhrase: true });
    if (source.endsWith("PRN")) expect(args.some(arg => arg.asNeeded)).toBe(true);
    if (source.endsWith("stop") || source.endsWith("หยุดยา")) expect(graph.actions[1].predicate.semanticClass).toBe("stop");
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
