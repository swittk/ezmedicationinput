import { expect, it, vi } from "vitest";
import { AdviceArgumentRole, EventTiming, importCanonicalCourse, projectCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";
import type { constraintForest } from "../src/hpsg/constraint-forest";

type Stats = ReturnType<typeof constraintForest>["stats"];
const observations = vi.hoisted(() => [] as Stats[]);

// Observe the actual native forest's counters, including each new request
// epoch. This wrapper changes neither grammar, state nor parse decisions.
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

it("keeps an independent measured prefix fixed while its last follow-up competes", () => {
  const work: number[][] = [];
  const additions: NonNullable<ParseOptions["prnReasonMap"]> = {};
  for (let i = 0; i < 128; i++) additions["otherfinding" + i] = {
    text: "otherfinding" + i, coding: { system: "urn:test:other", code: "f" + i, display: "Other " + i }
  };
  for (const [width, extend] of [[4, false], [8, false], [16, false], [8, true]] as const) {
    const amounts: string[] = [];
    for (let i = 1; i <= width; i++) amounts.push(i + " tablets " + (i % 2 ? "at noon" : "at bedtime"));
    observations.length = 0;
    const p = parseSig("Take " + amounts.join(" and ") + ", if dizzy call the clinic.",
      extend ? { prnReasonMap: additions } : {});
    expect(p.meta.leftoverText).toBeUndefined();
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(width);
      for (let i = 0; i < width; i++) {
        expect(rows[i].amounts?.[0]?.quantity.value).toBe(i + 1);
        expect(rows[i].asNeeded).toBeFalsy();
        if (i + 1 < width) expect(rows[i].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
        else {
          expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "call" } }]);
          expect(rows[i].syntax?.instructionGraph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
            condition: { coding: { code: "404640003" } } }]);
        }
      }
    }
    const v = [0, 0, 0];
    for (const s of observations) {
      v[0] += s.edges; v[1] += s.requestActivationReads; v[2] += s.constructivePairs;
    }
    expect(v[2]).toBeGreaterThan(0);
    work.push(v);
  }
  for (let m = 0; m < 3; m++)
    expect(work[2][m] - work[1][m]).toBeLessThanOrEqual(2 * (work[1][m] - work[0][m]) + 1);
  expect(work[3]).toEqual(work[1]);
}, 30_000);

it("keeps work proportional to independently grounded medical clauses", () => {
  const metrics = ["filteringPairs", "constructivePairs", "requestActivationReads",
    "requestActivationWrites", "requestActivationProofs", "requestOwnershipChecks",
    "requestOwnershipProbes"] as const;
  const widths = [4, 8, 16];
  const measurements: number[][] = [];
  for (const width of widths) {
    observations.length = 0;
    const clauses: string[] = [], amounts: number[] = [];
    for (let i = 0; i < width; i++) {
      const a = i % 6 + 1;
      clauses.push("Take " + a + " tablets after 8 pm, " + (a + 1) + " tablets at 10 pm.");
      amounts.push(a, a + 1);
    }
    const result = parseSig(clauses.join(" "));
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.meta.canonical.course!.stages.flatMap(stage => stage.administrations)
      .map(member => member.amounts?.[0].quantity?.value)).toEqual(amounts);
    measurements.push(metrics.map(metric => {
      let count = 0;
      for (const stats of observations) count += stats[metric];
      expect(count, metric).toBeGreaterThan(0);
      return count;
    }));
  }
  // A fixed first-interval intercept is expected. Compare each subsequent
  // per-interval slope, allowing a constant three receipts at the endpoint.
  for (let j = 0; j < metrics.length; j++) {
    const [small, medium, large] = measurements.map(row => row[j]);
    expect(large - medium, metrics[j] + " " + JSON.stringify(measurements))
      .toBeLessThanOrEqual(2 * (medium - small) + 3);
  }
}, 30_000);

it("does not post every closed Action as a different Method of the complete signed list", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-ward-action-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const verbs = ["shake", "rinse", "stir"] as const;
  for (const options of [undefined, { instructionActionMap: unrelated }]) {
    let priorReads = 0, priorChecks = 0, priorPairs = 0;
    for (const width of [8, 16, 32]) {
      observations.length = 0;
      const members: string[] = [], expected: [string, number][] = [];
      for (let i = 0; i < width; i++) {
        const verb = verbs[i % verbs.length], minutes = 10 + (i % 5) * 5;
        expected.push([verb, minutes]);
        members.push(verb + " for " + minutes + " minutes");
      }
      const result = parseSig("Take 1 tablet daily; do not " + members.join(" or ") + ".", options);
      expect(result.meta.leftoverText).toBeUndefined();
      let reads = 0, checks = 0, pairs = 0;
      for (const stats of observations) {
        reads += stats.requestActivationReads;
        checks += stats.requestOwnershipChecks;
        pairs += stats.constructivePairs;
      }
      expect(reads).toBeGreaterThan(0);
      expect(checks).toBeGreaterThan(0);
      expect(pairs).toBeGreaterThan(0);
      if (priorReads) {
        // Count real graph work, not noisy wall time. The lexical/rank
        // intercept can vary when the last pattern ends on a different verb.
        expect(reads).toBeLessThanOrEqual(2.25 * priorReads);
        expect(checks).toBeLessThanOrEqual(2.45 * priorChecks);
        expect(pairs).toBeLessThanOrEqual(2.25 * priorPairs);
      }
      priorReads = reads;
      priorChecks = checks;
      priorPairs = pairs;
      for (const view of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view)) as typeof view)
          .stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
        expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const retained = rows[0].syntax?.instructionGraph?.actions?.filter(action => action.polarity === "negate");
        expect(retained?.map(action => [action.predicate.lemma,
          action.args.find(arg => arg.role === "duration")?.quantity?.value])).toEqual(expected);
      }
    }
  }
}, 30_000);

it("keeps the signed Clock list's work linear with a weekday on the other administration", () => {
  const counts: [number, number][] = [];
  const from = "2027-01-04T00:00:00Z";
  for (const width of [4, 8, 12]) {
    const times: string[] = [];
    for (let i = 1; i <= width; i++) times.push(String(i).padStart(2, "0") + ":25");
    const src = times.map(t => "at " + t).join(" and ") +
      ", do not take 1 tablet; then take 2 tablets at 22:00 on Mondays.";
    observations.length = 0;
    const p = parseSig(src);
    expect(p.meta.leftoverText).toBeUndefined();
    let pairs = 0, probes = 0;
    for (const s of observations) { pairs += s.constructivePairs; probes += s.requestOwnershipProbes; }
    expect(pairs).toBeGreaterThan(0);
    expect(probes).toBeGreaterThan(0);
    counts.push([pairs, probes]);
    for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const wire = JSON.parse(JSON.stringify(v));
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.map(a => a.quantity?.value)).toEqual([2]);
      const warning = rows[0].syntax?.instructionGraph?.actions.find(a => a.polarity === "negate");
      expect(warning?.args.find(a => a.role === "amount")?.quantity?.value).toBe(1);
      expect(warning?.args.filter(a => a.role === "time").map(a => a.normalized)).toEqual(times.map(t => t + ":00"));
      expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 }))
        .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-11T22:00:00+00:00"]);
    }
  }
  for (let i = 0; i < 2; i++)
    expect(counts[2][i] - counts[1][i]).toBeLessThanOrEqual(counts[1][i] - counts[0][i] + 1);
}, 30_000);

it("does not rebracket independent measured doses with closed, uncoded wording", () => {
  const counts: number[][] = [];
  for (const width of [2, 4, 8]) {
    observations.length = 0;
    const clauses = [];
    for (let i = 1; i <= width; i++) clauses.push("Take " + i + " tablets daily store in refrigerator");
    const p = parseSig(clauses.join(". "));
    expect(p.meta.leftoverText).toBeUndefined();
    for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(width);
      for (let i = 0; i < width; i++) {
        expect(members[i].amounts?.[0].quantity).toMatchObject({ value: i + 1, unit: "tab" });
        expect(members[i].additionalInstructions?.map(n => n.text)).toEqual(["store in refrigerator"]);
        expect(members[i].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
    }
    const metrics = ["edges", "receiverRowPairs", "constructivePairs", "graphGoalSourceVisits"] as const;
    counts.push(metrics.map(metric => observations.reduce((a, s) => a + s[metric], 0)));
  }
  for (let m = 0; m < counts[0].length; m++)
    expect(counts[2][m] - counts[1][m]).toBeLessThanOrEqual(2 * (counts[1][m] - counts[0][m]) + 1);
}, 30_000);

it("solves independently measured, selected companions without crossing sentence boundaries", () => {
  const names: NonNullable<ParseOptions["instructionConceptMap"]> = {
    nerava: { role: AdviceArgumentRole.Material, code: "product", display: "Nerava" },
    "a glass of water": { role: AdviceArgumentRole.Substance, code: "drink", display: "a glass of water" }
  };
  const extra = { ...names };
  for (let i = 0; i < 128; i++) extra["unrelated filing " + i] =
    { role: AdviceArgumentRole.Material, code: "filing-" + i, display: "Filing " + i };
  const finalCounts: number[][] = [];
  for (const terminology of [names, extra]) {
    const counts: number[] = [];
    for (const width of [3, 6, 12]) {
      const clauses: string[] = [];
      const companions = ["with water", "without water", "with a glass of water"];
      for (let i = 0; i < width; i++) clauses.push("Take " + (i + 1) + " tablets nerava " +
        companions[i % companions.length] + " for 7 days");
      observations.length = 0;
      const p = parseSig(clauses.join(". "), { instructionConceptMap: terminology });
      for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(width);
        for (let i = 0; i < width; i++) {
          expect(rows[i].amounts?.[0]?.quantity?.value).toBe(i + 1);
          expect(rows[i].schedule?.recurrence?.courseLength?.value).toBe(7);
          expect(rows[i].syntax?.instructionGraph?.actions.flatMap(a => a.args)).toContainEqual(
            expect.objectContaining({ role: "substance", relation: i % 3 === 1 ? "without" : "with",
              conceptId: i % 3 === 2 ? "drink" : "water" }));
        }
      }
      counts.push(observations.reduce((n, s) => n + s.constructivePairs, 0));
    }
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[2] - counts[1]).toBeLessThanOrEqual(2 * (counts[1] - counts[0]) + counts[0]);
    finalCounts.push(counts);
  }
  expect(finalCounts[1]).toEqual(finalCounts[0]);
}, 30_000);

it("does not multiply equivalent closed instructions after the last governed nominal was consumed", () => {
  const terms: NonNullable<ParseOptions["instructionConceptMap"]> = {
    nerava: { role: AdviceArgumentRole.Material, code: "clinic-product", display: "Nerava" },
    "a glass of water": { role: AdviceArgumentRole.Substance, code: "medium", display: "a glass of water" }
  };
  let previous = 0;
  for (const width of [2, 4, 8]) {
    const clauses: string[] = [];
    for (let i = 0; i < width; i++)
      clauses.push("Take " + (i + 1) + (i % 2 ? " tablet nerava" : " tablets") + " in a glass of water for 7 days");
    observations.length = 0;
    const result = parseSig(clauses.join(". "), { instructionConceptMap: terms });
    const rows = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(width);
    let combinations = 0;
    for (const stats of observations) combinations += stats.constructivePairs;
    expect(combinations).toBeGreaterThan(0);
    if (previous) expect(combinations).toBeLessThanOrEqual(2 * previous + 1);
    previous = combinations;
    for (let i = 0; i < width; i++) {
      expect(rows[i].amounts?.[0].quantity.value).toBe(i + 1);
      expect(rows[i].target).toBeUndefined();
      expect(rows[i].schedule?.recurrence?.courseLength?.value).toBe(7);
    }
  }
}, 30_000);

it.each(["receive", "precede"] as const)("folds independent registered procedures and measurements in either order (%s)", order => {
  const actions: NonNullable<ParseOptions["instructionActionMap"]> = { inspect: {
    code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
    realizer: "object-duration", argumentParser: "object-duration",
  } };
  for (let i = 0; i < 64; i++)
    actions["unrelated-observation-" + i] = { ...actions.inspect, code: "unrelated-observation-" + i };
  const counts: [number, number][] = [];
  for (const n of [2, 4, 8]) {
    const text: string[] = [], amounts: number[] = [];
    for (let i = 0; i < n; i++) {
      const amount = 2 + (i % 2);
      amounts.push(amount);
      text.push(order === "receive"
        ? "take " + amount + " tablets as needed, inspect temperature daily on Mondays at 08:00"
        : "Observe for dizziness every 6 hours for 3 days, take " + amount + " tablets twice daily");
    }
    observations.length = 0;
    const parsed = parseSig(text.join(". "), { instructionActionMap: actions });
    expect(parsed.meta.leftoverText).toBeFalsy();
    let visits = 0, combines = 0;
    for (const stats of observations) { visits += stats.inputIncidenceVisits; combines += stats.constructivePairs; }
    expect(visits).toBeGreaterThan(0);
    expect(combines).toBeGreaterThan(0);
    counts.push([visits, combines]);
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const course = importCanonicalCourse(structuredClone(wire));
      const rows = course.stages.flatMap(s => s.administrations);
      const measured = rows.filter(r => r.amounts?.length);
      expect(measured.map(r => r.amounts![0].quantity?.value)).toEqual(amounts);
      const procedures = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
      expect(procedures).toHaveLength(n);
      for (const frame of procedures) {
        expect(frame.args.map(a => a.text)).toEqual(order === "receive"
          ? ["temperature", "daily", "Mondays", "08:00"] : ["dizziness", "every 6 hours", "for 3 days"]);
      }
      for (const dose of measured) {
        if (order === "receive") {
          expect(dose.asNeeded).toBe(true);
          expect(dose.schedule?.recurrence).toBeUndefined();
        } else {
          expect(dose.schedule?.recurrence?.frequency).toBe(2);
          expect(dose.schedule?.recurrence?.courseLength).toBeUndefined();
        }
      }
      if (order === "receive") {
        const from = "2027-01-04T00:00:00Z";
        expect(nextDueDoses(course, { from, orderedAt: from, timeZone: "UTC", limit: 4 })).toEqual([]);
      }
    }
  }
  for (let i = 0; i < 2; i++)
    expect(counts[2][i] - counts[1][i]).toBeLessThanOrEqual(2 * (counts[1][i] - counts[0][i]) + 2);
}, 30000);

it("retains each local indication once without crossing the following independent period", () => {
  const samples: number[][] = [];
  for (const width of [2, 4, 8]) {
    const clauses: string[] = [];
    for (let i = 0; i < width; ++i) clauses.push("Check blood pressure daily if dizzy, take " + (i + 1) + " tablets twice daily");
    observations.length = 0;
    const parsed = parseSig(clauses.join(". "));
    expect(parsed.meta.leftoverText).toBeUndefined();
    let pairs = 0, visits = 0;
    for (const m of observations) { pairs += m.constructivePairs; visits += m.inputIncidenceVisits; }
    expect(pairs).toBeGreaterThan(0);
    expect(visits).toBeGreaterThan(0);
    samples.push([pairs, visits]);
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(width);
      for (let i = 0; i < width; ++i) {
        const row = rows[i], graph = row.syntax?.instructionGraph;
        expect(row.amounts?.[0].quantity?.value).toBe(i + 1);
        expect(row.schedule?.recurrence?.frequency).toBe(2);
        expect(row.asNeeded).toBeFalsy();
        expect(graph?.actions).toHaveLength(1);
        expect(graph?.actions[0].predicate.lemma).toBe("check");
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: "dizzy" })
        }));
      }
    }
  }
  // The initial and terminal boundaries contribute a constant intercept.
  // Doubling the number of additional independent sentences doubles the added work.
  for (let j = 0; j < samples[0].length; ++j)
    expect(samples[2][j] - samples[1][j]).toBeLessThanOrEqual(2 * (samples[1][j] - samples[0][j]) + 1);
}, 30_000);

it("keeps fronted predicates with their own procedure across independently measured sentences", () => {
  const actions: NonNullable<ParseOptions["instructionActionMap"]> = { inspect: {
    code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
    realizer: "object-duration", argumentParser: "object-duration"
  } };
  const baseCounts: number[][] = [];
  for (const expanded of [false, true]) {
    if (expanded) for (let i = 0; i < 64; ++i) {
      const name = "unrelated-procedure-" + i;
      actions[name] = { ...actions.inspect, code: name };
    }
    const counts: number[][] = [];
    for (const n of [2, 4, 8]) {
      const pairs: string[] = [];
      for (let i = 0; i < n; ++i) pairs.push("If dizzy, inspect blood pressure daily. Take " + (i + 1) + " tablets twice daily");
      observations.length = 0;
      const result = parseSig(pairs.join(". "), { instructionActionMap: actions });
      expect(result.meta.leftoverText).toBeUndefined();
      let visits = 0, combinations = 0;
      for (const s of observations) { visits += s.inputIncidenceVisits; combinations += s.constructivePairs; }
      counts.push([visits, combinations]);
      for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
        const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
        const meds = rows.filter(row => row.amounts?.length);
        const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
        expect(meds.map(row => row.amounts![0].quantity?.value)).toEqual(Array.from({length: n}, (_, i) => i + 1));
        expect(graphs).toHaveLength(n);
        for (const row of meds) {
          expect(row.schedule?.recurrence?.frequency).toBe(2);
          expect(row.predicate).toBeUndefined();
          expect(row.asNeeded).toBeFalsy();
        }
        for (const graph of graphs) {
          expect(graph.actions).toHaveLength(1);
          expect(graph.actions[0].predicate.semanticClass).toBe("observe");
          expect(graph.actions[0].args.map(a => a.text)).toEqual(["blood pressure", "daily"]);
          expect(graph.relations).toContainEqual(expect.objectContaining({
            kind: "if", toActionIndex: 0, condition: expect.objectContaining({text: "dizzy"})
          }));
        }
      }
    }
    if (expanded) expect(counts).toEqual(baseCounts);
    else baseCounts.push(...counts);
    for (let col = 0; col < 2; ++col) {
      expect(counts[0][col]).toBeGreaterThan(0);
      expect(counts[2][col] - counts[1][col]).toBeLessThanOrEqual(2 * (counts[1][col] - counts[0][col]) + 2);
    }
  }
}, 30000);

it("preserves every selected Boolean operand and the independent dose as the antecedent grows", () => {
  const actions: NonNullable<ParseOptions["instructionActionMap"]> = { inspect: {
    code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
    realizer: "object-duration", argumentParser: "object-duration"
  } };
  const baseline: number[][] = [];
  for (const expanded of [false, true]) {
    if (expanded) for (let i = 0; i < 64; i++) {
      const name = "unrelated-finding-action-" + i;
      actions[name] = { ...actions.inspect, code: name };
    }
    const runs: number[][] = [];
    for (const n of [2, 4, 8]) {
      const terms: string[] = [];
      for (let i = 0; i < n; ++i) terms.push(i % 2 ? "nauseous" : "dizzy");
      const src = "If " + terms.join(" OR if ") + ", inspect temperature daily. Take 1 tablet twice daily.";
      observations.length = 0;
      const parsed = parseSig(src, { instructionActionMap: actions });
      expect(parsed.meta.leftoverText).toBeUndefined();
      let visits = 0, pairs = 0;
      for (const stats of observations) { visits += stats.inputIncidenceVisits; pairs += stats.constructivePairs; }
      runs.push([visits, pairs]);
      for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
        const graph = rows.find(r => r.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "inspect"))?.syntax?.instructionGraph;
        expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0, condition: {
          operator: "any", operands: terms.map(text => ({ text }))
        } });
        const meds = rows.filter(row => row.amounts?.length);
        expect(meds).toHaveLength(1);
        expect(meds[0].amounts?.[0].quantity?.value).toBe(1);
        expect(meds[0].schedule?.recurrence?.frequency).toBe(2);
        expect(meds[0].predicate || meds[0].asNeeded).toBeFalsy();
      }
    }
    if (expanded) expect(runs).toEqual(baseline); else baseline.push(...runs);
    for (let i = 0; i < 2; ++i) {
      expect(runs[0][i]).toBeGreaterThan(0);
      expect(runs[2][i] - runs[1][i]).toBeLessThanOrEqual(2 * (runs[1][i] - runs[0][i]) + 2);
    }
  }
}, 30000);

it("does not rebracket closed timed procedures with independent medication appointments", () => {
  let previous: number[] | undefined;
  for (const width of [2, 4, 8]) {
    observations.length = 0;
    const clauses: string[] = [];
    for (let i = 0; i < width; i++)
      clauses.push(i % 2 ? "Take 2 tablets at noon" : "Wash the hands after dinner");
    const p = parseSig(clauses.join(". "));
    for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(width);
      for (let i = 0; i < width; i++) {
        expect(rows[i].schedule?.recurrence?.anchors).toEqual([i % 2 ? "NOON" : "PCV"]);
        if (i % 2) {
          expect(rows[i].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
          expect(rows[i].target).toBeUndefined();
        } else {
          expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
            args: [{ role: "site", normalized: "hands" }, { role: "time", relation: "after", normalized: "CV" }] }]);
          expect(rows[i].amounts ?? []).toHaveLength(0);
        }
      }
    }
    const counts = [0, 0, 0];
    for (const stats of observations) {
      counts[0] += stats.edges;
      counts[1] += stats.constructivePairs;
      counts[2] += stats.requestActivationReads;
    }
    for (let i = 0; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThan(0);
      if (previous) expect(counts[i]).toBeLessThanOrEqual(previous[i] * 2 + 2);
    }
    previous = counts;
  }
}, 30_000);

it("folds measured conjunctions with independently authored shared advice without multiplying derivations", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "nonincidentwardaction" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const metrics = ["edges", "constructivePairs", "sourceReceiverAttempts"] as const;
  const measurements: number[][] = [];
  for (const [trial, instructionActionMap] of [undefined, unrelated].entries()) {
    let depth = 0;
    for (const width of [2, 4, 8]) {
      observations.length = 0;
      const groups: string[] = [], amounts: number[][] = [];
      for (let i = 0; i < width; i++) {
        groups.push("Take " + (i + 1) + " tablet at noon and take " + (i + 2) +
          " tablets at bedtime. Do not chew or swallow twice daily.");
        amounts.push([i + 1], [i + 2]);
      }
      const parsed = parseSig(groups.join(" "), instructionActionMap ? { instructionActionMap } : undefined);
      expect(parsed.meta.leftoverText).toBeFalsy();
      const counts = metrics.map(metric => {
        let count = 0;
        for (const sample of observations) count += sample[metric];
        expect(count).toBeGreaterThan(0);
        return count;
      });
      if (trial) expect(counts).toEqual(measurements[depth]);
      else measurements.push(counts);
      depth++;
      for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
        expect(rows.map(row => row.amounts?.map(a => a.quantity.value))).toEqual(amounts);
        for (const row of rows) {
          const warnings = row.syntax?.instructionGraph?.actions.filter(action => action.polarity === "negate");
          expect(warnings?.map(action => action.predicate.lemma)).toEqual(["chew", "swallow"]);
          expect(warnings?.[1].args.find(argument => argument.role === "time")?.coding?.code).toBe("BID");
        }
      }
    }
  }
  for (let i = 0; i < metrics.length; i++) {
    const small = measurements[0][i], medium = measurements[1][i], large = measurements[2][i];
    expect(large - medium, metrics[i]).toBeLessThanOrEqual(2 * (medium - small) + 3);
  }
}, 30_000);

it("does not revisit scalar interior spans across a proved measured alternative", () => {
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-calendar-choice-action-" + i;
    unrelated[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  const baseline: number[][] = [];
  for (const [expanded, instructionActionMap] of [undefined, unrelated].entries()) {
    let depth = 0;
    for (const width of [1, 2, 4, 8]) {
      const clauses = ["Take 6 tablets at 05:00."];
      for (let i = 0; i < width; i++) {
        clauses.push(i % 2 ? "At 09:00, do not rub or rinse." : "At 08:00, do not crush or chew.",
          "Take " + (i * 2 + 1) + " tablets at 20:00 on Wednesdays or take " +
          (i * 2 + 2) + " tablets at 21:00 on Mondays.");
      }
      observations.length = 0;
      const parsed = parseSig(clauses.join(" "), instructionActionMap ? { instructionActionMap } : undefined);
      expect(parsed.meta.leftoverText).toBeFalsy();
      let edges = 0, pairs = 0, receives = 0;
      for (const stats of observations) {
        edges += stats.edges;
        pairs += stats.constructivePairs;
        receives += stats.receiverRowPairs;
      }
      // The parent need not build all cross-branch scalar variants: it
      // receives actual original branches without discarding alternatives.
      expect(pairs).toBeLessThan(65 * width);
      if (expanded) expect([edges, pairs, receives]).toEqual(baseline[depth]);
      else baseline.push([edges, pairs, receives]);
      depth++;
      for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(projection))).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(2 * width + 1);
        expect(rows[0].schedule?.recurrence?.clocks).toEqual(["05:00:00"]);
        expect(rows[0].choice).toBeUndefined();
        const groups = new Set<string>();
        for (let i = 0; i < width; i++) {
          const left = rows[i * 2 + 1], right = rows[i * 2 + 2];
          expect(left.amounts?.[0].quantity.value).toBe(i * 2 + 1);
          expect(right.amounts?.[0].quantity.value).toBe(i * 2 + 2);
          expect(left.schedule?.recurrence?.dayOfWeek).toEqual(["wed"]);
          expect(right.schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);
          expect(left.choice!.groupId).toBe(right.choice!.groupId);
          expect(left.choice!.branchId).not.toBe(right.choice!.branchId);
          groups.add(left.choice!.groupId);
          for (const row of [left, right]) {
            const warnings = row.syntax?.instructionGraph?.actions;
            expect(warnings?.map(action => [action.predicate.lemma, action.polarity,
              action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual(
              (i % 2 ? ["rub", "rinse"] : ["crush", "chew"]).map(verb => [verb, "negate", [i % 2 ? "09:00:00" : "08:00:00"]])
            );
          }
        }
        expect(groups.size).toBe(width);
      }
    }
  }
  for (let i = 0; i < baseline[0].length; i++)
    expect(baseline[3][i] - baseline[2][i]).toBeLessThanOrEqual(2 * (baseline[2][i] - baseline[1][i]) + 3);
}, 30_000);

it("keeps independently measured doses, interior notes and provider Events linear", () => {
  const registered: NonNullable<ParseOptions["instructionConceptMap"]> = {
    "clinic chime": { code: "custom-evening", display: "Clinic chime",
      role: AdviceArgumentRole.Time, eventTiming: EventTiming.Evening },
  };
  const expanded = { ...registered };
  for (let k = 0; k < 128; k++) {
    const word = "unused-ward-item-" + k;
    expanded[word] = { code: word, display: word, role: AdviceArgumentRole.Material };
  }
  const metrics = ["nodes", "edges", "constructivePairs", "requestActivationReads"] as const;
  const byWidth = new Map<number, number[]>();
  for (const instructionConceptMap of [registered, expanded]) {
    let previous: number[] | undefined;
    for (const width of [2, 4, 8]) {
      const source: string[] = [];
      for (let k = 1; k <= width; k++)
        source.push("Take " + k + " tablets stamp label " + k + "-9 K at clinic chime for 3 days");
      observations.length = 0;
      const parsed = parseSig(source.join(". "), { instructionConceptMap });
      const counts = metrics.map(key => observations.reduce((n, stats) => n + stats[key], 0));
      for (let i = 0; i < counts.length; i++) {
        expect(counts[i], metrics[i]).toBeGreaterThan(0);
        if (previous) expect(counts[i], metrics[i]).toBeLessThanOrEqual(2 * previous[i] + 2);
      }
      if (instructionConceptMap === registered) byWidth.set(width, counts);
      else expect(counts).toEqual(byWidth.get(width));
      previous = counts;
      for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const rows = projectCanonicalCourse(importCanonicalCourse(JSON.parse(JSON.stringify(view)))).fhir;
        expect(rows).toHaveLength(width);
        for (let k = 1; k <= width; k++) {
          const row = rows[k - 1];
          expect(row.doseAndRate?.[0]?.doseQuantity?.value).toBe(k);
          expect(row.additionalInstruction?.map(note => note.text)).toEqual(["stamp label " + k + "-9 K"]);
          expect(row.timing?.repeat?.when).toEqual([EventTiming.Evening]);
          expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
        }
      }
    }
  }
}, 30_000);

it("keeps each independently measured Action and its own timed procedure when another measured Action follows", () => {
  const provider: ParseOptions = { instructionConceptMap: {
    "clinic chime": { role: AdviceArgumentRole.Time, display: "Clinic chime", code: "local-chime", eventTiming: EventTiming.Evening }
  } };
  const expanded: ParseOptions = { instructionConceptMap: { ...provider.instructionConceptMap } };
  for (let i = 0; i < 128; i++) {
    const term = "unrelated material " + i;
    expanded.instructionConceptMap![term] = { role: AdviceArgumentRole.Material, display: term, code: "material-" + i };
  }
  const counts: [number, number][] = [];
  for (const [n, options] of [[2, provider], [4, provider], [8, provider], [4, expanded]] as const) {
    const sentences: string[] = [];
    for (let i = 1; i <= n; i++)
      sentences.push("Take " + i + (i === 1 ? " tablet" : " tablets") + " at noon",
        "Keep in original box at clinic chime for " + i + (i === 1 ? " day" : " days"));
    sentences.push("Take " + (n + 1) + " tablets at breakfast");
    observations.length = 0;
    const p = parseSig(sentences.join(". "), options);
    expect(p.meta.leftoverText).toBeFalsy();
    let pairs = 0, reads = 0;
    for (const s of observations) { pairs += s.constructivePairs; reads += s.requestActivationReads; }
    expect(pairs).toBeGreaterThan(0);
    expect(reads).toBeGreaterThan(0);
    counts.push([pairs, reads]);
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(n + 1);
      for (let i = 0; i <= n; i++) {
        expect(rows[i].amounts?.[0].quantity.value).toBe(i + 1);
        expect(rows[i].schedule?.recurrence?.anchors).toEqual(i < n ? ["NOON"] : ["CM"]);
        expect(rows[i].schedule?.recurrence?.courseLength).toBeUndefined();
        const actions = rows[i].syntax?.instructionGraph?.actions ?? [];
        if (i === n) { expect(actions.some(a => a.predicate.lemma === "keep")).toBe(false); continue; }
        expect(actions).toHaveLength(1);
        expect(actions[0].predicate.lemma).toBe("keep");
        expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "duration",
          quantity: expect.objectContaining({ value: i + 1, unit: "d" }) }));
        expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "time", normalized: "EVE", conceptId: "local-chime" }));
      }
    }
  }
  for (let k = 0; k < 2; k++)
    expect(counts[2][k] - counts[1][k]).toBeLessThanOrEqual(2 * (counts[1][k] - counts[0][k]) + 2);
  expect(counts[3]).toEqual(counts[1]);
}, 30000);

it("does not recombine earlier measured Site and Event owners to receive one detached literal note", () => {
  const metrics = ["nodes", "edges", "constructivePairs", "requestActivationReads"] as const;
  const sizes = [2, 4, 8], costs: number[][] = [];
  const extra: NonNullable<ParseOptions["instructionConceptMap"]> = {};
  for (let i = 0; i < 128; i++)
    extra["ward supply " + i] = { code: "supply-" + i, display: "Ward supply " + i, role: AdviceArgumentRole.Material };
  for (const width of [...sizes, 8]) {
    const clauses: string[] = [];
    for (let i = 1; i <= width; i++)
      clauses.push("Instill " + i + " drops in the " + (i % 2 ? "right" : "left") + " eye " + i +
        " minutes " + (i % 2 ? "after dinner" : "before breakfast"));
    observations.length = 0;
    const expanded = costs.length === sizes.length;
    const parsed = parseSig(clauses.join(". ") + ". Stamp label.", expanded ? { instructionConceptMap: extra } : {});
    const count = metrics.map(metric => observations.reduce((sum, stats) => sum + stats[metric], 0));
    if (expanded) expect(count).toEqual(costs[2]);
    else costs.push(count);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(JSON.parse(JSON.stringify(form)))).fhir;
      expect(rows).toHaveLength(width);
      for (let i = 1; i <= width; i++) {
        const row = rows[i - 1];
        expect(row.doseAndRate?.[0]?.doseQuantity?.value).toBe(i);
        expect(row.site?.coding?.[0]?.code).toBe(i % 2 ? "1290032005" : "1290031003");
        expect(row.timing?.repeat?.when).toEqual([i % 2 ? "PCV" : "ACM"]);
        expect(row.timing?.repeat?.offset).toBe(i);
        expect(row.additionalInstruction?.map(note => note.text) ?? []).toEqual(i === width ? ["Stamp label"] : []);
      }
    }
  }
  for (let i = 0; i < metrics.length; i++) {
    expect(costs[0][i]).toBeGreaterThan(0);
    expect(costs[2][i] - costs[1][i], metrics[i]).toBeLessThanOrEqual(2 * (costs[1][i] - costs[0][i]) + 2);
  }
}, 30_000);

it("joins independently guarded measured Actions through their real ordered links", () => {
  for (let extra = 0; extra < 2; extra++) {
    const vocabulary: NonNullable<ParseOptions["prnReasonMap"]> = {
      "ward unsteady": { text: "ward unsteady", coding: { system: "urn:ward", code: "W" } }
    };
    if (extra) {
      for (let i = 0; i < 64; i++)
        vocabulary["unrelated finding " + i] = { text: "unrelated " + i, coding: { system: "urn:ward", code: "F" + i } };
      const extension = parseSig("Take 1 tablet unless unrelated finding 17.", { prnReasonMap: vocabulary });
      expect(extension.meta.canonical.course?.stages[0]?.administrations[0]?.predicate)
        .toMatchObject({ kind: "not", condition: { finding: { code: "F17" } } });
    }
    let previousReads = 0, previousPairs = 0, previousEdges = 0;
    for (const width of [2, 4, 8]) {
      observations.length = 0;
      const clauses: string[] = [], values: number[] = [], findings: string[] = [];
      for (let i = 1; i <= width; i++) {
        clauses.push("take " + i + " tablets unless " + (i % 2 ? "dizzy" : "ward unsteady"));
        values.push(i);
        findings.push(i % 2 ? "404640003" : "W");
      }
      const r = parseSig(clauses.join(" then ") + ".", { prnReasonMap: vocabulary });
      expect(r.meta.leftoverText).toBeFalsy();
      for (const wire of [r.meta.canonical.course!, toFhirR5Dosages(r.fhir, r.course), r.fhirNext]) {
        const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        const members = course.stages.flatMap(s => s.administrations);
        expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual(values);
        expect(members.map(m => m.predicate?.kind === "not" && m.predicate.condition.kind === "state"
          ? m.predicate.condition.finding?.code : undefined)).toEqual(findings);
      }
      let reads = 0, pairs = 0, edges = 0;
      for (const stats of observations) {
        reads += stats.requestActivationReads; pairs += stats.constructivePairs; edges += stats.edges;
      }
      expect(pairs).toBeGreaterThan(0);
      if (previousPairs) {
        expect(pairs).toBeLessThanOrEqual(previousPairs * 2 + 1);
        expect(edges).toBeLessThanOrEqual(previousEdges * 2 + 1);
        expect(reads).toBeLessThanOrEqual(previousReads * 2 + 1);
      }
      previousPairs = pairs; previousReads = reads; previousEdges = edges;
    }
  }
}, 30000);

it("keeps a fronted condition available to the entire ordered group", () => {
  const r = parseSig("If SBP below 90 take 1 tablet at 08:00 then inject 2 mL unless dizzy.");
  for (const wire of [r.meta.canonical.course!, toFhirR5Dosages(r.fhir, r.course), r.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(members.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", value: 90 });
    expect(members[1].predicate?.kind).toBe("all");
    if (members[1].predicate?.kind === "all") expect(members[1].predicate.conditions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "measurement", name: "sbp", value: 90 }), expect.objectContaining({ kind: "not" })
    ]));
  }
});
