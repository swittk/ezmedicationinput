import { expect, it } from "vitest";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import type { HpsgSign } from "../src/hpsg/signature";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

type SuffixProof = (from: number) => boolean;

// Instrument only original inventory-slot reads. Values remain the actual
// registered native signs; neither the classifier nor its proof is replaced.
function observedInventory(initial: readonly HpsgSign[]) {
  const signs: HpsgSign[] = [], reads: number[] = [];
  function append(...values: HpsgSign[]) {
    for (const sign of values) {
      const index = signs.length;
      Object.defineProperty(signs, index, { enumerable: true, configurable: true,
        get() { reads.push(index); return sign; } });
    }
  }
  append(...initial);
  return { signs, reads, append };
}

function fixture() {
  const f = nativeIndependentOwnerReadings();
  const production = UNIFY_ADJACENT.restricted!, ranking = production.ranking!;
  const lower = f.bodies[0].absent, upper = f.arms[0].root, equal = f.arms[1].root;
  const excluded = f.connectors[0], otherExcluded = f.bodies[0].articleSite;
  const contribution = (sign: HpsgSign) => {
    const active = production.classify(f.context, sign, 0);
    return active && ranking.featureBound!(active);
  };
  const low = contribution(lower), high = contribution(upper);
  expect(low).toBeTypeOf("number");
  expect(high).toBeGreaterThan(low!);
  expect(contribution(equal)).toBe(high);
  expect(equal).not.toBe(upper);
  expect(contribution(excluded)).toBeUndefined();
  expect(contribution(otherExcluded)).toBeUndefined();
  function capture(signs: readonly HpsgSign[]) {
    let unchanged: SuffixProof | undefined;
    const bound = ranking.memberFeatures(f.context, signs, proof => { unchanged = proof; });
    expect(unchanged).toBeTypeOf("function");
    return { bound, unchanged: unchanged! };
  }
  return { ...f, ranking, lower, upper, equal, excluded, otherExcluded, low: low!, high: high!, capture };
}

it("retains the real Action rank over only appended lower, equal, and excluded inputs", () => {
  const f = fixture(), inventory = observedInventory([f.upper, f.lower]);
  const proof = f.capture(inventory.signs);
  expect(proof.bound).toBe(f.high);
  expect(inventory.reads).toEqual([0, 1]);
  inventory.reads.length = 0;
  const from = inventory.signs.length;
  inventory.append(f.lower, f.equal, f.excluded);
  expect(proof.unchanged(from)).toBe(true);
  expect(inventory.reads).toEqual([2, 3, 4]);
  inventory.reads.length = 0;
  expect(proof.unchanged(inventory.signs.length)).toBe(true);
  expect(inventory.reads).toEqual([]);
});

it("rejects a retained finite bound when an actual appended Action contributes a higher rank", () => {
  const f = fixture(), inventory = observedInventory([f.lower]);
  const proof = f.capture(inventory.signs);
  expect(proof.bound).toBe(f.low);
  inventory.reads.length = 0;
  inventory.append(f.excluded, f.upper);
  expect(proof.unchanged(1)).toBe(false);
  expect(inventory.reads).toEqual([1, 2]);
  // A false suffix proof cannot silently keep the previous finite bound.
  expect(f.ranking.memberFeatures(f.context, inventory.signs)).toBe(f.high);
});

it("retains a declined Action rank only while actual appended sources remain excluded", () => {
  const f = fixture(), inventory = observedInventory([f.excluded]);
  const proof = f.capture(inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.reads.length = 0;
  inventory.append(f.otherExcluded);
  expect(proof.unchanged(1)).toBe(true);
  expect(inventory.reads).toEqual([1]);
  inventory.reads.length = 0;
  inventory.append(f.lower);
  expect(proof.unchanged(2)).toBe(false);
  expect(inventory.reads).toEqual([2]);
  expect(f.ranking.memberFeatures(f.context, inventory.signs)).toBe(f.low);
});

it("compares only the exact old and replacement Action rank contributions", () => {
  const f = fixture(), same = f.ranking.sameMemberRankInput!;
  expect(same).toBeTypeOf("function");
  // Equal-interface native readings retain distinct actual Site owners.
  expect(f.arms[0].owner).not.toBe(f.arms[1].owner);
  expect(same(f.upper, f.equal, f.context, f.high)).toBe(true);
  expect(same(f.lower, f.upper, f.context, f.high)).toBe(false);
  expect(same(f.upper, f.lower, f.context, f.high)).toBe(false);
  expect(same(f.excluded, f.otherExcluded, f.context, f.high)).toBe(true);
  expect(same(f.excluded, f.lower, f.context, f.high)).toBe(false);
  expect(same(f.lower, f.excluded, f.context, f.high)).toBe(false);
});
