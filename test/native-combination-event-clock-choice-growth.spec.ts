import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { nativeCombinationStrategies } from "../src/hpsg/native-combination-registry";

type StrategyName = keyof typeof nativeCombinationStrategies;
const strategyNames = Object.keys(nativeCombinationStrategies) as StrategyName[];

/** Observe every registered strategy method during a real parse. Attempts
 * count delivered pairs; retention counts pairs accepted by the callback. */
function strategyAttempts<T>(run: () => T) {
  const zero = () => Object.fromEntries(strategyNames.map(name => [name, 0])) as Record<StrategyName, number>;
  const calls = zero(), attempts = zero(), retained = zero();
  const restore: { name: StrategyName; run: unknown }[] = [];
  for (const name of strategyNames) {
    const strategy = nativeCombinationStrategies[name] as { run: (...args: any[]) => unknown };
    const original = strategy.run;
    restore.push({ name, run: original });
    strategy.run = function (this: unknown, ...args: any[]) {
      calls[name]++;
      if (name === "scheduledPositionRelation") {
        attempts[name]++;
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
          attempts[name]++;
          const outcome = callback.apply(this, callbackArgs);
          if (name !== "independentIntervalFold" || outcome === true) retained[name]++;
          return outcome;
        };
      }
      return original.apply(this, args);
    };
  }
  try {
    const result = run();
    const sum = (values: Record<StrategyName, number>) =>
      Object.values(values).reduce((total, value) => total + value, 0);
    return { result, calls, attempts, retained, totalAttempts: sum(attempts), totalRetained: sum(retained) };
  } finally {
    for (const { name, run: original } of restore)
      (nativeCombinationStrategies[name] as { run: unknown }).run = original;
  }
}

it("keeps repeated Event/Clock disjunctions complete with linear registered work at 1/2/4/8", () => {
  const attemptsByCount = new Map<number, number>();
  for (const count of [1, 2, 4, 8]) {
    const source = Array.from({ length: count }, () =>
      "Take 1 tablet in the morning or at 8 pm.").join(" ");
    const run = strategyAttempts(() => parseSig(source));
    const parsed = run.result;
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses).toHaveLength(2 * count);
    const forms = [
      parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))
    ];
    for (let formIndex = 0; formIndex < forms.length; formIndex++) {
      const course = importCanonicalCourse(forms[formIndex]);
      expect(course.stages).toHaveLength(1);
      const administrations = course.stages[0].administrations;
      expect(administrations).toHaveLength(2 * count);
      for (let index = 0; index < count; index++) {
        const morning = administrations[2 * index], evening = administrations[2 * index + 1];
        expect(morning.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(evening.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(morning.schedule?.recurrence?.anchors).toEqual(["MORN"]);
        expect(morning.schedule?.recurrence?.clocks).toBeUndefined();
        expect(evening.schedule?.recurrence?.anchors).toBeUndefined();
        expect(evening.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        if (formIndex === 0) {
          expect(morning.choice?.groupId).toBeTruthy();
          expect(evening.choice?.groupId).toBe(morning.choice?.groupId);
          expect(evening.choice?.branchId).not.toBe(morning.choice?.branchId);
        }
      }
    }
    expect(run.attempts.correlatedArmDelta).toBeGreaterThan(0);
    expect(run.attempts.singletonReceiverDelta).toBeGreaterThan(0);
    expect(run.attempts.observedReceiverPair).toBeGreaterThan(0);
    expect(run.attempts.querySourceDelta).toBeGreaterThan(0);
    if (count > 1) {
      expect(run.attempts.independentIntervalFold).toBeGreaterThan(0);
      expect(run.attempts.independentIntervalFold).toBeLessThanOrEqual(count);
    }
    expect(run.totalRetained).toBeLessThanOrEqual(run.totalAttempts);
    attemptsByCount.set(count, run.totalAttempts);
  }
  // The single-clause path has a different startup cost; compare the
  // repeated intervals from 2->4 and 4->8 without fixing that intercept.
  const attempts2 = attemptsByCount.get(2)!, attempts4 = attemptsByCount.get(4)!;
  const attempts8 = attemptsByCount.get(8)!;
  expect(attempts8 - attempts4).toBeLessThanOrEqual(2 * (attempts4 - attempts2) + 1);
});
