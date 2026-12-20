import { expect, it, vi } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";
import * as chart from "../src/hpsg/chart";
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
