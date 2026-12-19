import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string | ReturnType<typeof parseSig>) {
  const p = typeof source === "string" ? parseSig(source) : source;
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const limits = ["08:00:00", "20:00:00"].map(time => ({ relation: AdviceRelation.Before, time }));

describe("preposed relative clocks and their action", () => {
  it.each([
    "Before 8 am or 8 pm, gargle 5 mL for 30 seconds.",
    "Before 8 am or before 8 pm, gargle 5 mL for 30 seconds.",
    "ก่อน 08:00 หรือ 20:00 กลั้วคอ 5 มล. นาน 30 วินาที"
  ])("binds both points without an extra dose in %s", source => {
    for (const order of orders(source)) {
      const { stages } = importCanonicalCourse(order);
      expect(stages).toHaveLength(1);
      const members = stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      const action = members[0].syntax!.instructionGraph!.actions[0];
      expect(action.args.find(a => a.role === AdviceArgumentRole.Time)?.clockAlternatives).toMatchObject(limits);
    }
  });

  it.each([
    "Before 8 am or 8 pm, do not take 1 tablet.",
    "ก่อน 08:00 หรือ 20:00, ห้ามรับประทาน 1 เม็ด"
  ])("keeps the prohibition without any executable quantity in %s", source => {
    for (const order of orders(source)) {
      const course = importCanonicalCourse(order);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Time)?.clockAlternatives).toMatchObject(limits);
      const start = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { from: start, orderedAt: start, timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });

  it("keeps the measured offset apart from procedure and course duration", () => {
    for (const order of orders("30 minutes before 8 am, gargle 5 mL for 30 seconds.")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      const { args } = members[0].syntax!.instructionGraph!.actions[0];
      expect(args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30, unit: "s" });
      expect(args.find(a => a.role === AdviceArgumentRole.Time)).toMatchObject({
        relation: AdviceRelation.Before, quantity: { value: 30, unit: "min" }, normalized: "08:00:00"
      });
    }
  });

  it("keeps the separate instruction after the procedure", () => {
    for (const order of orders("Before 8 am or 8 pm, swish 10 mL for 30 seconds, then spit.")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["swish", "spit"]);
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Time)?.clockAlternatives).toMatchObject(limits);
      expect(actions[1].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
    }
  });

  it.each([
    "15 minutes before 8 am, gargle 5 mL for 30 seconds.",
    "15 นาทีก่อน 08:00, กลั้วคอ 5 มล. นาน 30 วินาที"
  ])("binds the displaced Clock across its own local delimiter in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      const frames = rows[0].syntax!.instructionGraph!.actions;
      expect(frames).toHaveLength(1);
      expect(frames[0].predicate.lemma).toBe("gargle");
      expect(frames[0].args.filter(a => a.role === AdviceArgumentRole.Time))
        .toMatchObject([{ normalized: "08:00:00", relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" } }]);
      expect(frames[0].args.filter(a => a.role === AdviceArgumentRole.Duration)).toMatchObject([{ quantity: { value: 30, unit: "s" } }]);
    }
  });

  it("keeps the independent next action after its measured clock recipient", () => {
    const parsed = parseSig("15 minutes before 8 am, gargle 5 mL for 30 seconds, then spit.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const order of orders(parsed)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["gargle", "spit"]);
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Time)).toMatchObject({
        normalized: "08:00:00", relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }
      });
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30, unit: "s" });
      expect(actions[1].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
    }
  });

  it("does not attach a detached clock across a sentence", () => {
    for (const order of orders("15 minutes before 8 am. Gargle 5 mL for 30 seconds.")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      const frame = members[0].syntax!.instructionGraph!.actions[0];
      expect(frame.predicate.lemma).toBe("gargle");
      expect(frame.args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
    }
  });

  it("keeps disjunctive offsets on the first procedure through the following Then", () => {
    for (const order of orders("Two hours after 8 am or before 8 pm, gargle 5 mL for 30 seconds, then spit.")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["gargle", "spit"]);
      expect(graph.relations).toMatchObject([{ kind: "then", fromActionIndex: 0, toActionIndex: 1 }]);
      expect(graph.actions[0].args.find(a => a.role === AdviceArgumentRole.Time)?.clockAlternatives)
        .toEqual([{ relation: AdviceRelation.After, time: "08:00:00", quantity: { value: 2, unit: "h" } },
          { relation: AdviceRelation.Before, time: "20:00:00" }]);
      expect(graph.actions[1].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
    }
  });

  it("keeps two conjunctive arguments instead of inventing a choice", () => {
    for (const order of orders("15 minutes before 8 am and before 8 pm, gargle 5 mL for 30 seconds.")) {
      const member = importCanonicalCourse(order).stages[0].administrations[0];
      const times = member.syntax!.instructionGraph!.actions[0].args.filter(a => a.role === AdviceArgumentRole.Time);
      expect(times.map(p => [p.relation, p.normalized, p.quantity, p.clockAlternatives])).toEqual([
        [AdviceRelation.Before, "08:00:00", { value: 15, unit: "min" }, undefined],
        [AdviceRelation.Before, "20:00:00", undefined, undefined]
      ]);
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    }
  });

  it("does not convert a later independently scheduled drug into a procedure limit", () => {
    for (const order of orders("Before 8 am or before 8 pm, gargle 5 mL, then take 1 tablet at 8 pm.")) {
      const [first, second] = importCanonicalCourse(order).stages;
      expect(first.administrations).toHaveLength(1);
      expect(second.administrations).toHaveLength(1);
      expect(first.administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(first.administrations[0].syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives)
        .toEqual(limits);
      expect(second.administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(second.administrations[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    }
  });
  it("keeps a measured Clock on the prohibition and only executes the independently stated dose", () => {
    const parsed = parseSig("15 minutes before 8 am or before 8 pm, do not take 1 tablet, then take 2 tablets at 10 pm.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      const warning = actions.find(frame => frame.polarity === AdvicePolarity.Negate);
      expect(warning?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      expect(warning?.args.find(arg => arg.clockAlternatives)?.clockAlternatives).toEqual([
        { relation: AdviceRelation.Before, time: "08:00:00", quantity: { value: 15, unit: "min" } },
        { relation: AdviceRelation.Before, time: "20:00:00" }
      ]);
      expect(rows.flatMap(row => row.amounts?.map(amount => amount.quantity?.value) ?? [])).toEqual([2]);
      const start = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { from: start, orderedAt: start, timeZone: "UTC", limit: 2 }))
        .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
    }
  });
  it("keeps the internal links of four Clock alternatives before their head is selected", () => {
    const parsed = parseSig("Before 8 am or before 2 pm or after 4 pm or before 8 pm, gargle 5 mL for 30 seconds.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      const frame = rows[0].syntax!.instructionGraph!.actions[0];
      expect(frame.args.find(p => p.clockAlternatives)?.clockAlternatives).toEqual([
        { relation: AdviceRelation.Before, time: "08:00:00" }, { relation: AdviceRelation.Before, time: "14:00:00" },
        { relation: AdviceRelation.After, time: "16:00:00" }, { relation: AdviceRelation.Before, time: "20:00:00" }
      ]);
    }
  });
  it.each([
    "Before 8 am or 8 pm.",
    "Before 8 am or before 2 pm or after 8 pm.",
    "Before 8 am or before 10 am and after 8 pm.",
    "Before 8 am and 8 pm."
  ])("does not let an ungoverned clock choice replace the dose after a period in %s", fragment => {
    const parsed = parseSig(fragment + " Gargle 5 mL.");
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
      const start = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { from: start, orderedAt: start, timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });
  it.each(["Before 8 am.", "Before 8 am or 8 pm.", "Before 8 am and after 8 pm."])(
    "retains the unresolved relative wording without inventing an exact due time in %s", source => {
      const parsed = parseSig(source);
      for (const wire of orders(parsed)) {
        const [row] = importCanonicalCourse(wire).stages[0].administrations;
        expect(row.schedule?.recurrence?.clocks).toBeUndefined();
        const start = "2027-01-04T00:00:00Z";
        expect(nextDueDoses(wire, { from: start, orderedAt: start, limit: 2, timeZone: "UTC" })).toEqual([]);
      }
      expect(parsed.fhir[0].text).toBe(source);
    }
  );
  it.each([
    ["At 8 am, do not take 1 tablet.", "take", true],
    ["At 8 am do not take 1 tablet.", "take", true],
    ["เวลา 08:00 ห้ามรับประทาน 1 เม็ด", "take", true],
    ["At 8 am, never crush the tablet.", "crush", true],
    ["At 8 am. Do not take 1 tablet.", "take", false],
    ["At 8 am. Never crush the tablet.", "crush", false]
  ] as const)("keeps a single exact Clock local to its actual warning in %s", (source, lemma, local) => {
    const parsed = parseSig(source);
    if (local) expect(parsed.meta.leftoverText).toBeFalsy();
    else expect(parsed.meta.leftoverText).toContain("8 am");
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
      const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma } });
      expect(actions[0].args.filter(a => a.role === AdviceArgumentRole.Time).map(a => a.normalized))
        .toEqual(local ? ["08:00:00"] : []);
      expect(rows.flatMap(r => r.schedule?.recurrence?.clocks ?? [])).toEqual([]);
      const from = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { orderedAt: from, from, timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });
  it("keeps the exact Clock with the prohibition when a later dose is executable", () => {
    const source = "At 8 am, do not take 1 tablet, then take 2 tablets at 10 pm.";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
      const warnings = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? [])
        .filter(frame => frame.polarity === AdvicePolarity.Negate);
      expect(warnings).toHaveLength(1);
      expect(warnings[0].args.find(a => a.role === AdviceArgumentRole.Time)?.normalized).toBe("08:00:00");
      expect(warnings[0].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      expect(rows.flatMap(r => r.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
      const from = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { orderedAt: from, from, timeZone: "UTC", limit: 2 })).toEqual([
        "2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"
      ]);
    }
  });
  it.each([
    ["At 8 am", ".", null],
    ["At 8 am", ",", "08:00:00"],
    ["At 8 am or 8 pm", ".", null],
    ["Every 8 hours", ".", null]
  ] as const)("keeps a schedule on its side of an intervening instruction: %s%s", (prefix, separator, localClock) => {
    const parsed = parseSig(prefix + separator + " Do not take 1 tablet. Take 2 tablets at 10 pm.");
    if (localClock) expect(parsed.meta.leftoverText).toBeFalsy();
    else expect(parsed.meta.leftoverText).toContain(prefix);
    for (const order of orders(parsed)) {
      const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
      const warnings = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.polarity === AdvicePolarity.Negate);
      expect(warnings).toHaveLength(1);
      expect(warnings[0].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      expect(warnings[0].args.filter(a => a.role === AdviceArgumentRole.Time).map(a => a.normalized))
        .toEqual(localClock ? [localClock] : []);
      expect(rows.flatMap(r => r.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
      const from = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(order, { from, orderedAt: from, timeZone: "UTC", limit: 2 }))
        .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
    }
  });
});
