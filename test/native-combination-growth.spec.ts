import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { DaughterRoleRows } from "../src/hpsg/daughter-role-incidence";
import {
  nativeCombinationStrategies,
  requireNativePairProof,
  type NativeCombinationStrategy,
  type NativePairProof
} from "../src/hpsg/native-combination-registry";

/** Every registry strategy needs a direct growth case below. The build
 * checker parses this declaration and fails when the registry gains a
 * strategy without coverage, or this list becomes stale. */
export const nativeCombinationGrowthCoverage: readonly NativeCombinationStrategy[] = [
  "scheduledPositionRelation",
  "correlatedArmDelta",
  "independentIntervalFold",
  "receiverRoleDelta",
  "singletonReceiverDelta",
  "declaredReceiverDelta",
  "observedReceiverPair",
  "querySupportWake",
  "querySourceDelta"
];

function unionSize(seen: Set<string>, next: string): void {
  expect(seen.has(next), "pair visited more than once: " + next).toBe(false);
  seen.add(next);
}

it("declares growth coverage and contract metadata for every registry strategy", () => {
  const names = Object.keys(nativeCombinationStrategies).sort();
  expect([...nativeCombinationGrowthCoverage].sort()).toEqual(names);
  for (const name of nativeCombinationGrowthCoverage) {
    const strategy = nativeCombinationStrategies[name];
    expect(strategy.partners.trim()).toBeTruthy();
    expect(strategy.distinction.trim()).toBeTruthy();
    expect(strategy.sharing.trim()).toBeTruthy();
    expect(strategy.growth.trim()).toBeTruthy();
    expect(typeof strategy.run).toBe("function");
  }
});

it("scheduledPositionRelation keeps one typed receipt per authored connector", () => {
  const range = (start: number, end: number) => ({ start, end });
  let attempted = 0, retained = 0;
  for (const width of [1, 2, 4, 8]) {
    for (let i = 0; i < width; i++) {
      const before = range(i * 12, i * 12 + 4);
      const connector = range(i * 12 + 4, i * 12 + 8);
      const after = range(i * 12 + 8, i * 12 + 12);
      for (const [coordination, kind] of [["conjunction", "together"], ["disjunction", "choose"]] as const) {
        const selection = nativeCombinationStrategies.scheduledPositionRelation.run(
          before, after, { coordination, sourceRange: connector });
        attempted++;
        if (selection) {
          retained++;
          expect(selection).toEqual({ kind, range: connector });
        }
      }
      // Rejected combinations never create a typed position", and do not
      // retain a relation for downstream expansion.
      expect(nativeCombinationStrategies.scheduledPositionRelation.run(
        before, after, { coordination: "conjunction", sourceRange: connector, implicit: true })).toBeUndefined();
      expect(nativeCombinationStrategies.scheduledPositionRelation.run(
        before, after, { coordination: "conjunction", sourceRange: range(i * 12 + 9, i * 12 + 10) })).toBeUndefined();
      expect(nativeCombinationStrategies.scheduledPositionRelation.run(
        range(i * 12, i * 12 + 9), after, { coordination: "conjunction", sourceRange: connector })).toBeUndefined();
      expect(nativeCombinationStrategies.scheduledPositionRelation.run(before, after)).toBeUndefined();
    }
  }
  expect(attempted).toBe(2 * (1 + 2 + 4 + 8));
  expect(retained).toBe(attempted);
});

it("independentIntervalFold visits each new balanced internal edge exactly once", () => {
  function fold(count: number, failAt?: number) {
    const seen = new Set<string>(), splits = new Set<number>();
    let attempted = 0, retained = 0;
    const result = nativeCombinationStrategies.independentIntervalFold.run(count, (first, split, end) => {
      attempted++;
      unionSize(seen, first + ":" + split + ":" + end);
      splits.add(split);
      if (failAt !== undefined && attempted === failAt) return false;
      retained++;
      return true;
    });
    return { result, attempted, retained, seen, splits };
  }
  for (const count of [1, 2, 3, 4, 6, 8]) {
    const current = fold(count);
    expect(current.result).toBe(true);
    expect(current.attempted).toBe(count - 1);
    expect(current.retained).toBe(count - 1);
    expect(current.seen.size).toBe(count - 1);
    expect([...current.splits].sort((a, b) => a - b))
      .toEqual(Array.from({ length: count - 1 }, (_, i) => i + 1));
  }
  for (const count of [0, 1]) {
    const empty = fold(count);
    expect(empty.result).toBe(true);
    expect(empty.attempted).toBe(0);
    expect(empty.retained).toBe(0);
  }
  // A failed local join stops the fold without retaining later combinations.
  const failed = fold(8, 3);
  expect(failed.result).toBe(false);
  expect(failed.attempted).toBe(3);
  expect(failed.retained).toBe(2);
});

it("correlatedArmDelta enumerates only unseen arm tuples while repeated and ambiguous axes grow", () => {
  // Single repeated axis: each increment emits only the appended positions.
  let previous = 0, totalVisited = 0;
  for (const total of [1, 2, 4, 8]) {
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    const stopped = nativeCombinationStrategies.correlatedArmDelta.run([previous], [total], positions => {
      attempted++;
      unionSize(seen, positions.join(":"));
      expect(positions[0]).toBeGreaterThanOrEqual(previous);
      expect(positions[0]).toBeLessThan(total);
      retained++;
      return false;
    });
    expect(stopped).toBe(false);
    expect(attempted).toBe(total - previous);
    expect(retained).toBe(attempted);
    totalVisited += retained;
    previous = total;
  }
  expect(totalVisited).toBe(8);

  // Ambiguous correlated axes: delta equals the growth of the product, not
  // the product replayed on every increment.
  const lengths = [1, 1];
  let previousProduct = 1, lastProduct = 1;
  const union = new Set<string>();
  for (const total of [2, 4, 8]) {
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    const stopped = nativeCombinationStrategies.correlatedArmDelta.run(lengths, [total, total], positions => {
      attempted++;
      unionSize(seen, positions.join(":"));
      union.add(positions.join(":"));
      retained++;
      return false;
    });
    expect(stopped).toBe(false);
    const nextProduct = total * total;
    expect(attempted).toBe(nextProduct - lastProduct);
    expect(retained).toBe(attempted);
    lengths[0] = total;
    lengths[1] = total;
    lastProduct = nextProduct;
    previousProduct = nextProduct;
  }
  expect(previousProduct).toBe(64);
  expect(union.size).toBe(64 - 1);

  // An unchanged cut is empty; an accepted first tuple stops further work.
  let repeated = 0;
  expect(nativeCombinationStrategies.correlatedArmDelta.run([8], [8], () => {
    repeated++;
    return false;
  })).toBe(false);
  expect(repeated).toBe(0);
  let early = 0;
  expect(nativeCombinationStrategies.correlatedArmDelta.run([0, 0], [2, 2], positions => {
    early++;
    expect(positions).toEqual([0, 0]);
    return true;
  })).toBe(true);
  expect(early).toBe(1);
  let empty = 0;
  expect(nativeCombinationStrategies.correlatedArmDelta.run([], [], () => {
    empty++;
    return false;
  })).toBe(false);
  expect(empty).toBe(0);
});

it("receiverRoleDelta delivers each overlapping new pair once, including ambiguous multi-role rows", () => {
  const leftMasks = [1, 2, 3, 1, 2, 3, 1, 2], rightMasks = [1, 2, 3, 2, 1, 3, 2, 1];
  const left = new DaughterRoleRows(), right = new DaughterRoleRows();
  const expectedMatching = (
    oldLeft: number, oldRight: number, newLeft: number, newRight: number
  ) => {
    let count = 0;
    for (let i = oldLeft; i < newLeft; i++)
      for (let j = 0; j < newRight; j++) if (leftMasks[i] & rightMasks[j]) count++;
    for (let i = 0; i < oldLeft; i++)
      for (let j = oldRight; j < newRight; j++) if (leftMasks[i] & rightMasks[j]) count++;
    return count;
  };
  let oldLeft = 0, oldRight = 0, totalRetained = 0;
  const union = new Set<string>();
  for (const size of [1, 2, 4, 8]) {
    left.extend(size, i => leftMasks[i]);
    right.extend(size, i => rightMasks[i]);
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    nativeCombinationStrategies.receiverRoleDelta.run(left, right,
      { oldLeft, oldRight, newLeft: size, newRight: size },
      (proof: NativePairProof<"receiver">, i: number, j: number) => {
        requireNativePairProof(proof, "receiver");
        attempted++;
        expect((leftMasks[i] & rightMasks[j]) !== 0, "disjoint roles were enumerated").toBe(true);
        unionSize(seen, i + ":" + j);
        union.add(i + ":" + j);
        retained++;
      });
    expect(attempted).toBe(expectedMatching(oldLeft, oldRight, size, size));
    expect(retained).toBe(attempted);
    totalRetained += retained;
    oldLeft = size;
    oldRight = size;
  }
  expect(totalRetained).toBe(union.size);

  // Disjoint role vocabularies produce no work, and an unchanged cut is empty.
  const disjointLeft = new DaughterRoleRows(), disjointRight = new DaughterRoleRows();
  disjointLeft.extend(8, () => 1);
  disjointRight.extend(8, () => 2);
  let disjointVisits = 0;
  nativeCombinationStrategies.receiverRoleDelta.run(disjointLeft, disjointRight,
    { oldLeft: 0, oldRight: 0, newLeft: 8, newRight: 8 }, () => { disjointVisits++; });
  expect(disjointVisits).toBe(0);
  let unchanged = 0;
  nativeCombinationStrategies.receiverRoleDelta.run(left, right,
    { oldLeft: 8, oldRight: 8, newLeft: 8, newRight: 8 }, () => { unchanged++; });
  expect(unchanged).toBe(0);
});

it("singletonReceiverDelta emits only the growing axis and rejects an ambiguous two-axis product", () => {
  let previous = 0, total = 0;
  const visited = new Set<string>();
  for (const size of [1, 2, 4, 8]) {
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    nativeCombinationStrategies.singletonReceiverDelta.run(
      { oldLeft: 1, oldRight: previous, newLeft: 1, newRight: size },
      (proof: NativePairProof<"receiver">, i: number, j: number) => {
        requireNativePairProof(proof, "receiver");
        attempted++;
        expect(i).toBe(0);
        expect(j).toBeGreaterThanOrEqual(previous);
        expect(j).toBeLessThan(size);
        unionSize(seen, i + ":" + j);
        visited.add(i + ":" + j);
        retained++;
      });
    expect(attempted).toBe(size - previous);
    expect(retained).toBe(attempted);
    total += retained;
    previous = size;
  }
  expect(total).toBe(8);
  expect(visited.size).toBe(8);
  // The opposite fixed axis has the same linear contract.
  let opposite = 0;
  nativeCombinationStrategies.singletonReceiverDelta.run(
    { oldLeft: 2, oldRight: 1, newLeft: 5, newRight: 1 }, () => { opposite++; });
  expect(opposite).toBe(3);
  // An ambiguous two-axis receiver cannot pretend both axes are singleton.
  expect(() => nativeCombinationStrategies.singletonReceiverDelta.run(
    { oldLeft: 0, oldRight: 0, newLeft: 2, newRight: 2 }, () => {})).toThrowError(/singleton receiver/);
});

it("declaredReceiverDelta visits each output-sensitive new pair once without replaying old rectangles", () => {
  const cuts = [[1, 1], [2, 2], [4, 4], [8, 8]] as const;
  const union = new Set<string>();
  let oldLeft = 0, oldRight = 0, totalRetained = 0;
  for (const [newLeft, newRight] of cuts) {
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    nativeCombinationStrategies.declaredReceiverDelta.run(
      { oldLeft, oldRight, newLeft, newRight },
      (proof: NativePairProof<"receiver">, i: number, j: number) => {
        requireNativePairProof(proof, "receiver");
        attempted++;
        unionSize(seen, i + ":" + j);
        union.add(i + ":" + j);
        expect(i < newLeft && j < newRight).toBe(true);
        expect(i >= oldLeft || j >= oldRight).toBe(true);
        retained++;
      });
    const expected = newLeft * newRight - oldLeft * oldRight;
    expect(attempted).toBe(expected);
    expect(retained).toBe(attempted);
    totalRetained += retained;
    oldLeft = newLeft;
    oldRight = newRight;
  }
  expect(totalRetained).toBe(64);
  expect(union.size).toBe(64);
  let repeated = 0;
  nativeCombinationStrategies.declaredReceiverDelta.run(
    { oldLeft: 8, oldRight: 8, newLeft: 8, newRight: 8 }, () => { repeated++; });
  expect(repeated).toBe(0);
  let skewAttempted = 0;
  nativeCombinationStrategies.declaredReceiverDelta.run(
    { oldLeft: 2, oldRight: 1, newLeft: 5, newRight: 3 }, () => { skewAttempted++; });
  expect(skewAttempted).toBe(5 * 3 - 2 * 1);
});

it("observedReceiverPair and querySupportWake retain one provenance-checked operation each", () => {
  let receiverVisits = 0, wakeVisits = 0;
  for (const count of [1, 2, 4, 8]) {
    for (let i = 0; i < count; i++) {
      nativeCombinationStrategies.observedReceiverPair.run((proof: NativePairProof<"receiver">) => {
        requireNativePairProof(proof, "receiver");
        expect(() => requireNativePairProof(
          proof as unknown as NativePairProof<"query">, "query")).toThrowError(/native query combination proof/);
        receiverVisits++;
      });
      nativeCombinationStrategies.querySupportWake.run((proof: NativePairProof<"query">) => {
        requireNativePairProof(proof, "query");
        expect(() => requireNativePairProof(
          proof as unknown as NativePairProof<"receiver">, "receiver")).toThrowError(/native receiver combination proof/);
        wakeVisits++;
      });
    }
  }
  expect(receiverVisits).toBe(15);
  expect(wakeVisits).toBe(15);
});

it("querySourceDelta preserves row/support identity and does not replay old source pairs", () => {
  const leftRows = ["L0", "L1", "L2", "L3", "L4", "L5", "L6", "L7"].map(id => ({ id, dose: 1 }));
  const rightRows = ["R0", "R1", "R2", "R3", "R4", "R5", "R6", "R7"].map(id => ({ id, dose: 1 }));
  const leftSupport = leftRows.map(row => ({ support: "s-" + row.id }));
  const rightSupport = rightRows.map(row => ({ support: "s-" + row.id }));
  const cuts = [[1, 1], [2, 2], [4, 4], [8, 8]] as const;
  let oldLeft = 0, oldRight = 0, totalRetained = 0;
  const union = new Set<string>();
  for (const [newLeft, newRight] of cuts) {
    const seen = new Set<string>();
    let attempted = 0, retained = 0;
    nativeCombinationStrategies.querySourceDelta.run(
      { rows: leftRows, support: leftSupport },
      { rows: rightRows, support: rightSupport },
      { oldLeft, oldRight, newLeft, newRight },
      (proof, leftRow, rightRow, leftProof, rightProof) => {
        requireNativePairProof(proof, "query");
        attempted++;
        expect(leftRow).toBe(leftRows[Number(leftRow.id.slice(1))]);
        expect(rightRow).toBe(rightRows[Number(rightRow.id.slice(1))]);
        expect(leftProof).toBe(leftSupport[Number(leftRow.id.slice(1))]);
        expect(rightProof).toBe(rightSupport[Number(rightRow.id.slice(1))]);
        const key = leftRow.id + ":" + rightRow.id;
        unionSize(seen, key);
        union.add(key);
        retained++;
      });
    expect(attempted).toBe(newLeft * newRight - oldLeft * oldRight);
    expect(retained).toBe(attempted);
    totalRetained += retained;
    oldLeft = newLeft;
    oldRight = newRight;
  }
  expect(totalRetained).toBe(64);
  expect(union.size).toBe(64);
  let repeated = 0;
  nativeCombinationStrategies.querySourceDelta.run(
    { rows: leftRows, support: leftSupport },
    { rows: rightRows, support: rightSupport },
    { oldLeft: 8, oldRight: 8, newLeft: 8, newRight: 8 },
    () => { repeated++; });
  expect(repeated).toBe(0);
});

/** Complete outputs must retain every authored phase and dose in canonical,
 * both current FHIR exports and the R5 projection. A fragment-only or
 * leftover-producing parse cannot pass the growth suite. */
function assertCompleteCourse(
  source: string,
  expectedStages: readonly (readonly number[])[],
  check?: (stages: ReturnType<typeof importCanonicalCourse>["stages"]) => void
) {
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  const forms = [
    result.meta.canonical.course!,
    JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course)))
  ];
  for (const form of forms) {
    const course = importCanonicalCourse(form);
    expect(course.stages.map(stage => stage.administrations.length)).toEqual(
      expectedStages.map(stage => stage.length));
    for (let i = 0; i < expectedStages.length; i++) {
      expect(course.stages[i].administrations.map(member => member.amounts?.[0]?.quantity?.value))
        .toEqual([...expectedStages[i]]);
    }
    check?.(course.stages);
  }
  return result;
}

function strategyAttempts<T>(run: () => T): {
  result: T;
  calls: Record<NativeCombinationStrategy, number>;
  attempts: Record<NativeCombinationStrategy, number>;
  retained: Record<NativeCombinationStrategy, number>;
  totalAttempts: number;
  totalRetained: number;
} {
  const zero = () => Object.fromEntries(
    nativeCombinationGrowthCoverage.map(name => [name, 0])) as Record<NativeCombinationStrategy, number>;
  const calls = zero(), attempts = zero(), retained = zero();
  const restore: { name: NativeCombinationStrategy; run: unknown }[] = [];
  for (const name of nativeCombinationGrowthCoverage) {
    const strategy = nativeCombinationStrategies[name] as {
      run: (...args: any[]) => unknown;
    };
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
    return { result, calls, attempts, retained,
      totalAttempts: Object.values(attempts).reduce((sum, count) => sum + count, 0),
      totalRetained: Object.values(retained).reduce((sum, count) => sum + count, 0) };
  } finally {
    for (const { name, run: original } of restore)
      (nativeCombinationStrategies[name] as { run: unknown }).run = original;
  }
}

it("repeated measured phases at 1/2/4/8 retain every authored stage with linear pair work", () => {
  // The rejected baseline at 8 repeats was 102754 singleton + 67912 role +
  // 81401 correlated callbacks. The linear budget here is far below that.
  for (const count of [1, 2, 4, 8]) {
    const source = Array.from({ length: count }, (_, i) =>
      `${(i % 3) + 1} tablets every morning for ${(i % 2) + 2} days`).join(" then ");
    const expectedStages = Array.from({ length: count }, (_, i) => [(i % 3) + 1]);
    const run = strategyAttempts(() => assertCompleteCourse(source, expectedStages, stages => {
      for (const stage of stages) {
        expect(stage.administrations[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      }
    }));
    expect(run.result.meta.canonical.clauses.length).toBeGreaterThan(0);
    expect(run.totalAttempts).toBeLessThanOrEqual(source.length * 4);
    expect(run.totalRetained).toBeLessThanOrEqual(run.totalAttempts);
    if (count === 1) {
      // The single measured phase exercises the real receiver, arm and query
      // callers, not only the interval fold.
      expect(run.attempts.correlatedArmDelta).toBeGreaterThan(0);
      expect(run.attempts.singletonReceiverDelta).toBeGreaterThan(0);
      expect(run.attempts.observedReceiverPair).toBeGreaterThan(0);
      expect(run.attempts.querySourceDelta).toBeGreaterThan(0);
    } else {
      expect(run.attempts.correlatedArmDelta).toBe(0);
      expect(run.attempts.singletonReceiverDelta).toBe(0);
      expect(run.attempts.observedReceiverPair).toBe(0);
      expect(run.attempts.querySourceDelta).toBe(0);
      expect(run.calls.independentIntervalFold).toBeLessThanOrEqual(count);
    }
  }
});

it("bounded repeated phases at 2/4/8 retain both measured positions and their amounts with linear pair work", () => {
  for (const count of [2, 4, 8]) {
    const source = Array.from({ length: count }, (_, phase) =>
      "Take " + (phase % 2 + 1) + " tablets at " + (phase % 4 + 7) +
      " am and 1 tablet at 8 pm for " + (phase % 3 + 1) + " days").join("; then ") + ".";
    const expectedStages = Array.from({ length: count }, (_, phase) =>
      phase % 2 === 0 ? [1] : [2, 1]);
    const run = strategyAttempts(() => assertCompleteCourse(source, expectedStages, stages => {
      for (let i = 0; i < stages.length; i++) {
        const morning = String(i % 4 + 7).padStart(2, "0") + ":00:00";
        const members = stages[i].administrations;
        if (i % 2 === 0) expect(members[0].schedule?.recurrence?.clocks).toEqual([morning, "20:00:00"]);
        else expect(members.map(member => member.schedule?.recurrence?.clocks))
          .toEqual([[morning], ["20:00:00"]]);
      }
    }));
    expect(run.result.meta.canonical.clauses.length).toBeGreaterThan(0);
    expect(run.totalAttempts).toBeLessThanOrEqual(source.length * 4);
    expect(run.totalRetained).toBeLessThanOrEqual(run.totalAttempts);
    expect(run.attempts.independentIntervalFold).toBeLessThanOrEqual(2 * (count - 1));
    expect(run.retained.independentIntervalFold).toBe(run.attempts.independentIntervalFold);
  }
});

it("ambiguous choice clauses at 1/2/4/8 retain every alternative without runaway pair work", () => {
  for (const count of [1, 2, 4, 8]) {
    const source = "Take 1 tablet at 8 am" + Array.from({ length: count }, (_, i) =>
      i % 2 ? " or take 2 tablets at 8 pm" : " or take 1 tablet at 9 am").join("") + ".";
    const expectedAmounts = [1, ...Array.from({ length: count }, (_, i) => i % 2 ? 2 : 1)];
    const run = strategyAttempts(() => assertCompleteCourse(source, [expectedAmounts]));
    expect(run.result.meta.canonical.clauses.length).toBeGreaterThan(0);
    expect(run.totalAttempts).toBeLessThanOrEqual(source.length * 4);
    expect(run.totalRetained).toBeLessThanOrEqual(run.totalAttempts);
  }
});
