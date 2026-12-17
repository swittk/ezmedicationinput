import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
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
