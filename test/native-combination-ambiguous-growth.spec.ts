import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceModality, type CanonicalRecurrence, EventTiming, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions } from "../src";
import {
  nativeCombinationStrategies,
  type NativeCombinationStrategy
} from "../src/hpsg/native-combination-registry";

type StrategyCounters = Record<NativeCombinationStrategy, number>;

function zeroCounters(): StrategyCounters {
  return Object.fromEntries(
    Object.keys(nativeCombinationStrategies).map(name => [name, 0])
  ) as StrategyCounters;
}

/** Wrap every registered strategy.run boundary while the real parser runs.
 * Attempted counts every registered combination callback (or scheduled
 * comparison); retained counts the pairs delivered/accepted by that boundary.
 * No production runtime has this hook; tests restore the original methods. */
function observeStrategyWork<T>(run: () => T): {
  result: T;
  calls: StrategyCounters;
  attempted: StrategyCounters;
  retained: StrategyCounters;
  totalAttempted: number;
  totalRetained: number;
} {
  const calls = zeroCounters(), attempted = zeroCounters(), retained = zeroCounters();
  const restore: { name: NativeCombinationStrategy; run: unknown }[] = [];
  for (const name of Object.keys(nativeCombinationStrategies) as NativeCombinationStrategy[]) {
    const strategy = nativeCombinationStrategies[name] as { run: (...args: any[]) => unknown };
    const original = strategy.run;
    restore.push({ name, run: original });
    strategy.run = function (this: unknown, ...args: any[]) {
      calls[name]++;
      if (name === "scheduledPositionRelation") {
        attempted[name]++;
        const result = original.apply(this, args);
        if (result !== undefined) retained[name]++;
        return result;
      }
      let callbackIndex = -1;
      if (name === "correlatedArmDelta") callbackIndex = 2;
      else if (name === "independentIntervalFold") callbackIndex = 1;
      else if (name === "receiverRoleDelta" || name === "singletonReceiverDelta" ||
          name === "declaredReceiverDelta" || name === "querySourceDelta") callbackIndex = args.length - 1;
      else if (name === "observedReceiverPair" || name === "querySupportWake") callbackIndex = 0;
      if (callbackIndex >= 0 && typeof args[callbackIndex] === "function") {
        const callback = args[callbackIndex];
        args[callbackIndex] = function (this: unknown, ...callbackArgs: any[]) {
          attempted[name]++;
          const result = callback.apply(this, callbackArgs);
          if (name !== "independentIntervalFold" || result === true) retained[name]++;
          return result;
        };
      }
      return original.apply(this, args);
    };
  }
  try {
    const result = run();
    const total = (values: StrategyCounters) =>
      Object.values(values).reduce((sum, count) => sum + count, 0);
    return {
      result, calls, attempted, retained,
      totalAttempted: total(attempted),
      totalRetained: total(retained)
    };
  } finally {
    for (const { name, run: original } of restore)
      (nativeCombinationStrategies[name] as { run: unknown }).run = original;
  }
}

function completeForms(
  source: string,
  check: (stages: ReturnType<typeof importCanonicalCourse>["stages"]) => void
) {
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const form of [
    result.meta.canonical.course!,
    JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course)))
  ]) {
    const course = importCanonicalCourse(form);
    expect(course.stages).toHaveLength(1);
    const stage = course.stages[0];
    expect(stage.administrations).toHaveLength(2);
    expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value))
      .toEqual([1, 1]);
    const [first, second] = stage.administrations.map(member => member.choice);
    expect(first?.groupId).toBeTruthy();
    expect(second?.groupId).toBe(first?.groupId);
    expect(second?.branchId).not.toBe(first?.branchId);
    check(course.stages);
  }
  return result;
}

it("ambiguous clock alternatives retain both choices with real registered receiver work", () => {
  const source = "Take 1 tablet at 8 am or 8 pm.";
  const run = observeStrategyWork(() => completeForms(source, stages => {
    expect(stages[0].administrations.map(member => member.schedule?.recurrence?.clocks))
      .toEqual([["08:00:00"], ["20:00:00"]]);
  }));
  expect(run.result.meta.canonical.clauses.length).toBeGreaterThan(0);
  expect(run.totalAttempted).toBeGreaterThan(0);
  expect(run.totalRetained).toBe(run.totalAttempted);
  expect(run.attempted.correlatedArmDelta).toBeGreaterThan(0);
  expect(run.attempted.singletonReceiverDelta).toBeGreaterThan(0);
  expect(run.attempted.observedReceiverPair).toBeGreaterThan(0);
  expect(run.attempted.querySourceDelta).toBeGreaterThan(0);
  expect(run.totalAttempted).toBeLessThanOrEqual(source.length * 4);
});

it("ambiguous event alternatives retain both choices with real registered receiver work", () => {
  const source = "Take 1 tablet in the morning or in the evening.";
  const run = observeStrategyWork(() => completeForms(source, stages => {
    expect(stages[0].administrations.map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["MORN"], ["EVE"]]);
  }));
  expect(run.result.meta.canonical.clauses.length).toBeGreaterThan(0);
  expect(run.totalAttempted).toBeGreaterThan(0);
  expect(run.totalRetained).toBe(run.totalAttempted);
  expect(run.attempted.scheduledPositionRelation).toBeGreaterThan(0);
  expect(run.attempted.correlatedArmDelta).toBeGreaterThan(0);
  expect(run.attempted.singletonReceiverDelta).toBeGreaterThan(0);
  expect(run.attempted.observedReceiverPair).toBeGreaterThan(0);
  expect(run.attempted.querySourceDelta).toBeGreaterThan(0);
  expect(run.totalAttempted).toBeLessThanOrEqual(source.length * 4);
});

it.each([". ", "; "])("keeps each local coordinated prescription bounded across %j", separator => {
  const local = "Instill 1 drop in left eye and 2 drops in right eye every 4 hours max 3 doses daily";
  let previous = 0;
  for (const count of [2, 4, 8]) {
    const source = Array<string>(count).fill(local).join(separator);
    const run = observeStrategyWork(() => parseSig(source));
    expect(run.result.meta.leftoverText).toBeFalsy();
    for (const form of [run.result.meta.canonical.course!,
      JSON.parse(JSON.stringify(run.result.fhir)), JSON.parse(JSON.stringify(run.result.fhirNext))]) {
      const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2 * count);
      for (let i = 0; i < members.length; i++) {
        expect(members[i].amounts?.[0]?.quantity?.value).toBe(i % 2 + 1);
        expect(members[i].schedule?.recurrence).toMatchObject({
          period: 4, periodUnit: "h", occurrenceCap: { max: 3, period: 1, periodUnit: "d" }
        });
        expect(members[i].target?.coding?.[0]?.code).toBeTruthy();
      }
    }
    // Test actual registered work, not wall time or parse tree arrangement.
    // Increasing the input doubles the local groups, not the set of
    // candidate bracketing products across independent sentences.
    expect(run.totalAttempted).toBeGreaterThan(0);
    if (previous) expect(run.totalAttempted).toBeLessThanOrEqual(previous * 3);
    previous = run.totalAttempted;
  }
});

it("factors repeated governed provider aliases without extra work for unrelated declarations", () => {
  const left = "left ocular port", right = "right ocular port";
  const siteCodeMap: NonNullable<Parameters<typeof parseSig>[1]>["siteCodeMap"] = {
    "clinic-left": { aliases: [left], coding: { system: "urn:clinic:case", code: "L", display: left } },
    "clinic-right": { aliases: [right], coding: { system: "urn:clinic:case", code: "R", display: right } }
  };
  const enlarged = { ...siteCodeMap };
  for (let i = 0; i < 128; i++) {
    const name = "unrelated defined anatomy " + i;
    enlarged[name] = { coding: { system: "urn:clinic:case", code: String(i), display: name } };
  }
  let previous = 0;
  for (const n of [2, 4, 8]) {
    const source = Array<string>(n).fill("Instill 1 drop in " + left + " and 2 drops in " + right +
      " every 4 hours max 3 doses daily").join("; ");
    const ordinary = observeStrategyWork(() => parseSig(source, { locale: "en", siteCodeMap }));
    const extended = observeStrategyWork(() => parseSig(source, { locale: "en", siteCodeMap: enlarged }));
    expect(extended.attempted).toEqual(ordinary.attempted);
    expect(extended.totalAttempted).toBeGreaterThan(0);
    if (previous) expect(extended.totalAttempted).toBeLessThanOrEqual(previous * 3);
    previous = extended.totalAttempted;
    expect(extended.result.meta.leftoverText).toBeFalsy();
    for (const form of [extended.result.meta.canonical.course!, JSON.parse(JSON.stringify(extended.result.fhir)),
      JSON.parse(JSON.stringify(extended.result.fhirNext))]) {
      const doses = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(2 * n);
      for (let i = 0; i < doses.length; i++) {
        expect(doses[i].target?.coding?.[0]?.code).toBe(i % 2 ? "R" : "L");
        expect(doses[i].amounts?.[0]?.quantity?.value).toBe(i % 2 ? 2 : 1);
        expect(doses[i].schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h",
          occurrenceCap: { max: 3, period: 1, periodUnit: "d" } });
      }
    }
  }
});

it.each([
  ["en", "Apply to moob and goob 1 g at 08:00", ["M", "G"], "g"],
  ["th", "หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 08:00", ["1290032005", "1290031003"], "drop"]
] as const)("admits the same local coordinated nominal before a measured Amount in %s",
  (locale, instruction, targets, unit) => {
    const siteCodeMap = {
      moob: { coding: { system: "urn:scope-study:site", code: "M" } },
      goob: { coding: { system: "urn:scope-study:site", code: "G" } }
    };
    let prior = 0;
    for (const n of [2, 4, 8]) {
      const source = Array<string>(n).fill(instruction).join("; ");
      const run = observeStrategyWork(() => parseSig(source, { locale, siteCodeMap }));
      expect(run.result.meta.leftoverText).toBeFalsy();
      expect(run.totalAttempted).toBeGreaterThan(0);
      if (prior) expect(run.totalAttempted).toBeLessThanOrEqual(prior * 3);
      prior = run.totalAttempted;
      const p = run.result;
      for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const form = JSON.parse(JSON.stringify(wire)) as typeof wire;
        let i = 0;
        for (const stage of importCanonicalCourse(form).stages) for (const dose of stage.administrations) {
          expect(dose.target?.coding?.[0]?.code).toBe(targets[i++ % targets.length]);
          expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
          expect(dose.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        }
        expect(i).toBe(targets.length * n);
      }
    }
  });

it.each([["fronted", " and "], ["fronted", " or "], ["following", " and "], ["following", " or "]] as const)(
  "keeps the %s Course and named Hold local as measured positions grow across %s",
  (placement, link) => {
    const days = ["Monday", "Wednesday", "Friday", "Sunday", "Tuesday", "Thursday", "Saturday"];
    const anchors = ["noon", "bedtime", "night"];
    for (const length of [2, 4, 8, 16]) {
      const rows = ["Take 2 tablets in the morning on Monday"];
      for (let i = 0; i < length - 1; i++) {
        const anchor = anchors[Math.floor(i / days.length)];
        rows.push(`${i + 1} tablets at ${anchor} on ${days[i % days.length]}`);
      }
      const positions = rows.join(link);
      const source = (placement === "fronted" ? "For 2 weeks, " + positions : positions + " for 2 weeks") +
        ". Hold the morning dose if dizzy.";
      const run = observeStrategyWork(() => parseSig(source, { locale: "en" }));
      expect(run.result.meta.leftoverText).toBeFalsy();
      // A single common bound and restriction must not run an open
      // Cartesian search across the independently measured positions.
      expect(run.totalAttempted).toBeLessThanOrEqual(20 * length);
      const p = run.result;
      for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        expect(stages).toHaveLength(1);
        const actual = stages[0].administrations;
        expect(actual).toHaveLength(length);
        const choices = new Set<string>();
        for (let i = 0; i < actual.length; i++) {
          const a = actual[i], recurrence = a.schedule?.recurrence;
          expect(a.amounts?.[0]?.quantity?.value).toBe(i || 2);
          expect(recurrence?.courseLength?.value).toBe(2);
          expect(recurrence?.dayOfWeek).toEqual([(i ? days[(i - 1) % days.length] : days[0]).slice(0, 3).toLowerCase()]);
          if (i) expect(a.predicate).toBeUndefined();
          else expect(a.predicate?.kind).toBe("not");
          if (link === " or ") choices.add(a.choice!.branchId);
          else expect(a.choice).toBeUndefined();
        }
        expect(choices.size).toBe(link === " or " ? length : 0);
      }
    }
  });

it("reuses the existing Amount owner across alternating Clock and Event phase positions", () => {
  for (const length of [2, 4, 8, 16]) {
    const source = Array.from({ length }, (_, i) =>
      "Take 2 tablets at 7 am and at noon and 1 tablet at 8 pm for " + (i + 1) + " days").join("; then ") + ".";
    const run = observeStrategyWork(() => parseSig(source, { locale: "en" }));
    expect(run.result.meta.leftoverText).toBeFalsy();
    expect(run.totalAttempted).toBeLessThanOrEqual(2 * length);
    for (const value of [run.result.meta.canonical.course!, run.result.fhir, run.result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      expect(course.stages).toHaveLength(length);
      for (let i = 0; i < length; i++) {
        const rows = course.stages[i].administrations;
        expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
        expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([i + 1, i + 1]);
        expect(rows[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
        expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
        expect(rows[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      }
    }
  }
});

it("does not combine calendar-dependent daughters across closed sentence intervals", () => {
  let prior = 0;
  for (const count of [2, 4, 8]) {
    const sentences: string[] = [];
    for (let i = 0; i < count; i++)
      sentences.push("Take " + (i % 3 + 1) + (i % 3 ? " tablets" : " tablet") +
        " at 08:00 on dialysis days and half a tablet on other days.");
    const run = observeStrategyWork(() => parseSig(sentences.join(" ")));
    const { result } = run;
    expect(result.meta.leftoverText).toBeFalsy();
    const present = { kind: "text", text: "dialysis days" };
    for (const raw of [result.meta.canonical.course!, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(raw))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2 * count);
      for (let i = 0; i < count; i++) {
        const first = rows[2 * i], next = rows[2 * i + 1];
        expect(first.amounts?.[0]?.quantity?.value).toBe(i % 3 + 1);
        expect(next.amounts?.[0]?.quantity?.value).toBe(0.5);
        expect(first.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(next.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(first.predicate).toEqual(present);
        expect(next.predicate).toEqual({ kind: "not", condition: present });
      }
    }
    expect(run.attempted.independentIntervalFold).toBe(count - 1);
    if (prior) expect(run.totalAttempted).toBeLessThanOrEqual(prior * 2.1);
    prior = run.totalAttempted;
  }
});

it("retains distinct explicit Calendar sets before joining independent sentences", () => {
  let prior = 0;
  for (const count of [2, 4, 8]) {
    const sentences: string[] = [];
    for (let i = 0; i < count; i++)
      sentences.push("Take " + (i % 3 + 1) + (i % 3 ? " tablets" : " tablet") +
        " at 08:00 on Monday Wednesday Friday and half a tablet on other days.");
    const run = observeStrategyWork(() => parseSig(sentences.join(" ")));
    const { result } = run;
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(raw))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2 * count);
      for (let i = 0; i < count; i++) {
        const first = rows[2 * i], next = rows[2 * i + 1];
        expect(first.amounts?.[0]?.quantity?.value).toBe(i % 3 + 1);
        expect(next.amounts?.[0]?.quantity?.value).toBe(0.5);
        expect(first.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(next.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(first.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
        expect(next.schedule?.recurrence?.dayOfWeek).toEqual(["tue", "thu", "sat", "sun"]);
      }
    }
    expect(run.attempted.independentIntervalFold).toBe(count - 1);
    if (prior) expect(run.totalAttempted).toBeLessThanOrEqual(prior * 2.1);
    prior = run.totalAttempted;
  }
});

it("extends a closed preparation prefix with a measured administration without enumerating its subintervals", () => {
  const options: ParseOptions = {
    instructionActionMap: { twirlvial: { code: "twirlvial", display: "Twirl", semanticClass: "prepare",
      aliases: ["twirlvial"], procedural: true, argumentParser: "container-activity", realizer: "container-activity" } },
    instructionConceptMap: { vial: { role: AdviceArgumentRole.Container, display: "vial", code: "provider-vial" } }
  };
  let previous = 0;
  for (const count of [4, 8, 16]) {
    const steps = [];
    for (let i = 0; i < count; i++) steps.push(i % 2 ? "twirlvial vial" : "open container");
    const source = steps.join(" then ") + " then take 1 tablet daily";
    const run = observeStrategyWork(() => parseSig(source, options));
    const result = run.result;
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const actions = rows[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect(actions[i].predicate.lemma).toBe(i % 2 ? "twirlvial" : "open");
        expect(actions[i].args[0].role).toBe(i % 2 ? "container" : "object");
        expect(source.slice(actions[i].span.start, actions[i].span.end)).toBe(steps[i]);
      }
    }
    if (previous) expect(run.totalAttempted).toBeLessThanOrEqual(previous * 2.1);
    previous = run.totalAttempted;
  }
});

it("bounds native pair work across separate modal doses without losing their clocks", () => {
  const method = getMedicationInstructionAction("take")!;
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const code = "extension-method-" + i;
    unrelated[code] = { ...method, code, aliases: [code] };
  }
  let prior: { count: number; attempted: number } | undefined;
  for (const count of [4, 8, 16, 32, 64]) {
    const sentences: string[] = [], clocks: string[] = [];
    for (let i = 0; i < count; i++) {
      const time = String(i % 18 + 6).padStart(2, "0") + ":" + String(Math.floor(i / 18)).padStart(2, "0");
      clocks.push(time + ":00");
      sentences.push("Should " + (i % 2 ? "give " : "take ") + (i + 1) +
        (i % 2 ? " capsules at " : i ? " tablets at " : " tablet at ") + time + ".");
    }
    const source = sentences.join(" ");
    const run = observeStrategyWork(() => parseSig(source));
    expect(run.result.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(run.result.fhirNext);
    for (const raw of [run.result.meta.canonical.course!, run.result.fhir, r6, toFhirR5Dosages(r6)]) {
      const rows = importCanonicalCourse(structuredClone(raw)).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect(rows[i].amounts?.[0]?.quantity).toMatchObject({ value: i + 1, unit: i % 2 ? "cap" : "tab" });
        expect(rows[i].schedule?.recurrence?.clocks).toEqual([clocks[i]]);
        expect(rows[i].syntax?.instructionGraph?.actions[0]?.modality).toBe(AdviceModality.Should);
      }
    }
    // Original complete recurrence can add local receiver offers. Doubling
    // must still add only bounded per-prescription work, not cross-sentence
    // pairs. The same registered counters verify the bound and its slope.
    expect(run.totalAttempted).toBeLessThanOrEqual(34 * count);
    if (prior) expect(run.totalAttempted - prior.attempted).toBeLessThanOrEqual(34 * (count - prior.count));
    prior = { count, attempted: run.totalAttempted };
    if (count === 8) {
      const extended = observeStrategyWork(() => parseSig(source, { instructionActionMap: unrelated }));
      expect(extended.totalAttempted).toBe(run.totalAttempted);
      expect(extended.result.fhirNext).toEqual(run.result.fhirNext);
    }
  }
});

it("retains every separately conditioned advice Time after the native terminal join", () => {
  const times = ["dinner", "breakfast", "lunch", "lunch", "breakfast", "dinner"];
  for (const count of [4, 8, 16]) {
    const sentences: string[] = [];
    for (let i = 0; i < count; i++)
      sentences.push((i % 2 ? "When nauseous should take after " : "When in pain should take before ") +
        times[i % times.length] + ".");
    const source = sentences.join(" ");
    const run = observeStrategyWork(() => parseSig(source));
    expect(run.result.meta.leftoverText).toBeFalsy();
    for (const raw of [run.result.meta.canonical.course!, run.result.fhir, run.result.fhirNext]) {
      const imported = importCanonicalCourse(structuredClone(raw));
      const rows = imported.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        const row = rows[i], graph = row.syntax?.instructionGraph;
        expect(row.amounts).toBeUndefined();
        expect(row.schedule).toBeUndefined();
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "when" }));
        expect(graph?.actions).toHaveLength(1);
        expect(graph?.actions[0]).toMatchObject({
          predicate: { lemma: "take" }, modality: AdviceModality.Should,
          relation: i % 2 ? "after" : "before",
          args: [{ role: AdviceArgumentRole.Time, text: times[i % times.length] }]
        });
      }
    }
    // A complete Method-Time reading may now compete with authored advice.
    // Its typed local selection must not create cross-sentence products.
    expect(run.totalAttempted).toBeLessThanOrEqual(26 * count);
  }
});

it("folds separate typed Need and Time owners without exchanging indications", () => {
  const method = getMedicationInstructionAction("take")!;
  const unrelated: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const code = "extension-need-method-" + i;
    unrelated[code] = { ...method, code, aliases: [code] };
  }
  for (const count of [4, 8, 16]) {
    const sentences: string[] = [];
    for (let i = 0; i < count; i++)
      sentences.push(i % 2 ? "Should take after breakfast when needed for nausea." :
        "Should take before dinner if needed for pain.");
    const source = sentences.join(" "), run = observeStrategyWork(() => parseSig(source));
    expect(run.result.meta.leftoverText).toBeFalsy();
    for (const raw of [run.result.meta.canonical.course!, run.result.fhir, run.result.fhirNext]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(structuredClone(raw)));
      expect(fhir).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect(fhir[i].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
        expect(fhir[i].asNeeded).toBe(true);
        expect(fhir[i].asNeededFor?.[0]?.text).toBe(i % 2 ? "nausea" : "pain");
        expect(fhir[i].timing?.repeat?.when).toEqual([i % 2 ? "PCM" : "ACV"]);
      }
    }
    expect(run.totalAttempted).toBeLessThanOrEqual(18 * count);
    if (count === 4) {
      const expanded = observeStrategyWork(() => parseSig(source, { instructionActionMap: unrelated }));
      expect(expanded.result.fhirNext).toEqual(run.result.fhirNext);
      expect(expanded.totalAttempted).toBe(run.totalAttempted);
    }
  }
});

it("does not cross-multiply independent measured instructions and closed modal advice", () => {
  const sourceFor = (n: number) => Array.from({ length: n }, (_, i) =>
    "Take " + (i + 1) + " tablets daily. If nausea, should take with food daily.").join(" ");
  const run = (n: number, options?: ParseOptions) => {
    const observed = observeStrategyWork(() => parseSig(sourceFor(n), options));
    expect(observed.result.meta.leftoverText).toBeFalsy();
    const { fhir } = projectCanonicalCourse(importCanonicalCourse(observed.result.meta.canonical.course!));
    expect(fhir).toHaveLength(2 * n);
    for (let i = 0; i < n; i++) {
      expect(fhir[i * 2].doseAndRate?.[0]?.doseQuantity?.value).toBe(i + 1);
      expect(fhir[i * 2].timing?.repeat?.frequency).toBe(1);
      expect(fhir[i * 2 + 1].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      expect(fhir[i * 2 + 1].timing).toBeUndefined();
    }
    return observed;
  };
  const pair = run(2), four = run(4), eight = run(8);
  expect(Math.abs(eight.totalAttempted - four.totalAttempted * 2)).toBeLessThanOrEqual(4);
  expect(Math.abs(four.totalAttempted - pair.totalAttempted * 2)).toBeLessThanOrEqual(4);
  const original = getMedicationInstructionAction("take")!, unused: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const name = "unreferencedclinicoperation" + i;
    unused[name] = { ...original, code: name, aliases: [name] };
  }
  const extended = run(4, { instructionActionMap: unused });
  expect(extended.attempted).toEqual(four.attempted);
  expect(extended.retained).toEqual(four.retained);
}, 30000);

it.each([
  { kind: "counseling", separator: "." }, { kind: "mixed", separator: "." }, { kind: "mixed", separator: ";" }
] as const)("keeps every closed postposed $kind sentence with $separator without expanding the chart", ({ kind, separator }) => {
  const run = (n: number, options?: ParseOptions) => {
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      if (kind === "mixed") parts.push("Take " + (i + 1) + (i ? " tablets" : " tablet") + " daily");
      parts.push(i % 2 ? "Should take before dinner twice daily when dizzy" : "Should take with food daily if nausea");
    }
    const observed = observeStrategyWork(() => parseSig(parts.join(separator + " ") + ".", options));
    const parsed = observed.result;
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      const { fhir } = projectCanonicalCourse(course);
      const width = kind === "mixed" ? 2 : 1;
      expect(rows).toHaveLength(n * width);
      for (let i = 0; i < n; i++) {
        if (width === 2) {
          expect(fhir[i * width].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: i + 1, unit: "tab" });
          expect(fhir[i * width].timing?.repeat?.frequency).toBe(1);
          expect(rows[i * width].syntax?.instructionGraph?.relations?.some(edge => edge.kind === "if" || edge.kind === "when"))
            .not.toBe(true);
        }
        const at = i * width + width - 1, expected = i % 2 ? ["CV", "BID"] : ["C", "QD"];
        expect(fhir[at].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
        expect(fhir[at].timing).toBeUndefined();
        const graph = rows[at].syntax?.instructionGraph;
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: i % 2 ? "when" : "if",
          condition: expect.objectContaining({ text: i % 2 ? "dizzy" : "nausea" }) }));
        expect(graph?.actions[0]?.args).toEqual(expect.arrayContaining(expected.map(normalized =>
          expect.objectContaining({ role: AdviceArgumentRole.Time, normalized }))));
      }
    }
    return observed;
  };
  const pair = run(2), four = run(4), eight = run(8);
  expect(Math.abs((eight.totalAttempted - four.totalAttempted) - 2 * (four.totalAttempted - pair.totalAttempted)))
    .toBeLessThanOrEqual(pair.totalAttempted);
  const original = getMedicationInstructionAction("take")!, unused: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const name = "unreferencedclinicoperation" + i;
    unused[name] = { ...original, code: name, aliases: [name] };
  }
  const extended = run(4, { instructionActionMap: unused });
  expect(extended.attempted).toEqual(four.attempted);
  expect(extended.retained).toEqual(four.retained);
}, 30000);

it.each([
  { name: "keeps an earlier Cadence and later Event on every independently scoped advice Action",
    first: AdviceModality.Should, second: AdviceModality.Should, beforeCadence: false },
  { name: "preserves distinct registered May and Can as independent scoped advice without expanding their combinations",
    first: AdviceModality.May, second: AdviceModality.Can, beforeCadence: false },
  { name: "binds their own preceding Events and following Cadence across independent modal instructions",
    first: AdviceModality.May, second: AdviceModality.Can, beforeCadence: true }
])("$name", ({ first, second, beforeCadence }) => {
  const run = (n: number, options?: ParseOptions) => {
    const left = first + (beforeCadence ? " take before dinner daily if nausea." : " take daily before dinner if nausea.");
    const right = second + (beforeCadence ? " take after breakfast every 2 days when dizzy." :
      " take every 2 days after breakfast when dizzy.");
    const source = Array.from({ length: n }, (_, i) => i % 2 ? right : left).join(" ");
    const observed = observeStrategyWork(() => parseSig(source, options));
    const parsed = observed.result;
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(n);
      for (let i = 0; i < n; i++) {
        const graph = rows[i].syntax?.instructionGraph, alternative = i % 2;
        expect(rows[i].amounts).toBeUndefined();
        expect(rows[i].schedule).toBeUndefined();
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: alternative ? "when" : "if", condition: expect.objectContaining({ text: alternative ? "dizzy" : "nausea" })
        }));
        const times = alternative ? ["recurrence-interval", "CM"] : ["QD", "CV"];
        expect(graph?.actions[0]?.modality).toBe(alternative ? second : first);
        expect(graph?.actions[0]?.args).toEqual(expect.arrayContaining(times.map(normalized =>
          expect.objectContaining({ role: AdviceArgumentRole.Time, normalized }))));
      }
    }
    return observed;
  };
  const pair = run(2), four = run(4), eight = run(8);
  expect(Math.abs((eight.totalAttempted - four.totalAttempted) - 2 * (four.totalAttempted - pair.totalAttempted)))
    .toBeLessThanOrEqual(pair.totalAttempted);
  const original = getMedicationInstructionAction("take")!, unused: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const name = "unreferencedclinicoperation" + i;
    unused[name] = { ...original, code: name, aliases: [name] };
  }
  const extended = run(4, { instructionActionMap: unused });
  expect(extended.attempted).toEqual(four.attempted);
  expect(extended.retained).toEqual(four.retained);
}, 30000);

it("closes each timed dose with its own negative advice before joining independent sentences", () => {
  const drive = getMedicationInstructionAction("drive")!;
  type Warning = { text: string; lemma: string; hours?: number };
  const driving: Warning = { text: "Do not drive", lemma: "drive" };
  const alcohol = { text: "Do not drink alcohol", lemma: "drink" };
  type Group = { dose: string; warnings: Warning[]; amount: number; recurrence: CanonicalRecurrence };
  const day = { period: 1, periodUnit: FhirPeriodUnit.Day };
  const ordinary: Group = { dose: "Take 1 tablet daily", warnings: [driving], amount: 1, recurrence: { ...day, frequency: 1 } };
  const twice: Group = { dose: "Take 2 tablets twice daily", warnings: [alcohol], amount: 2, recurrence: { ...day, frequency: 2 } };
  const read = (parts: Group[], options?: ParseOptions) => {
    const groups = parts.map(p => [p.dose, ...p.warnings.map(w => w.text)]);
    const source = groups.map(group => group.join(". ") + ".").join(" ");
    const observed = observeStrategyWork(() => parseSig(source, options));
    const parsed = observed.result;
    expect(parsed.meta.leftoverText).toBeFalsy();
    const authored = parsed.meta.canonical.course!.stages[0].administrations;
    for (let i = 0; i + 1 < groups.length; i++)
      expect(authored[i].syntax?.raw.text).toBe(groups[i].join(". "));
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      expect(course.stages).toHaveLength(1);
      const rows = course.stages[0].administrations;
      expect(rows).toHaveLength(parts.length);
      let from = 0;
      for (const [i, { amount, recurrence, warnings }] of parts.entries()) {
        expect(rows[i].amounts).toMatchObject([{ quantity: { value: amount, unit: "tab" } }]);
        const { provenance: _, ...actual } = rows[i].schedule!.recurrence!;
        const expected = recurrence.courseLength && input !== parsed.meta.canonical.course
          ? { ...recurrence, courseLength: { value: recurrence.courseLength.value, unit: "days",
            system: "http://unitsofmeasure.org", code: FhirPeriodUnit.Day } }
          : recurrence;
        expect(actual).toEqual(expected);
        expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject(warnings.map(({ text, lemma, hours }) => {
          const start = source.indexOf(text, from), end = start + text.length;
          from = end;
          const duration = hours && { role: "duration", relation: "for", quantity: { value: hours, unit: "h" } };
          return { predicate: { lemma }, polarity: "negate", span: { start, end },
            ...(duration ? { args: [duration] } : {}) };
        }));
      }
    }
    // One local edge per warning and one exterior edge per pair of groups.
    const sentences = groups.reduce((total, group) => total + group.length, 0);
    expect(observed.attempted.independentIntervalFold).toBe(sentences - 1);
    return { observed, sentences };
  };
  const run = (parts: Group[], options?: ParseOptions) => {
    const { observed, sentences } = read(parts, options);
    expect(observed.totalAttempted).toBeLessThanOrEqual(2 * sentences);
    return observed.attempted;
  };
  const both = { ...ordinary, warnings: [driving, alcohol] };
  const timed = { ...ordinary, warnings: [{ ...driving, text: "Do not drive for 8 hours", hours: 8 }] };
  const bedtime = { ...ordinary, dose: "Take 1 tablet at bedtime", recurrence: { anchors: [EventTiming["Before Sleep"]] } };
  const morning = { ...twice, dose: "Take 2 tablets every morning", recurrence: { ...day, anchors: [EventTiming.Morning] } };
  const clock = { ...timed, dose: "Take 3 tablets at 8 am", amount: 3, recurrence: { clocks: ["08:00:00"] } };
  for (const count of [1, 2, 3, 4, 8]) {
    run(Array(count).fill(ordinary));
    run(Array(count).fill(both));
    run(Array(count).fill(timed));
    run(Array(count).fill(bedtime));
  }
  run([bedtime, morning, clock]);
  run([clock, { ...morning, warnings: [alcohol, driving] }, bedtime]);
  run([timed, { ...twice, warnings: [{ ...driving, text: "Do not drive for 4 hours", hours: 4 }] }, timed]);
  run([{ ...ordinary, warnings: Array.from({ length: 8 }, () => [driving, alcohol]).flat() }]);
  run([ordinary, twice, ordinary]);
  run([both, { ...twice, warnings: [{ text: "Do not crush", lemma: "crush" },
    { text: "Do not chew", lemma: "chew" }, alcohol] }, ordinary]);
  const thaiDrive = { text: "ห้ามขับรถ", lemma: "drive" };
  const thai = { ...ordinary, dose: "รับประทาน 1 เม็ด วันละครั้ง", warnings: [thaiDrive] };
  const thaiTwice = { ...twice, dose: "รับประทาน 2 เม็ด วันละ 2 ครั้ง", warnings: [thaiDrive] };
  run([thai, thaiTwice], { locale: "th" });
  const timedThai = { ...thai, warnings: [{ ...thaiDrive, text: "ห้ามขับรถเป็นเวลา 8 ชั่วโมง", hours: 8 }] };
  run([timedThai, thaiTwice, timedThai], { locale: "th" });
  const thaiBedtime = { ...timedThai, dose: "รับประทาน 1 เม็ด ก่อนนอน", recurrence: bedtime.recurrence };
  run([thaiBedtime, { ...thaiTwice, dose: "รับประทาน 2 เม็ด ทุกเช้า", recurrence: morning.recurrence }, thaiBedtime],
    { locale: "th" });
  run([thai, { ...thaiTwice, warnings: [thaiDrive, { text: "ห้ามดื่มสุรา", lemma: "drink" }] }, thai],
    { locale: "th" });

  // The final qualifier belongs to the dose, even when the following
  // warning also has a duration. Keep each distinct schedule intact.
  const dailyBedtime = { ...ordinary, dose: "Take 1 tablet daily at bedtime",
    recurrence: { ...ordinary.recurrence, ...bedtime.recurrence } };
  const threeDays = { courseLength: { value: 3, unit: FhirPeriodUnit.Day } };
  const bounded = { ...twice, dose: "Take 2 tablets twice daily for 3 days",
    recurrence: { ...twice.recurrence, ...threeDays } };
  const dailyClock = { ...clock, dose: "Take 3 tablets daily at 8 am",
    recurrence: { ...ordinary.recurrence, ...clock.recurrence } };
  read([dailyBedtime, bounded, dailyClock]);
  read([{ ...ordinary, dose: "Take 1 tablet daily by mouth" }, bounded,
    { ...dailyBedtime, dose: "Take 1 tablet by mouth daily at bedtime for 3 days",
      recurrence: { ...dailyBedtime.recurrence, ...threeDays } }]);
  const thaiDailyBedtime = { ...timedThai, dose: "รับประทาน 1 เม็ด วันละครั้ง ก่อนนอน",
    recurrence: dailyBedtime.recurrence };
  read([thaiDailyBedtime, { ...thaiTwice, dose: "รับประทาน 2 เม็ด วันละ 2 ครั้ง เป็นเวลา 3 วัน",
    recurrence: bounded.recurrence }, thaiDailyBedtime], { locale: "th" });
  // Compare equal increments of local work without assuming that a
  // qualified dose costs the same as a bare recurrence.
  const attempts = (n: number) => read(Array(n).fill(dailyBedtime)).observed.totalAttempted;
  const two = attempts(2), four = attempts(4);
  expect(attempts(8) - four).toBeLessThanOrEqual(2 * (four - two));

  const parts = [ordinary, { ...ordinary, warnings: [{ text: "Do not pilotcraft", lemma: "pilotcraft" }, alcohol] }, ordinary];
  const instructionActionMap: NonNullable<ParseOptions["instructionActionMap"]> = {
    pilotcraft: { ...drive, code: "pilotcraft", aliases: ["pilotcraft"] }
  };
  const custom = run(parts, { instructionActionMap: { ...instructionActionMap } });
  for (let i = 0; i < 64; i++) {
    const code = "unused-activity-" + i;
    instructionActionMap[code] = { ...drive, code, aliases: [code] };
  }
  expect(run(parts, { instructionActionMap })).toEqual(custom);
}, 30000);

it("shares tied Route and Time proofs without moving a prohibition to another dose", () => {
  const daily = { dose: "Take 1 tablet by mouth daily", amount: 1, frequency: 1, warning: "Do not drive", lemma: "drive" };
  const morning = { ...daily, dose: "Take 2 tablets PO every morning", amount: 2, frequency: undefined,
    warning: "Do not drink alcohol", lemma: "drink", anchors: [EventTiming.Morning] };
  type Group = Omit<typeof daily, "frequency"> & { frequency?: number; anchors?: EventTiming[] };
  const run = (groups: Group[], locale: "en" | "th") => {
    const source = groups.map(g => g.dose + ". " + g.warning + ".").join(" ");
    const work = observeStrategyWork(() => parseSig(source, { locale }));
    const parsed = work.result;
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(work.attempted.independentIntervalFold).toBe(2 * groups.length - 1);
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      expect(course.stages).toHaveLength(1);
      const rows = course.stages[0].administrations;
      expect(rows).toHaveLength(groups.length);
      let from = 0;
      for (const [i, g] of groups.entries()) {
        const start = source.indexOf(g.warning, from), end = start + g.warning.length;
        from = end;
        expect(rows[i].amounts).toMatchObject([{ quantity: { value: g.amount, unit: "tab" } }]);
        expect(rows[i].route?.coding?.[0]?.code).toBe("26643006");
        const { provenance: _, ...actual } = rows[i].schedule!.recurrence!;
        expect(actual).toEqual({ frequency: g.frequency, period: 1, periodUnit: "d", anchors: g.anchors });
        expect(rows[i].syntax?.instructionGraph?.actions).toMatchObject([
          { predicate: { lemma: g.lemma }, polarity: "negate", span: { start, end } }
        ]);
      }
    }
    return work.totalAttempted;
  };
  const single = run([daily], "en");
  for (const count of [2, 3, 4, 8]) expect(run(Array(count).fill(daily), "en")).toBeLessThanOrEqual(count * single);
  run([daily, morning, daily], "en");
  const thai = { ...daily, dose: "รับประทาน 1 เม็ด ทางปาก วันละครั้ง", warning: "ห้ามขับรถ" };
  run([thai, { ...thai, dose: "รับประทาน 2 เม็ด ทางปาก วันละ 2 ครั้ง", amount: 2, frequency: 2,
    warning: "ห้ามดื่มสุรา", lemma: "drink" }, thai], "th");
}, 30000);
