import { expect, it, vi } from "vitest";
import { AdviceArgumentRole, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";
import * as chart from "../src/hpsg/chart";
import { registeredNativeDaughter } from "../src/hpsg/daughter-relation";
import { EVENT_CONSTITUENT_PHRASE_RULE } from "../src/hpsg/event-constituents";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import type { constraintForest } from "../src/hpsg/constraint-forest";

type Stats = ReturnType<typeof constraintForest>["stats"];
const observations = vi.hoisted(() => [] as Stats[]);
vi.mock("../src/hpsg/constraint-forest", async importOriginal => {
  const module = await importOriginal<typeof import("../src/hpsg/constraint-forest")>();
  return { ...module, constraintForest: (...args: Parameters<typeof constraintForest>) => {
    const forest = module.constraintForest(...args), reopen = forest.reopen;
    observations.push(forest.stats);
    forest.reopen = (...next: Parameters<typeof reopen>) => {
      const result = reopen(...next);
      if (observations[observations.length - 1] !== forest.stats) observations.push(forest.stats);
      return result;
    };
    return forest;
  } };
});

function wires(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(form => JSON.parse(JSON.stringify(form)));
}

const first = "Take 1 tablet daily. Continue for 5 days after breakfast or before dinner.";
const from = "2027-01-01T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", durationValue: 8, durationUnit: FhirPeriodUnit.Day,
  limit: 2, eventClock: { PCM: "08:30", ACV: "17:30", PCD: "13:30", HS: "21:30", NIGHT: "22:30" } };

it("attaches each closed Course only to its actual recipient across a previous choice", () => {
  const parsed = parseSig(first + " Take 2 capsules nightly. Continue for 7 days.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value,
      a.schedule?.recurrence?.anchors, Boolean(a.choice)])).toEqual([
      [1, 5, ["PCM"], true], [1, 5, ["ACV"], true], [2, 7, ["NIGHT"], false]
    ]);
  }
});

it("keeps two independent Course choices independently selectable after each wire round trip", () => {
  const parsed = parseSig(first + " Take 2 capsules daily. Continue for 7 days after lunch or at bedtime.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value,
      a.schedule?.recurrence?.anchors])).toEqual([
      [1, 5, ["PCM"]], [1, 5, ["ACV"]], [2, 7, ["PCD"]], [2, 7, ["HS"]]
    ]);
    const morning = rows[0].choice!, evening = rows[1].choice!, lunch = rows[2].choice!, bedtime = rows[3].choice!;
    expect(morning.groupId).toBe(evening.groupId);
    expect(lunch.groupId).toBe(bedtime.groupId);
    expect(lunch.groupId).not.toBe(morning.groupId);
    const due = nextDueDosesDetailed(wire, { ...query,
      alternativeChoices: { [morning.groupId]: morning.branchId, [bedtime.groupId]: bedtime.branchId } });
    expect(due.map(d => [d.time, d.administration.amounts?.[0].quantity.value]))
      .toEqual([["2027-01-01T08:30:00+00:00", 1], ["2027-01-01T21:30:00+00:00", 2]]);
  }
});

it("leaves Course Event operands visible to an additional reachable registered production", () => {
  const original = chart.parseHpsgChart, seen = new Set<string>();
  const spy = vi.spyOn(chart, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    original(ctx, { ...grammar, phraseRules: [...grammar.phraseRules, {
      id: "test.course-provider-reads-event", admission: "exhaustive", left: "event-head-sign", right: "event-nominal-sign",
      combine(_ctx, _head, noun) {
        const value = noun.synsem.cont.eventSyntax;
        if (value?.kind === "nominal") seen.add(noun.tokens.map(token => token.lower).join(" "));
        return undefined;
      }
    }] }, options, closure, ranks));
  try {
    const parsed = parseSig(first);
    expect(seen).toEqual(new Set(["breakfast", "dinner"]));
    expect(parsed.meta.leftoverText).toBeFalsy();
    const members = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(members.map(row => row.schedule?.recurrence?.anchors)).toEqual([["PCM"], ["ACV"]]);
  } finally { spy.mockRestore(); }
});

it("does not multiply native chart work for a genuinely wide Course choice", () => {
  const options: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++)
    options.instructionActionMap!["other-" + i] = { code: "other-" + i, display: "Unused", semanticClass: "prepare", procedural: true };
  const phrases = ["after breakfast", "before dinner", "after lunch", "at bedtime",
    "before breakfast", "after dinner", "before lunch", "at noon"];
  const anchors = ["PCM", "ACV", "PCD", "HS", "ACM", "PCV", "ACD", "NOON"];
  let narrow: number[] | undefined;
  for (const n of [2, 4, 8]) {
    let defaultCounts: number[] | undefined;
    for (const registered of [undefined, options]) {
      observations.length = 0;
      const parsed = parseSig("Take 1 tablet daily. Continue for 5 days " + phrases.slice(0, n).join(" or ") + ".", registered);
      const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(s => s.administrations);
      expect(parsed.meta.leftoverText).toBeFalsy();
      expect(rows.map(row => row.schedule?.recurrence?.anchors?.[0])).toEqual(anchors.slice(0, n));
      expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual(Array(n).fill(1));
      expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(n);
      const counts = [0, 0];
      for (const observed of observations) {
        counts[0] += observed.constructivePairs;
        counts[1] += observed.requestActivationReads;
      }
      expect(counts[0]).toBeGreaterThan(0);
      if (defaultCounts) expect(counts).toEqual(defaultCounts);
      else defaultCounts = counts;
      if (narrow) expect(counts).toEqual(narrow);
      else narrow = counts;
    }
  }
}, 30000);

const displaced = "Take 1 tablet daily. Continue for 5 days 30 minutes before breakfast or 1 hour after dinner.";
const markedDisplaced = displaced.replace("5 days ", "5 days, ");

it.each([
  [displaced, undefined],
  [markedDisplaced, undefined],
  ["รับประทาน 1 เม็ดทุกวัน. กินต่อเนื่อง 5 วัน 30 นาทีก่อนอาหารเช้าหรือ 1 ชั่วโมงหลังอาหารเย็น", undefined],
  ["Take 1 tablet daily. Persist this medication for 5 days 30 minutes before wardbell or 1 hour after restbell.", {
    instructionActionMap: { persist: { code: "continue-treatment", display: "Continue treatment",
      semanticClass: "course", procedural: true, argumentParser: "result", realizer: "result" } },
    instructionConceptMap: {
      wardbell: { code: "PROVIDER_BREAKFAST", display: "Clinic bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
      restbell: { code: "PROVIDER_DINNER", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
    }
  } satisfies ParseOptions]
])("keeps the authored Course independent of each Event's measured offset: %s", (text, options) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value,
      a.schedule?.recurrence?.anchors, a.schedule?.recurrence?.offset])).toEqual([[1, 5, ["ACM"], 30], [1, 5, ["PCV"], 60]]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const [i, expected] of ["2027-01-01T07:30:00+00:00", "2027-01-01T21:00:00+00:00"].entries()) {
      const choice = rows[i].choice!;
      expect(nextDueDosesDetailed(wire, { ...query, limit: 1,
        eventClock: { ACM: "08:00", PCV: "20:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId } }).map(d => d.time)).toEqual([expected]);
    }
  }
});

it("covers each source-bound offset group without borrowing the following recipient", () => {
  const parsed = parseSig(displaced + " Take 2 capsules daily. Continue for 8 days 10 minutes before lunch or 15 minutes after breakfast.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value,
      a.schedule?.recurrence?.anchors, a.schedule?.recurrence?.offset])).toEqual([
        [1, 5, ["ACM"], 30], [1, 5, ["PCV"], 60], [2, 8, ["ACD"], 10], [2, 8, ["PCM"], 15]
      ]);
    expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(2);
  }
});

it.each([
  ["Take 1 tablet daily. Continue for 5 days before breakfast or 1 hour after dinner.", [
    [1, 5, ["ACM"], undefined], [1, 5, ["PCV"], 60]
  ]],
  ["Take 1 tablet twice daily. Continue for 5 days 30 minutes before breakfast and 30 minutes before dinner.", [
    [1, 5, ["ACM", "ACV"], 30]
  ]]
])("uses the original Event rule for mixed and conjunctive complements: %s", (text, expected) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0].quantity.value, a.schedule?.recurrence?.courseLength?.value,
      a.schedule?.recurrence?.anchors, a.schedule?.recurrence?.offset])).toEqual(expected);
  }
});

it("leaves an unresolved relative Event in the authored Course instead of publishing an orphan schedule", () => {
  const text = "Take 1 tablet daily. Continue for 5 days 30 minutes before a bright golden moon.";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toContain("Continue for 5 days 30 minutes before a bright golden moon");
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
  }
});

it("binds wide original displaced Events without repeating independent combination work", () => {
  const options: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++)
    options.instructionActionMap!["unrelated-rx-" + i] = {
      code: "unrelated-rx-" + i, display: "Unused", semanticClass: "prepare", procedural: true
    };
  const phrases = ["15 minutes after breakfast", "20 minutes before dinner", "10 minutes after lunch",
    "45 minutes before bedtime", "30 minutes before breakfast", "1 hour after dinner",
    "15 minutes before lunch", "90 minutes after breakfast"];
  const offsets = [15, 20, 10, 45, 30, 60, 15, 90];
  let first: number[] | undefined;
  for (const n of [2, 4, 8]) for (const registered of [undefined, options]) {
    observations.length = 0;
    const result = parseSig("Take 1 tablet daily. Continue for 5 days " + phrases.slice(0, n).join(" or ") + ".", registered);
    const rows = importCanonicalCourse(result.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(result.meta.leftoverText).toBeFalsy();
    expect(rows.map(row => row.schedule?.recurrence?.offset)).toEqual(offsets.slice(0, n));
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual(Array(n).fill(5));
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(n);
    const counts = [0, 0];
    for (const observed of observations) {
      counts[0] += observed.constructivePairs;
      counts[1] += observed.requestActivationReads;
    }
    expect(counts[0]).toBeGreaterThan(0);
    if (first) expect(counts).toEqual(first);
    else first = counts;
  }
}, 30000);

it.each([displaced, markedDisplaced])(
  "does not seal measured Event leaves when a reachable provider reads the original measure: %s", source => {
  const original = chart.parseHpsgChart, seen = new Set<number>();
  const spy = vi.spyOn(chart, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    original(ctx, { ...grammar, phraseRules: [...grammar.phraseRules, {
      id: "test.native-provider-adjacent-measured-event", admission: "exhaustive",
      left: "event-measure-sign", right: "event-head-sign",
      combine(_ctx, measure) {
        const syntax = measure.synsem.cont.eventSyntax;
        if (syntax?.kind === "measure") seen.add(syntax.quantity.minutes!);
        return undefined;
      }
    }] }, options, closure, ranks));
  try {
    const result = parseSig(source);
    const rows = importCanonicalCourse(result.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(result.meta.leftoverText).toBeFalsy();
    expect(seen.has(30)).toBe(true);
    expect(seen.has(60)).toBe(true);
    expect(rows.map(row => row.schedule?.recurrence?.offset)).toEqual([30, 60]);
  } finally { spy.mockRestore(); }
});

it.each([displaced, markedDisplaced, displaced.replace(" or ", " and ")])(
  "keeps a resolved displaced Event under its authored conditional Course, not the standing dose: %s", source => {
  const timing = source.slice(source.indexOf("30 minutes"), -1);
  const result = parseSig(source.slice(0, -1) + " if dizzy.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wires(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(1);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 5, unit: "d" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, text: timing })
    ]));
    expect(graph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { text: "dizzy" } }]);
    expect(formatSig(wire, "long", { locale: "en" })).toContain(timing + " if dizzy");
  }
});

it.each([", then ", ". "])("does not borrow the later explicit recipient across %j", delimiter => {
  const result = parseSig("Take 1 tablet daily. Continue for 5 days" + delimiter +
    "take 2 capsules daily 30 minutes before breakfast or 1 hour after dinner.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wires(result)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.courseLength?.value,
      row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset])).toEqual([
      [1, 5, undefined, undefined], [2, undefined, ["ACM"], 30], [2, undefined, ["PCV"], 60]
    ]);
  }
});

const distinctPositions = "Take 1 tablet twice daily. Continue for 5 days 30 minutes before breakfast and 1 hour after dinner.";

it.each([
  [distinctPositions, undefined],
  [distinctPositions.replace("5 days ", "5 days, "), undefined],
  ["รับประทาน 1 เม็ดวันละ 2 ครั้ง. กินต่อเนื่อง 5 วัน 30 นาทีก่อนอาหารเช้าและ 1 ชั่วโมงหลังอาหารเย็น", undefined],
  ["Take 1 tablet twice daily. Persist this medication for 5 days 30 minutes before wardbell and 1 hour after restbell.", {
    instructionActionMap: { persist: { code: "continue-treatment", display: "Continue treatment",
      semanticClass: "course", procedural: true, argumentParser: "result", realizer: "result" } },
    instructionConceptMap: {
      wardbell: { code: "PROVIDER_BREAKFAST", display: "Clinic bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
      restbell: { code: "PROVIDER_DINNER", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
    }
  } satisfies ParseOptions]
])("selects each measured conjunct once without duplicating the total cadence: %s", (source, options) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.courseLength?.value, row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset, row.choice]))
      .toEqual([[1, 1, 5, ["ACM"], 30, undefined], [1, 1, 5, ["PCV"], 60, undefined]]);
    expect(nextDueDosesDetailed(wire, { ...query, limit: 4, eventClock: { ACM: "08:00", PCV: "20:00" } }).map(d => d.time))
      .toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T21:00:00+00:00", "2027-01-02T07:30:00+00:00", "2027-01-02T21:00:00+00:00"]);
  }
});

it("retains each original total on its own positions across two independently measured Courses", () => {
  const parsed = parseSig(distinctPositions + " Take 2 capsules twice daily. Continue for 8 days 10 minutes before lunch and 15 minutes after breakfast.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
      row.schedule?.recurrence?.courseLength?.value, row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset]))
      .toEqual([[1, 1, 5, ["ACM"], 30], [1, 1, 5, ["PCV"], 60], [2, 1, 8, ["ACD"], 10], [2, 1, 8, ["PCM"], 15]]);
  }
});

it("presents an actual count contradiction for review rather than scheduling either measured displacement", () => {
  const parsed = parseSig(distinctPositions.replace("twice daily", "once daily"));
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.warnings.some(warning => warning.includes("frequency-clock-count-conflict"))).toBe(true);
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM", "PCV"], courseLength: { value: 5 } });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(() => nextDueDosesDetailed(wire, { ...query, eventClock: { ACM: "08:00", PCV: "20:00" } }))
      .toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
  }
});

it("keeps actual combination counts constant as the typed position vector grows", () => {
  const options: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++)
    options.instructionActionMap!["other-course-action-" + i] = {
      code: "other-" + i, display: "Unused", semanticClass: "prepare", procedural: true
    };
  const terms = ["15 minutes before breakfast", "20 minutes before lunch", "1 hour after dinner", "80 minutes after breakfast",
    "15 minutes before bedtime", "50 minutes before dinner", "40 minutes after lunch", "90 minutes after dinner"];
  const offsets = [15, 20, 60, 80, 15, 50, 40, 90];
  let count: number[] | undefined;
  for (const width of [2, 4, 8]) for (const registered of [undefined, options]) {
    observations.length = 0;
    const parsed = parseSig("Take 1 tablet " + width + " times daily. Continue for 5 days " + terms.slice(0, width).join(" and ") + ".", registered);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.schedule?.recurrence?.frequency, row.schedule?.recurrence?.offset, row.choice]))
      .toEqual(offsets.slice(0, width).map(offset => [1, offset, undefined]));
    const next = [0, 0];
    for (const observed of observations) {
      next[0] += observed.constructivePairs;
      next[1] += observed.requestActivationReads;
    }
    expect(next[0]).toBeGreaterThan(0);
    if (count) expect(next).toEqual(count);
    else count = next;
  }
}, 30000);

it("reuses one native Event constituent for all independently displaced inline positions", () => {
  const options: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++)
    options.instructionActionMap!["other-measured-action-" + i] = {
      code: "other-" + i, display: "Unused", semanticClass: "prepare", procedural: true
    };
  const terms = ["15 minutes before breakfast", "20 minutes before lunch", "1 hour after dinner", "80 minutes after breakfast",
    "15 minutes before bedtime", "50 minutes before dinner", "40 minutes after lunch", "90 minutes after dinner"];
  let initial: number[] | undefined;
  for (const width of [2, 4, 8]) for (const registered of [undefined, options]) {
    observations.length = 0;
    const parsed = parseSig("Take 1 tablet " + width + " times daily " + terms.slice(0, width).join(" and ") + " for 5 days.", registered);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(width);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency, row.schedule?.recurrence?.courseLength?.value, row.choice]))
      .toEqual(Array(width).fill([1, 1, 5, undefined]));
    const counts = [0, 0];
    for (const observed of observations) {
      counts[0] += observed.constructivePairs;
      counts[1] += observed.requestActivationReads;
    }
    expect(counts[0]).toBeGreaterThan(0);
    if (initial) expect(counts).toEqual(initial);
    else initial = counts;
  }
});

it("leaves inline Event measures open to additional registered productions", () => {
  const original = chart.parseHpsgChart, seen = new Set<number>();
  const spy = vi.spyOn(chart, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    original(ctx, { ...grammar, phraseRules: [...grammar.phraseRules, {
      id: "test.inline-provider-measured-event", admission: "exhaustive",
      left: "event-measure-sign", right: "event-head-sign",
      combine(_ctx, measure) {
        const syntax = measure.synsem.cont.eventSyntax;
        if (syntax?.kind === "measure") seen.add(syntax.quantity.minutes!);
        return undefined;
      }
    }] }, options, closure, ranks));
  try {
    const result = parseSig("Take 1 tablet twice daily 30 minutes before breakfast and 1 hour after dinner for 5 days.");
    expect(result.meta.leftoverText).toBeFalsy();
    expect(seen.has(30)).toBe(true);
    expect(seen.has(60)).toBe(true);
    const rows = importCanonicalCourse(result.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.schedule?.recurrence?.offset, row.schedule?.recurrence?.frequency])).toEqual([[30, 1], [60, 1]]);
  } finally { spy.mockRestore(); }
});


it("gives same-span registered cadence readings their own whole Event interpretation", () => {
  const original = chart.parseHpsgChart, observed = new Set<number>();
  const spy = vi.spyOn(chart, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    original(ctx, { ...grammar, phraseRules: [...grammar.phraseRules, {
      id: "test.distinct-provider-cadences", admission: "exhaustive",
      left: "event-coordination-phrase", right: "schedule-sign",
      combine(context, left, right) {
        const syntax = left.synsem.cont.eventSyntax, schedule = right.synsem.head.schedule;
        if (syntax?.kind !== "positions" || syntax.cadence || schedule?.frequency !== 2 ||
            !right.synsem.valence.temporal?.independentFrequency) return;
        const synsem = { ...right.synsem, head: { ...right.synsem.head, schedule: { ...schedule, frequency: 1, timingCode: undefined } } };
        const alternative = { ...right, synsem, fs: { ...right.fs,
          features: { ...right.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
        for (const cadence of [right, alternative]) {
          const selected = registeredNativeDaughter(EVENT_CONSTITUENT_PHRASE_RULE, context, left, cadence)?.synsem.cont.eventSyntax;
          if (selected?.kind === "positions" && selected.cadence?.head.schedule?.frequency !== undefined)
            observed.add(selected.cadence.head.schedule.frequency);
        }
        return undefined;
      }
    }] }, options, closure, ranks));
  try {
    const parsed = parseSig("Take 1 tablet 30 minutes before breakfast and 1 hour after dinner twice daily.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    const rows = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.schedule?.recurrence?.offset, row.schedule?.recurrence?.frequency])).toEqual([[30, 1], [60, 1]]);
    expect(observed).toEqual(new Set([2, 1]));
  } finally { spy.mockRestore(); }
});

function verifyPostposedFrontier(separator: string) {
  const registration: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++) registration.instructionActionMap!["other-postposed-action-" + i] = {
    code: "other-" + i, display: "Unused", semanticClass: "prepare", procedural: true
  };
  const terms = ["15 minutes before breakfast", "20 minutes before lunch", "1 hour after dinner", "80 minutes after breakfast",
    "15 minutes before bedtime", "50 minutes before dinner", "40 minutes after lunch", "90 minutes after dinner"];
  const offsets = [15, 20, 60, 80, 15, 50, 40, 90];
  let priorCounts: number[] | undefined;
  for (const width of [2, 4, 8]) for (const options of [undefined, registration]) {
    observations.length = 0;
    const parsed = parseSig("Take 1 tablet " + terms.slice(0, width).join(separator) + " " + width + " times daily for 5 days.", options);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const counts = [0, 0];
    for (const observed of observations) {
      counts[0] += observed.constructivePairs;
      counts[1] += observed.requestActivationReads;
    }
    expect(counts[0]).toBeGreaterThan(0);
    if (priorCounts) expect(counts).toEqual(priorCounts);
    else priorCounts = counts;
    for (const wire of wires(parsed)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
        row.schedule?.recurrence?.offset, row.schedule?.recurrence?.courseLength?.value, row.choice]))
        .toEqual(offsets.slice(0, width).map(offset => [1, 1, offset, 5, undefined]));
    }
  }
}

it("keeps postposed cadence outside the same sealed native Event frontier", () => verifyPostposedFrontier(" and "), 30000);
it.each([" ", "; "])("bounds the same native positioned Event with lexical boundary %j", verifyPostposedFrontier, 30000);

it("shares native positions across compact Thai meal compounds instead of their lexical subparts", () => {
  const registered: ParseOptions = { instructionActionMap: {} };
  for (let i = 0; i < 128; i++) registered.instructionActionMap!["independent-compact-time-" + i] = {
    code: "independent-" + i, display: "Unused", semanticClass: "prepare", procedural: true
  };
  const parts = ["อาหารเช้า", "อาหารกลางวัน", "อาหารเย็น"];
  const anchors = ["ACM", "PCD", "ACV", "PCM", "ACD", "PCV"];
  let prior: number[] | undefined;
  for (const width of [2, 4, 8]) for (const options of [undefined, registered]) {
    const terms: string[] = [];
    for (let i = 0; i < width; i++) {
      terms.push((10 + i * 5) + (i % 2 ? " นาทีหลัง" : " นาทีก่อน") + parts[i % parts.length]);
    }
    observations.length = 0;
    const parsed = parseSig("รับประทาน 1 เม็ด " + terms.join(" ") + " วันละ " + width + " ครั้ง", options);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const current = [0, 0];
    for (const observed of observations) {
      current[0] += observed.constructivePairs;
      current[1] += observed.requestActivationReads;
    }
    expect(current[0]).toBeGreaterThan(0);
    if (prior) expect(current).toEqual(prior);
    else prior = current;
    const expected = terms.map((_, i) => [1, 1, 10 + i * 5, [anchors[i % anchors.length]]]);
    for (const wire of wires(parsed)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => [row.amounts?.[0].quantity.value, row.schedule?.recurrence?.frequency,
        row.schedule?.recurrence?.offset, row.schedule?.recurrence?.anchors])).toEqual(expected);
    }
  }
}, 30000);
it.each([". Then ", ", then "])("composes a later measured phase without splitting native Event conjunction (%s)", delimiter => {
  const result = parseSig(distinctPositions.slice(0, -1) + delimiter + "take 2 capsules nightly.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of wires(result)) {
    const { stages } = importCanonicalCourse(wire);
    expect(stages.map(stage => stage.administrations.map(row => [row.amounts?.[0].quantity.value,
      row.schedule?.recurrence?.frequency, row.schedule?.recurrence?.anchors, row.schedule?.recurrence?.offset,
      row.schedule?.recurrence?.courseLength?.value])))
      .toEqual([[[1, 1, ["ACM"], 30, 5], [1, 1, ["PCV"], 60, 5]], [[2, 1, ["NIGHT"], undefined, undefined]]]);
    const due = nextDueDosesDetailed(wire, { ...query, limit: 12,
      eventClock: { ACM: "08:00", PCV: "20:00", NIGHT: "22:00" } });
    expect(due.slice(9, 11).map(d => [d.time, d.administration.amounts?.[0].quantity.value]))
      .toEqual([["2027-01-05T21:00:00+00:00", 1], ["2027-01-06T22:00:00+00:00", 2]]);
  }
});
