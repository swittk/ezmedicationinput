import { expect, it } from "vitest";
import { parseSig } from "../src";
import { nativeCombinationStrategies } from "../src/hpsg/native-combination-registry";

type StrategyName = keyof typeof nativeCombinationStrategies;
const strategyNames = Object.keys(nativeCombinationStrategies) as StrategyName[];

/** Observe every registered strategy method during a real parse. */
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
    return { result: run(), calls, attempts, retained };
  } finally {
    for (const { name, run: original } of restore)
      (nativeCombinationStrategies[name] as { run: unknown }).run = original;
  }
}

it("reaches every native-parse strategy declared by the registry with no leftover output", () => {
  const coverage = new Map(strategyNames.map(name => [name, nativeCombinationStrategies[name].coverage]));
  for (const name of strategyNames)
    expect(["native-parse", "direct-unit-only"], name).toContain(coverage.get(name));
  const observed = new Set<StrategyName>();
  const fixtures = [
    "Take 1 tablet in the morning or in the evening.",
    "Take 2 tablets daily for 3 days, then 1 tablet daily for 3 days.",
    "Do not drive. Take 1 tablet twice daily. Do not drink alcohol. Take 2 tablets daily. Do not chew.",
    Array.from({ length: 4 }, () => "Take 1 tablet daily. Do not drive.").join(" ")
  ];
  for (const input of fixtures) {
    const run = strategyAttempts(() => parseSig(input));
    expect(run.result.meta.leftoverText).toBeUndefined();
    for (const name of strategyNames) if (run.attempts[name] > 0) observed.add(name);
  }
  for (const name of strategyNames) {
    if (coverage.get(name) === "native-parse") {
      expect(observed.has(name), name + " is declared native-parse but no real parse reached it").toBe(true);
    } else if (!observed.has(name)) {
      expect(coverage.get(name), name + " has no real-parser caller and must be declared direct-unit-only")
        .toBe("direct-unit-only");
    }
  }
});
