import { expect, it, vi } from "vitest";
import {
  AdviceArgumentRole, EventTiming, getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages
} from "../src";
import * as chartParser from "../src/hpsg/chart";
import { DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { closedArgumentConstituents } from "../src/hpsg/associative-operand-domains";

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
      const stats = forest.stats;
      if (observations[observations.length - 1] !== stats) observations.push(stats);
      return result;
    };
    return forest;
  } };
});

const times = ["yardbell", "shiftbell", "wardbell", "restbell", "postbell", "campbell", "thirdbell", "fourthbell"];
const options = {
  instructionActionMap: {
    zindle: { ...getMedicationInstructionAction("wash")!, code: "zindle", aliases: ["zindle"], display: "Zindle" }
  },
  instructionConceptMap: Object.fromEntries(times.map((term, i) => [
    term, { code: "local-" + i, role: AdviceArgumentRole.Time, display: "Chosen " + i,
      eventTiming: i % 2 ? EventTiming["Before Sleep"] : EventTiming.Noon }
  ]))
};

it.each([["Wash", "wash", 2], ["Zindle", "zindle", 8]] as const)(
  "retains each selected Time argument of %s even when two declarations denote the same appointment", (verb, lemma, n) => {
    const words = times.slice(0, n);
    const source = verb + " the face " + words.map(w => "at " + w).join(" and ");
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const fresh = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = fresh.stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0], actions = row.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      expect(actions![0].predicate.lemma).toBe(lemma);
      expect(row.target?.text).toBe("face");
      const args = actions![0].args.slice(1);
      expect(args.map(a => a.conceptId)).toEqual(words.map((_, i) => "local-" + i));
      expect(args.map(a => source.slice(a.span!.start, a.span!.end))).toEqual(words);
      expect(row.schedule?.recurrence?.anchors).toEqual(["NOON", "HS"]);
      expect(row.amounts ?? []).toHaveLength(0);
    }
  });

it("keeps the inner operands visible to a registered production that actually reads them", () => {
  const source = "Wash the face at yardbell and at shiftbell";
  const original = chartParser.parseHpsgChart, seen = new Set<string>();
  const hook = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation((ctx, grammar, options, closure, ranks) =>
    original(ctx, { ...grammar, phraseRules: [...grammar.phraseRules, {
      id: "test.provider-reads-event-daughter", admission: "exhaustive", left: "event-head-sign", right: "event-nominal-sign",
      combine(_ctx, _head, noun) {
        const value = noun.synsem.cont.eventSyntax;
        if (value?.kind === "nominal") seen.add(noun.tokens.map(t => t.lower).join(" "));
        return undefined;
      }
    }] }, options, closure, ranks));
  try {
    parseSig(source, options);
    expect(seen).toEqual(new Set(["yardbell", "shiftbell"]));
  } finally { hook.mockRestore(); }
});


it("does not multiply the chart work of an exact selected argument under unrelated vocabulary growth", () => {
  const unrelated: NonNullable<Parameters<typeof parseSig>[1]>["instructionConceptMap"] = {};
  const verbs: NonNullable<Parameters<typeof parseSig>[1]>["instructionActionMap"] = {};
  for (let i = 0; i < 128; i++) {
    unrelated["inert-" + i] = { code: "inert-" + i, display: "Unused", role: AdviceArgumentRole.Substance };
    verbs["other-" + i] = { ...getMedicationInstructionAction("wash")!, code: "other-" + i, aliases: ["other-" + i] };
  }
  let previous: number[] | undefined;
  for (const n of [2, 4, 8]) {
    const text = "Wash the face " + times.slice(0, n).map(word => "at " + word).join(" and ");
    let same: number[] | undefined;
    for (const large of [false, true]) {
      observations.length = 0;
      const p = parseSig(text, large ? { ...options,
        instructionConceptMap: { ...options.instructionConceptMap, ...unrelated },
        instructionActionMap: { ...options.instructionActionMap, ...verbs } } : options);
      expect(p.meta.leftoverText).toBeFalsy();
      const rows = importCanonicalCourse(p.meta.canonical.course!).stages.flatMap(s => s.administrations);
      expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args.filter(a => a.role === AdviceArgumentRole.Time)).toHaveLength(n);
      const counts = [0, 0, 0];
      for (const stats of observations) {
        counts[0] += stats.constructivePairs;
        counts[1] += stats.requestActivationReads;
        counts[2] += stats.nodes;
      }
      if (same) expect(counts).toEqual(same);
      else {
        for (let i = 0; i < counts.length; i++) {
          expect(counts[i]).toBeGreaterThan(0);
          if (previous) expect(counts[i]).toBeLessThanOrEqual(2 * previous[i] + 4);
        }
        same = counts;
      }
    }
    previous = same;
  }
}, 30_000);


it("keeps both independent native arguments and refuses a new lexeme crossing either argument", () => {
  const original = chartParser.parseHpsgChart;
  let observed = false;
  const hook = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation((ctx, g, o, closure, ranks) =>
    original(ctx, g, o, { ...closure, nativeDependencyCut(context, grammar, rows) {
      const terms = rows.flatMap(row => row?.flatMap(({ sign }) =>
        sign?.type === "event-complement-phrase" ? [sign] : []) ?? []);
      if (terms.length === 2) {
        observed = true;
        const limit = ctx.tokens.length;
        expect(closedArgumentConstituents(terms, limit, rows)?.sealed?.constituents).toEqual(terms);
        // Incidence only: simulate future lexical entries entering or
        // leaving either original argument. Their meaning is immaterial.
        for (const t of terms) {
          const { start, end } = t.span;
          for (const span of [{ start: start - 1, end: start + 1 }, { start: end - 1, end: end + 1 }]) {
            // All occurrences must actually fit within the given chart.
            if (span.start < 0 || span.end > limit) continue;
            expect(closedArgumentConstituents(terms, limit, [[{ sign: { span } }]])).toBeUndefined();
          }
        }
        expect(closedArgumentConstituents([terms[0], terms[0]], limit, rows)).toBeUndefined();
      }
      return closure?.nativeDependencyCut?.(context, grammar, rows);
    } }, ranks));
  try {
    parseSig("Wash the face at yardbell and at shiftbell", options);
    expect(observed).toBe(true);
  } finally { hook.mockRestore(); }
});

it("does not index ordinary partners inside an argument the same grammar has already closed", () => {
  let bounds: {start: number; end: number} | undefined;
  const factor = vi.spyOn(DaughterRelationIndex.prototype, "factor");
  const original = chartParser.parseHpsgChart;
  const hook = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation((ctx, g, o, closure, ranks) =>
    original(ctx, g, o, { ...closure, nativeDependencyCut(context, grammar, rows) {
      const cut = closure?.nativeDependencyCut?.(context, grammar, rows);
      bounds = cut?.sealed?.constituents?.[0]?.span;
      return cut;
    } }, ranks));
  try {
    const text = "Wash the face at yardbell and at shiftbell and at wardbell";
    const result = parseSig(text, options);
    expect(result.meta.leftoverText).toBeFalsy();
    expect(bounds).toBeDefined();
    const { start, end } = bounds!;
    let exterior = 0, interior = 0;
    for (const [entry] of factor.mock.calls) {
      if (!("leftVisitedUntil" in entry) || !entry.sign) continue;
      const s = entry.sign.span;
      if (s.start > start && s.start < end || s.end > start && s.end < end) interior++;
      else exterior++;
    }
    expect(exterior).toBeGreaterThan(0);
    expect(interior).toBe(0);
  } finally { hook.mockRestore(); factor.mockRestore(); }
});
