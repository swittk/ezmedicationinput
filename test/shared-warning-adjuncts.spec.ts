import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, type ParseOptions, RouteCode, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const prefix = "Do not measure 5 mL with syringe and take ";
const thai = "ห้ามตวง 5 มล. ด้วยกระบอกฉีดยา และกินทางปาก";

function views(text: string, options?: ParseOptions) {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]
    .map(input => {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      return { input, row, actions: row.syntax!.instructionGraph!.actions,
        label: (locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" }) };
    });
}

function warnings(text: string, options?: ParseOptions) {
  const results = views(text, options);
  for (const { input, row, actions, label } of results) {
    expect(actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(label("en")).toMatch(/^Do not /);
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
  return results;
}

it.each([
  "Do not crush or chew PRN pain", "Do not crush or chew at bedtime PRN pain",
  "Do not crush or chew in the morning PRN pain", "Do not crush or chew every morning PRN pain",
  "Do not chew 2 tablets and take 1 tablet every morning PRN pain",
  "Do not take 1 tablet or take 2 tablets every morning PRN pain",
  prefix + "by mouth every morning PRN pain"
])("keeps the actual indication on the prohibited action in %s", text => {
  for (const { actions, label } of warnings(text)) {
    const args = actions[1].args;
    expect(args.find(a => a.role === "manner")).toMatchObject({
      text: "PRN pain", components: [{ coding: { code: "22253000" } }]
    });
    expect(label("th")).toContain("เมื่อปวด");
    const event = text.includes("at bedtime") ? "bedtime" : text.includes("in the morning") ? "the morning" : undefined;
    if (event) expect(args.find(a => a.role === "time")).toMatchObject({ text: event });
    if (text.includes("every morning")) {
      expect(args.find(a => a.role === "time")).toMatchObject({ text: "every morning" });
      expect(label("th")).toContain("ทุกเช้า");
    }
  }
});

it.each(["", " PRN pain", " PRN unfamiliar symptom"])("retains the authored route and reason%s", tail => {
  for (const { actions, label } of warnings(prefix + "by mouth" + tail)) {
    expect(actions[1].args[0]).toMatchObject({ text: "by mouth", coding: { code: "26643006" } });
    expect(label("en")).toContain("Do not take by mouth" + tail);
    expect(label("th")).toContain("ห้ามรับประทานทางปาก");
  }
});

it("uses the provider's actual route surface and coded indication", () => {
  const coding = { system: "urn:clinic", code: "rr" };
  for (const { actions } of warnings(prefix + "via clinic route PRN flare", {
    routeMap: { "clinic route": RouteCode["Oral route"] }, prnReasonMap: { flare: { text: "flare", coding } }
  })) {
    expect(actions[1].args).toMatchObject([
      { text: "via clinic route", coding: { code: "26643006" } },
      { role: "manner", components: [{ text: "flare", coding }] }
    ]);
  }
});

it.each(["", "ทุกเช้า"])("keeps the Thai condition across an internal unit period %s", time => {
  for (const { actions, label } of warnings(thai + time + "เมื่อคลื่นไส้")) {
    expect(actions[0].args[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(label("th")).toContain("ห้ามรับประทานทางปาก" + time + "เมื่อคลื่นไส้");
    expect(label("en")).toContain("do not take by mouth");
  }
});

it.each([prefix + "by mouth", "Do not crush or chew"])("closes the warning before a separate dose after %s", lead => {
  for (const { input, row, actions } of views(lead + " PRN pain. Take 2 mL every morning")) {
    expect(actions[1].args.some(a => a.role === "manner" && a.text === "PRN pain")).toBe(true);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it("retains an affirmative Then with its own measured dose and indication", () => {
  for (const { input, row } of views("Do not measure 5 mL with syringe, then take 2 mL every morning PRN pain")) {
    expect(row.asNeeded).toBe(true);
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it.each([
  "Take 2 mL every morning. Do not crush or chew PRN flare",
  "Do not crush or chew PRN flare. Take 2 mL every morning"
])("keeps a provider indication on its signed peer across a separate scheduled dose: %s", text => {
  const coding = { system: "urn:clinic", code: "flare" };
  for (const { row, actions, input } of views(text, { prnReasonMap: { flare: { text: "flare", coding } } })) {
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["chew", "negate"]]);
    expect(actions[0].args).toEqual([]);
    expect(actions[1].args).toMatchObject([{ role: "manner", components: [{ coding }] }]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it("keeps a registered action's complete Event and independent provider Manner", () => {
  const text = "Take 2 mL every morning. Do not crush or triturate after dinner PRN flare";
  const coding = { system: "urn:clinic", code: "flare" };
  for (const { input, row, actions } of views(text, {
    instructionActionMap: { triturate: { code: "triturate", display: "Triturate", procedural: true,
      semanticClass: "procedure", administrationMethod: true, definesDose: false, acceptsAmount: false } },
    prnReasonMap: { flare: { text: "flare", coding } }
  })) {
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["triturate", "negate"]]);
    expect(actions[1].args).toMatchObject([
      { role: "time", relation: "after", text: "dinner" },
      { role: "manner", text: "PRN flare", components: [{ coding }] }
    ]);
    for (const { span, text: argument } of actions[1].args)
      expect(text.slice(span!.start, span!.end)).toBe(argument);
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it("does not treat an indication-shaped suffix inside a declared complete Time as a separate Manner", () => {
  const compound = "bedtime PRN flare";
  for (const { actions, row } of views("Crush at " + compound, {
    instructionConceptMap: { [compound]: { role: AdviceArgumentRole.Time, code: "compound-time", display: compound } },
    prnReasonMap: { flare: { text: "flare", coding: { system: "urn:clinic", code: "flare" } } }
  })) {
    expect(actions.map(action => action.args.map(arg => [arg.role, arg.text]))).toEqual([[["time", compound]]]);
    expect(row.asNeeded).toBeFalsy();
  }
});

it.each([
  ["Do not crush or chew at bedtime if dizzy", "bedtime", "if", "if dizzy", "404640003"],
  ["Do not crush or chew in the morning unless dizzy", "the morning", "unless", "unless dizzy", "404640003"],
  ["ห้ามบด หรือ เคี้ยว หลังอาหารเย็น เมื่อปวด", "อาหารเย็น", "when", "เมื่อปวด", "22253000"]
] as const)("keeps a complete Event before the actual shared prohibition guard in %s",
  (text, time, kind, phrase, code) => {
    for (const { row, actions } of warnings(text)) {
      for (const action of actions) expect(action.args).toMatchObject([{ role: "time", text: time }]);
      const links = row.syntax!.instructionGraph!.relations!;
      expect(links.map(r => [r.kind, r.toActionIndex, r.text, r.condition?.coding?.code]))
        .toEqual([[kind, 0, phrase, code], [kind, 1, phrase, code]]);
      for (const link of links) expect(text.slice(link.span!.start, link.span!.end)).toBe(phrase);
    }
  });

it("keeps a provider-defined guard with the timed warning, not the later scheduled dose", () => {
  const text = "Do not crush or chew after dinner if vertiginous. Take 2 mL every morning";
  const coding = { system: "urn:clinic", code: "fixture-vertigo" };
  for (const { input, row, actions } of views(text, {
    instructionConceptMap: { vertiginous: { role: AdviceArgumentRole.Condition, code: coding.code,
      display: "Vertiginous", coding } }
  })) {
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["chew", "negate"]]);
    for (const action of actions) expect(action.args).toMatchObject([{ role: "time", relation: "after", text: "dinner" }]);
    const links = row.syntax!.instructionGraph!.relations!;
    expect(links.map(r => [r.kind, r.toActionIndex])).toEqual([["if", 0], ["if", 1]]);
    for (const link of links) expect(link.condition).toMatchObject({ text: "vertiginous", coding });
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it.each(["", " PRN pain", " every morning PRN pain"])(
  "retains the actual route on a signed disjunct with its local qualifier%s", tail => {
    const text = "Do not measure 5 mL with syringe or take by mouth" + tail;
    for (const { row, actions } of warnings(text)) {
      expect(actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 5, unit: "mL" } },
        { role: "object", text: "syringe", coding: { code: "61968008" } }
      ]);
      expect(actions[1].args[0]).toMatchObject({ text: "by mouth", coding: { code: "26643006" } });
      if (tail) expect(actions[1].args[actions[1].args.length - 1]).toMatchObject({ role: "manner", text: "PRN pain" });
      if (tail.includes("every morning"))
        expect(actions[1].args[1]).toMatchObject({ role: "time", text: "every morning" });
      expect(row.route).toBeUndefined();
      for (const arg of actions[1].args)
        expect(text.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    }
  });

it.each([
  "Take 2 mL every morning. Do not crush or take via clinic route PRN flare",
  "Do not measure 5 mL with syringe or take via clinic route PRN flare. Take 2 mL every morning"
])("keeps a registered route and indication on the signed peer, not the standing dose: %s", text => {
  const coding = { system: "urn:clinic", code: "flare" };
  for (const { row, input, actions } of views(text, {
    routeMap: { "clinic route": RouteCode["Oral route"] }, prnReasonMap: { flare: { text: "flare", coding } }
  })) {
    expect(actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    expect(actions[1].args).toMatchObject([
      { text: "via clinic route", coding: { code: "26643006" } },
      { role: "manner", components: [{ coding }] }
    ]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it("does not invent a signed route or a PRN dose for an incompatible route daughter", () => {
  const text = "Do not measure 5 mL with syringe or take subcutaneously PRN pain";
  const p = parseSig(text);
  expect(p.meta.leftoverText).toContain("subcutaneously PRN pain");
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.route).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax!.instructionGraph!.actions;
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["measure", "negate"], ["take", "negate"]]);
    expect(actions[1].args).toEqual([]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it.each([
  ["Do not crush or take by mouth after dinner PRN pain", "dinner"],
  ["Do not crush or take by mouth before breakfast PRN pain", "breakfast"],
  ["Do not crush or take by mouth at bedtime PRN pain", "bedtime"],
  ["Do not chew or take by mouth after dinner PRN pain", "dinner"]
])("consumes a signed peer's Route, actual Event and indication in %s", (text, time) => {
  for (const { actions, row } of warnings(text)) {
    expect(actions[0].args).toMatchObject([{ role: "time", text: time }]);
    expect(actions[1].args).toMatchObject([
      { role: "object", text: "by mouth" },
      { role: "time", text: time },
      { role: "manner", text: "PRN pain", components: [{ coding: { code: "22253000" } }] }
    ]);
    expect(row.route).toBeUndefined();
    const source = actions[1].args[0].span!;
    expect(text.slice(source.start, source.end)).toBe("by mouth");
  }
});

it("separates a standing dose from a signed Route, Event, and provider indication", () => {
  const text = "Take 2 mL every morning. Do not crush or take via clinic route at bedtime PRN flare";
  const coding = { system: "urn:clinic", code: "flare" };
  for (const { row, input, actions } of views(text, {
    routeMap: { "clinic route": RouteCode["Oral route"] }, prnReasonMap: { flare: { text: "flare", coding } }
  })) {
    expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([["crush", "negate"], ["take", "negate"]]);
    expect(actions[1].args).toMatchObject([
      { role: "object", text: "via clinic route" },
      { role: "time", text: "bedtime" },
      { role: "manner", components: [{ coding }] }
    ]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});

it("retains the independent affirmative medicine with the same Route, Event and indication", () => {
  const p = parseSig("Take 1 tablet by mouth after dinner PRN pain");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence?.anchors).toEqual(["PCV"]);
    expect(row.syntax?.prn?.reason?.coding?.code).toBe("22253000");
  }
});

it.each([
  ["Do not crush or take by mouth at bedtime PRN pain", "by mouth", "PRN pain"],
  ["Do not chew or take via clinic route before breakfast PRN flare", "via clinic route", "PRN flare"]
])("keeps the next complete measured recipient independent from %s", (warning, route, indication) => {
  const text = warning + ". Take 2 mL every morning";
  for (const { row, input, actions } of views(text, {
    routeMap: { "clinic route": RouteCode["Oral route"] },
    prnReasonMap: { flare: { text: "flare", coding: { system: "urn:clinic", code: "flare" } } }
  })) {
    expect(actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    expect(actions[1].args[0]).toMatchObject({ role: "object", text: route });
    expect(actions[1].args[actions[1].args.length - 1]).toMatchObject({ role: "manner", text: indication });
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(row.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nextDueDoses(input, query)).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});
