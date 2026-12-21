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

it("repeated two-phase tapers at 1/2/4/8 retain every measured phase with linear fold work", () => {
  let previousAttempts = 0;
  let previousCalls = 0;
  for (const count of [1, 2, 4, 8]) {
    const source = Array.from({ length: count }, () =>
      "Take 2 tablets daily for 3 days, then 1 tablet daily for 3 days.").join(" ");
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
    for (const form of forms) {
      const course = importCanonicalCourse(form);
      expect(course.stages).toHaveLength(2);
      for (let stage = 0; stage < 2; stage++) {
        const administrations = course.stages[stage].administrations;
        expect(administrations).toHaveLength(count);
        for (const administration of administrations) {
          expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: stage === 0 ? 2 : 1, unit: "tab" });
          expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          expect(administration.schedule?.recurrence?.courseLength?.value).toBe(3);
        }
      }
    }
    expect(run.attempts.independentIntervalFold).toBeGreaterThan(0);
    expect(run.retained.independentIntervalFold).toBe(run.attempts.independentIntervalFold);
    expect(run.totalRetained).toBeLessThanOrEqual(run.totalAttempts);
    if (previousAttempts) {
      expect(run.totalAttempts).toBeLessThanOrEqual(2 * previousAttempts + 1);
      expect(run.calls.independentIntervalFold).toBeLessThanOrEqual(2 * previousCalls + 1);
    }
    previousAttempts = run.totalAttempts;
    previousCalls = run.calls.independentIntervalFold;
  }
});

it("repeated prohibited advice reaches the registered querySupportWake caller with complete output", () => {
  const source = Array.from({ length: 4 }, () => "Take 1 tablet daily. Do not drive.").join(" ");
  const run = strategyAttempts(() => parseSig(source));
  const parsed = run.result;
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.meta.canonical.clauses).toHaveLength(4);
  // Closed postposed warnings now fold with each timed dose.
  expect(run.attempts.independentIntervalFold).toBeGreaterThan(0);
  expect(run.retained.independentIntervalFold).toBe(run.attempts.independentIntervalFold);
  const forms = [
    parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))
  ];
  for (const form of forms) {
    const course = importCanonicalCourse(form);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(4);
    for (const administration of course.stages[0].administrations) {
      expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(administration.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "drive" }, polarity: "negate" }
      ]);
    }
  }

  // A fronted warning keeps scope open and requires the real receiver and wake callbacks.
  const open = strategyAttempts(() => parseSig(
    "Do not drive. Take 1 tablet twice daily. Do not drink alcohol. Take 2 tablets daily. Do not chew."
  ));
  expect(open.result.meta.leftoverText).toBeUndefined();
  expect(open.attempts.receiverRoleDelta).toBeGreaterThan(0);
  expect(open.calls.querySupportWake).toBeGreaterThan(0);
  expect(open.attempts.querySupportWake).toBeGreaterThan(0);
  expect(open.retained.querySupportWake).toBe(open.attempts.querySupportWake);
  const result = open.result;
  for (const form of [
    result.meta.canonical.course!,
    JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course)))
  ]) {
    const course = importCanonicalCourse(form);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (const [index, value, frequency, warnings] of [
      [0, 1, 2, ["drive", "drink"]], [1, 2, 1, ["chew"]]
    ] as const) {
      const row = rows[index];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value, unit: "tab" });
      expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(row.syntax?.instructionGraph?.actions).toMatchObject(
        warnings.map(lemma => ({ predicate: { lemma }, polarity: "negate" }))
      );
    }
  }
});
