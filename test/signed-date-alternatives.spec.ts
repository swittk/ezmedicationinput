import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const timing = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

const query = { ...timing, frequencyDefaults: {
  byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
  byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
} };
const week = { durationUnit: FhirPeriodUnit.Day, durationValue: 7 };

type Input = ReturnType<typeof views>[number];

function onlyWarnings(input: Input) {
  const members = importCanonicalCourse(input).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].schedule).toBeUndefined();
  expect(nextDueDoses(input, query)).toEqual([]);
  expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
    .toThrow(expect.objectContaining({ code: "missing-dose" }));
  return members[0].syntax!.instructionGraph!;
}

it("keeps both dated choices and conjunctions inside the complete negative directive", () => {
  for (const dates of [
    "on 2027-01-05 or 2027-01-08", "on 2027-01-05 or on 2027-01-08",
    "on 2027-01-05 and 2027-01-08"
  ]) for (const input of views(parseSig("Do not take 1 tablet daily " + dates + "."))) {
    const graph = onlyWarnings(input);
    expect(graph.actions).toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate", args: [
      { role: "amount", quantity: { value: 1, unit: "tab" } },
      { role: "time", coding: { code: "QD" } }, { role: "time", text: dates }
    ] }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Do not take 1 tablet daily " + dates);
  }
});

it("keeps a dated condition on its actual negative action", () => {
  const source = "Do not take 1 tablet daily on 2027-01-05 or 2027-01-08 if dizzy.";
  for (const input of views(parseSig(source))) {
    const graph = onlyWarnings(input);
    expect(graph.actions[0].polarity).toBe("negate");
    expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    expect(graph.actions[0].args[2]).toMatchObject({ role: "time", text: "on 2027-01-05 or 2027-01-08" });
  }
});

it("preserves an independent positive choice of dates", () => {
  const parsed = parseSig("Take 1 tablet daily on 2027-01-05 or 2027-01-08.");
  for (const input of views(parsed)) {
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("5 Jan 2027 or ");
    expect(text).toContain("8 Jan 2027");
  }
});

it("owns both dated boundaries on a prohibition with its own recurrence", () => {
  for (const cadence of ["daily", "every 6 hours"]) {
    const parsed = parseSig("Do not take 1 tablet " + cadence + " from 2027-01-05 through 2027-01-10.");
    for (const input of views(parsed)) {
      const action = onlyWarnings(input).actions[0];
      expect(action.polarity).toBe("negate");
      expect(action.args.filter(a => a.role === "time").map(a => a.text).join(" "))
        .toBe(cadence + " from 2027-01-05 through 2027-01-10");
    }
  }
});

it("binds a clock or clock list to the negative head in either date order", () => {
  for (const [time, expected] of [
    ["starting 2027-01-05 at 08:00", ["starting 2027-01-05", "08:00"]],
    ["at 08:00 starting 2027-01-05", ["08:00", "starting 2027-01-05"]],
    ["starting 2027-01-05 at 08:00 and 20:00", ["starting 2027-01-05", "08:00", "20:00"]],
    ["at 08:00 or 20:00", ["at 08:00 or 20:00"]]
  ] as const) for (const input of views(parseSig("Do not take 1 tablet daily " + time + "."))) {
    const action = onlyWarnings(input).actions[0];
    expect(action.polarity).toBe("negate");
    expect(action.args.map(a => a.text)).toEqual(["1 tablet", "daily", ...expected]);
  }
});

it("preserves the signed Thai coordination through a dated or weekly selector", () => {
  for (const [cadence, restriction] of [
    ["วันละครั้ง", "ตั้งแต่วันที่ 5/1/2570"],
    ["วันละครั้ง", "ทุกวันจันทร์"],
    ["วันละสองครั้ง", "ทุกวันอังคาร"]
  ]) for (const input of views(parseSig("ห้ามบดหรือรับประทาน 1 เม็ด " + cadence + " " + restriction))) {
    const graph = onlyWarnings(input);
    expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["take", "negate"]]);
    expect(graph.actions[1].args.map(a => a.text)).toEqual(["1 เม็ด", cadence, restriction]);
    const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(text).toContain("ห้ามบด");
    expect(text).toContain("ห้ามรับประทาน");
    expect(text).toContain(restriction);
  }
});

it("does not add a prohibited clock to an independent earlier or later tablet", () => {
  for (const [source, totalUnits] of [
    ["Take 1 tablet daily at 20:00. Do not take 1 tablet daily at 08:00.", 7],
    ["Take 1 tablet daily at 20:00. Do not take 1 tablet daily at 08:00 starting 2027-01-05.", 7],
    ["Do not take 1 tablet daily at 08:00. Take 2 tablets daily at 20:00.", 14]
  ] as const) for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax!.instructionGraph!.actions.some(a => a.polarity === "negate" &&
      a.args.some(arg => arg.role === "time" && arg.normalized === "08:00:00"))).toBe(true);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits, unit: "tab" });
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T20:00:00+00:00", "2027-01-05T20:00:00+00:00"]);
  }
});

it("retains an unresolved weekday choice as complete advice without silently selecting Monday", () => {
  for (const verb of ["take", "crush or take"]) {
    const parsed = parseSig("Take 1 tablet daily. Do not " + verb + " 1 tablet daily on Monday or Thursday.");
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.excludedWeekdays).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions.some(a => a.polarity === "negate" &&
        a.args.some(arg => arg.role === "time" && arg.text === "on Monday or Thursday"))).toBe(true);
      expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});

it("keeps two independently guarded literal calendars as separate prohibitions", () => {
  const source = "Do not take 1 tablet daily on 2027-01-05 or 2027-01-08 if dizzy. " +
    "Do not take 2 tablets every 6 hours from 2027-01-07 through 2027-01-10 if rash.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of views(parsed)) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.every(member => !member.schedule && !member.amounts?.length && !member.asNeeded)).toBe(true);
    for (const [index, amount, date, condition] of [
      [0, 1, "on 2027-01-05 or 2027-01-08", "dizzy"],
      [1, 2, "from 2027-01-07 through 2027-01-10", "rash"]
    ] as const) {
      const graph = members[index].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ polarity: "negate", args: [
        { role: "amount", quantity: { value: amount, unit: "tab" } },
        { role: "time" }, { role: "time", text: date }
      ] }]);
      expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { text: condition } }]);
    }
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "วันที่ 5/1/2570 หรือวันที่ 8/1/2570",
  "ตั้งแต่วันที่ 5/1/2570 ถึงวันที่ 10/1/2570"
])("keeps the authored Thai literal calendar as a negative Action: %s", date => {
  const parsed = parseSig("ห้ามรับประทาน 1 เม็ด วันละครั้ง " + date, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of views(parsed)) {
    const graph = onlyWarnings(input);
    expect(graph.actions).toMatchObject([{ polarity: "negate", args: [
      { role: "amount", quantity: { value: 1, unit: "tab" } },
      { role: "time", text: "วันละครั้ง" }, { role: "time", text: date }
    ] }]);
  }
});

it("keeps both unresolved weekday names in an undosed warning, including a repeated governor", () => {
  for (const [body, text] of [
    ["Do not take 1 tablet daily on Monday or Thursday.", "on Monday or Thursday"],
    ["ห้ามรับประทาน 1 เม็ด วันละครั้ง วันจันทร์หรือวันพฤหัสบดี.", "วันจันทร์หรือวันพฤหัสบดี"],
  ]) {
    const parsed = parseSig(body);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const graph = onlyWarnings(input);
      expect(graph.actions).toMatchObject([{ polarity: "negate", args: [
        { role: "amount" }, { role: "time" }, { role: "time", text }
      ] }]);
    }
  }
  const p = parseSig("Take 1 tablet daily. Do not take 1 tablet daily on Monday or on Thursday.");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 7 });
    expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions.some(action =>
      action.polarity === "negate" && action.args.some(arg => arg.text === "on Monday or on Thursday"))).toBe(true);
  }
});

it("keeps an unresolved weekday warning from narrowing a Thai standing dose", () => {
  const text = "วันจันทร์หรือวันพฤหัสบดี";
  const p = parseSig("รับประทาน 1 เม็ด วันละครั้ง. ห้ามรับประทาน 1 เม็ด วันละครั้ง " + text + ".");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.excludedWeekdays).toBeUndefined();
    expect(member.syntax?.instructionGraph?.actions.some(action =>
      action.polarity === "negate" && action.args.some(arg => arg.text === text))).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 7 });
  }
});

it("keeps a separate exact clock and quantity beside a completed unresolved weekday warning", () => {
  const p = parseSig("Take 1 tablet daily. Do not crush or take 1 tablet daily on Monday or on Thursday. Take 2 tablets daily at 20:00.");
  const reads = [p, ...(["en", "th"] as const).map(locale =>
    parseSig(formatSig(p.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
  for (const read of reads) for (const view of views(read)) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    const actions = members[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush","negate"], ["take","negate"]]);
    for (const a of actions) expect(a.args.some(arg => arg.role === "time" &&
      /Monday|จันทร์/i.test(arg.text) && /Thursday|พฤหัส/i.test(arg.text))).toBe(true);
    expect(members[1].syntax?.instructionGraph?.actions.some(action => action.polarity === "negate")).toBeFalsy();
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 21 });
  }
});

it("only applies the definite signed weekday exclusion, not the alternative", () => {
  for (const [selector, expected] of [["on Monday", 6], ["on Monday and Thursday", 5], ["on Monday or Thursday", 7]] as const) {
    const p = parseSig("Take 1 tablet daily. Do not take 1 tablet daily " + selector + ".");
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: expected });
    }
  }
});

it("keeps the exact clinical predicate with an unresolved signed weekday choice in all views", () => {
  for (const [source, text, actions] of [
    ["Take 1 tablet daily. Do not take 1 tablet daily on Monday or Thursday if dizzy.", "on Monday or Thursday", ["take"]],
    ["Take 1 tablet daily. Do not crush or take 1 tablet daily on Monday or Thursday if dizzy.", "on Monday or Thursday", ["crush", "take"]],
    ["รับประทาน 1 เม็ด วันละครั้ง. ห้ามรับประทาน 1 เม็ด วันละครั้ง วันจันทร์หรือวันพฤหัสบดี ถ้าเวียนศีรษะ.", "วันจันทร์หรือวันพฤหัสบดี", ["take"]],
  ] as const) {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.conditionTarget).toBeUndefined();
      expect(member.excludedWeekdays).toBeUndefined();
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual(actions.map(lemma => [lemma, "negate"]));
      expect(graph.actions[graph.actions.length - 1].args.at(-1)?.text).toBe(text);
      expect(graph.relations).toMatchObject(actions.map((_, toActionIndex) => ({
        kind: "if", toActionIndex, condition: { normalized: "Dizziness" }
      })));
      for (const state of [true, false]) {
        const opts = { ...query, evaluateCondition: () => state };
        expect(nextDueDoses(input, opts)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...opts, ...week })).toMatchObject({ totalUnits: 7 });
      }
    }
  }
});

it("still owns a definite guarded Monday exclusion on its measured target", () => {
  const p = parseSig("Take 1 tablet daily. Do not take 1 tablet daily on Monday if dizzy.");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.conditionTarget).toMatchObject({ excludedWeekdays: ["mon"], dose: { value: 1, unit: "tab" } });
    expect(member.syntax?.instructionGraph?.relations[0]).toMatchObject({
      kind: "if", toActionIndex: 0, condition: { normalized: "Dizziness" }
    });
  }
});


it("keeps both original weekday alternatives on the prohibition through normalized instruction lists", () => {
  for (const [tail, expected] of [["on Mondays or Wednesdays", 7], ["on Mondays", 6]] as const) {
    const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily " + tail + ".";
    const original = parseSig(source);
    const parses = [original, ...(["en", "th"] as const).map(locale =>
      parseSig(formatSig(original.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
    for (const p of parses) for (const input of views(p)) {
      const wire = JSON.parse(JSON.stringify(input));
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const acts = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(acts.some(a => a.predicate.lemma === "drink" && a.polarity === "negate" ||
        a.predicate.semanticClass === "avoidance")).toBe(true);
      const taking = acts.find(a => a.predicate.lemma === "take" && a.polarity === "negate");
      expect(taking?.args.some(a => a.role === "time" && /Monday|จันทร์/i.test(a.text))).toBe(true);
      if (expected === 7) expect(taking?.args.some(a => a.role === "time" && /Wednesday|พุธ/i.test(a.text))).toBe(true);
      expect(nextDueDoses(wire, query)[0]).toBe(expected === 7 ? "2027-01-04T08:00:00+00:00" : "2027-01-05T08:00:00+00:00");
      expect(calculateTotalUnits({ dosage: wire, ...query, ...week }).totalUnits).toBe(expected);
    }
  }
});

it.each(["", " Do not take 2 tablets on Monday or on Thursday."])("keeps successive measured targets when the first owns an unresolved weekday choice: %s", tail => {
  const s = "Take 1 tablet daily. Do not take 1 tablet daily on Monday or Thursday. Take 2 tablets daily at 20:00." + tail;
  const original = parseSig(s);
  const reads = [original, ...(["en", "th"] as const).map(locale =>
    parseSig(formatSig(original.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
  for (const p of reads) for (const v of views(p)) {
    const wire = JSON.parse(JSON.stringify(v));
    expect(calculateTotalUnits({ dosage: wire, ...query, ...week }).totalUnits).toBe(21);
    expect(nextDueDoses(wire, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const owner = rows.find(row => row.amounts?.[0]?.quantity?.value === 1);
    const warning = owner?.syntax?.instructionGraph?.actions.find(a => a.polarity === "negate");
    expect(warning?.args.some(a => a.role === "time" && /Monday|จันทร์/i.test(a.text) && /Thursday|พฤหัส/i.test(a.text))).toBe(true);
    const nightly = rows.find(row => row.amounts?.[0]?.quantity?.value === 2);
    expect(nightly).toBeDefined();
    const second = nightly?.syntax?.instructionGraph?.actions.find(a => a.polarity === "negate");
    if (!tail) expect(second).toBeUndefined();
    else {
      expect(second?.args.some(a => a.role === "amount" && a.quantity?.value === 2)).toBe(true);
      expect(second?.args.some(a => a.role === "time" && /Monday|จันทร์/i.test(a.text) && /Thursday|พฤหัส/i.test(a.text))).toBe(true);
    }
  }
});
