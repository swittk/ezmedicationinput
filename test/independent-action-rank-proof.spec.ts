import { expect, it } from "vitest";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import type { HpsgSign } from "../src/hpsg/signature";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

type SuffixProof = (from: number) => boolean;

// These remain actual original native signs. Seal the original inventory
// getters after the initial proof so any historical reclassification fails.
function observedInventory(initial: readonly HpsgSign[]) {
  const signs: HpsgSign[] = [];
  let sealed = 0;
  function append(...values: HpsgSign[]) {
    for (const sign of values) {
      const index = signs.length;
      Object.defineProperty(signs, index, { enumerable: true, configurable: true,
        get() {
          if (index < sealed) throw new Error("Re-read a sealed original rank input");
          return sign;
        } });
    }
  }
  append(...initial);
  return { signs, append, seal() { sealed = signs.length; } };
}

function fixture() {
  const f = nativeIndependentOwnerReadings();
  const production = UNIFY_ADJACENT.restricted!, ranking = production.ranking!;
  const lower = f.bodies[0].absent, upper = f.arms[0].root, equal = f.arms[1].root;
  // A non-action article cannot contribute Action rank. The unfinished
  // Action words can be observed for a later valid Site/Time completion.
  const nominalRule = eventConstituentLexicalRule();
  function actualArticle(actionAt: number): HpsgSign {
    const article = nominalRule.match(f.context, actionAt + 1)
      .find(sign => sign.span.end === actionAt + 2);
    if (!article) throw new Error("Expected the actual article preceding the Site");
    return article;
  }
  const excluded = actualArticle(f.starts[0]), otherExcluded = actualArticle(f.starts[1]);
  const zero = f.connectors[0];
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
  expect(contribution(zero)).toBe(0);
  function capture(signs: readonly HpsgSign[]) {
    let unchanged: SuffixProof | undefined;
    const bound = ranking.memberFeatures(f.context, signs, proof => { unchanged = proof; });
    expect(unchanged).toBeTypeOf("function");
    return { bound, unchanged: unchanged! };
  }
  return { ...f, production, ranking, lower, upper, equal, excluded, otherExcluded, zero,
    low: low!, high: high!, contribution, capture };
}

it("retains the proved native source bound without re-reading any finite inventory prefix", () => {
  const f = fixture(), inventory = observedInventory([f.upper, f.lower]);
  const proof = f.capture(inventory.signs);
  expect(Number.isFinite(proof.bound)).toBe(true);
  expect(proof.bound).toBeGreaterThanOrEqual(f.high);
  inventory.seal();
  const from = inventory.signs.length;
  inventory.append(f.lower, f.equal, f.excluded, f.zero);
  expect(proof.unchanged(from)).toBe(true);
  expect(proof.unchanged(inventory.signs.length)).toBe(true);
});

it("keeps exact node ranks when an actual appended Action exceeds the old native maximum", () => {
  const f = fixture(), inventory = observedInventory([f.lower]);
  const proof = f.capture(inventory.signs);
  expect(Number.isFinite(proof.bound)).toBe(true);
  expect(proof.bound).toBeGreaterThanOrEqual(f.high);
  inventory.seal();
  inventory.append(f.zero, f.upper);
  expect(proof.unchanged(1)).toBe(true);
  const sameSource = f.capture([f.upper]);
  expect(sameSource.bound).toBe(proof.bound);
  // The family's invariant envelope does not replace actual node ranking.
  expect(f.contribution(f.lower)).toBe(f.low);
  expect(f.contribution(f.upper)).toBe(f.high);
  const active = f.production.classify(f.context, f.zero, 0)!;
  expect(f.ranking.memberCount(active)).toBe(0);
  expect(f.ranking.featureBound!(active)).toBe(0);
});

it("invalidates a declined proof when an actual zero-feature source first becomes eligible", () => {
  const f = fixture(), inventory = observedInventory([f.excluded]);
  const proof = f.capture(inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.seal();
  inventory.append(f.otherExcluded);
  expect(proof.unchanged(1)).toBe(true);
  inventory.seal();
  inventory.append(f.zero);
  expect(proof.unchanged(2)).toBe(false);
  expect(Number.isFinite(f.capture([f.zero]).bound)).toBe(true);
});

it("preserves actual replacement eligibility rather than freezing a positive rank envelope", () => {
  const f = fixture(), same = f.ranking.sameMemberRankInput!;
  const bound = f.capture([f.lower]).bound!;
  expect(f.arms[0].owner).not.toBe(f.arms[1].owner);
  expect(same(f.upper, f.equal, f.context, bound)).toBe(true);
  expect(same(f.lower, f.upper, f.context, bound)).toBe(true);
  expect(same(f.upper, f.lower, f.context, bound)).toBe(true);
  expect(same(f.excluded, f.otherExcluded, f.context, bound)).toBe(true);
  expect(same(f.zero, f.upper, f.context, bound)).toBe(true);
  expect(same(f.excluded, f.zero, f.context, bound)).toBe(false);
  expect(same(f.zero, f.excluded, f.context, bound)).toBe(false);
  expect(same(f.upper, f.excluded, f.context, bound)).toBe(false);
});

it("updates the original retained eligibility reduction through actual publications without reading old signs", () => {
  const f = fixture(), signs: HpsgSign[] = [], values: HpsgSign[] = [];
  let sealed = false;
  function append(sign: HpsgSign): number {
    const index = values.length;
    values.push(sign);
    Object.defineProperty(signs, index, {
      configurable: true,
      enumerable: true,
      get() {
        if (sealed) throw new TypeError("Retained rank source read its original inventory again");
        return values[index];
      },
      set(next: HpsgSign) { values[index] = next; }
    });
    return index;
  }
  append(f.excluded);
  append(f.otherExcluded);
  let source: {
    readonly bound: number | undefined;
    publish(previous: HpsgSign | undefined, next: HpsgSign | undefined): void;
  } | undefined;
  const original = f.ranking.memberFeatures(f.context, signs, (_unchanged, actual) => { source = actual; });
  expect(original).toBeUndefined();
  expect(source).toBeDefined();
  expect(source!.bound).toBeUndefined();
  sealed = true;

  // A genuine zero-feature conjunction is an eligible native input.
  const zeroIndex = append(f.zero);
  source!.publish(undefined, f.zero);
  const finite = source!.bound;
  expect(Number.isFinite(finite)).toBe(true);
  expect(finite).toBeGreaterThanOrEqual(f.high);
  const upperIndex = append(f.upper);
  source!.publish(undefined, f.upper);
  expect(source!.bound).toBe(finite);

  signs[zeroIndex] = f.excluded;
  source!.publish(f.zero, f.excluded);
  expect(source!.bound).toBe(finite);
  // Identity publication has no effect on the count of original witnesses.
  source!.publish(f.upper, f.upper);
  expect(source!.bound).toBe(finite);
  signs[upperIndex] = f.otherExcluded;
  source!.publish(f.upper, f.otherExcluded);
  expect(source!.bound).toBeUndefined();

  signs[zeroIndex] = f.lower;
  source!.publish(f.excluded, f.lower);
  expect(source!.bound).toBe(finite);
  // Withdrawal carries its exact previous source, with no replacement read.
  delete signs[zeroIndex];
  source!.publish(f.lower, undefined);
  expect(source!.bound).toBeUndefined();
  expect(original).toBeUndefined();
});
