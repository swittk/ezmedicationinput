import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { nativeCombinationAuditProgram, unregisteredNativeCombinationReferences } from "./check-native-combination-registry.mjs";

test("raw pairing cannot be imported, aliased, destructured or passed to a callback", () => {
  const name = resolve("src/hpsg/__native_combination_negative_fixture.ts");
  const fixtures = new Map([[name, `
    import * as roles from "./daughter-role-incidence";
    import { visitDaughterRoleDelta as raw } from "./daughter-role-incidence";
    const alias = roles.visitDaughterRoleDelta;
    const call = () => alias;
    const { visitDaughterRoleDelta: detached } = roles;
    const prop = "visitDaughterRoleDelta";
    function run(handler: object) { return handler; }
    const leaked = run(roles[prop]);
    void raw; void detached; void leaked; void call;
  `]]);
  const violations = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram(fixtures));
  const lines = new Set(violations.filter(value => value.includes("__native_combination_negative_fixture"))
    .map(value => Number(value.split(":")[1])));
  assert.deepEqual([...lines].sort((a,b)=>a-b), [2,3,4,6,9]);
});

test("registered production remains available to declaration consumers", () => {
  const name = resolve("src/hpsg/__native_combination_positive_fixture.ts");
  const fixtures = new Map([[name, `
    import { nativeCombinationStrategies } from "./native-combination-registry";
    nativeCombinationStrategies.singletonReceiverDelta.run(
      { oldLeft: 0, oldRight: 0, newLeft: 1, newRight: 2 }, () => {});
  `]]);
  const found = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram(fixtures));
  assert.deepEqual(found, []);
});


test("raw grammar constructors cannot escape the registered named-pair compiler", () => {
  const name = resolve("src/hpsg/__combination_producer_negative_fixture.ts");
  const fixtures = new Map([[name, `
    import type { HpsgPhraseRule, HpsgSign } from "./signature";
    declare const rule: HpsgPhraseRule<object>, left: HpsgSign, right: HpsgSign;
    for (const a of [left]) for (const b of [right]) rule.combine({}, a, b);
    const alias = rule.combine;
    const { combine: detached } = rule;
    const escaped = rule as unknown;
    const checked = "combine";
    function use(fn: object) { return fn; }
    const callback = use(rule[checked]);
    function detachedInput({ combine: fn }: HpsgPhraseRule<object>) { return fn; }
    const reflected = Reflect.get(rule, checked);
    void alias; void detached; void escaped; void callback; void detachedInput; void reflected;
  `]]);
  const violations = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram(fixtures));
  const lines = new Set(violations.filter(value => value.includes("__combination_producer_negative_fixture"))
    .map(value => Number(value.split(":")[1])));
  assert.deepEqual([...lines].sort((a,b)=>a-b), [4,5,6,7,10,11,12]);
});


test("the registered Time relation cannot be deleted or bypassed in a real receiver", () => {
  const grammar = resolve("src/hpsg/native-combination-registry.ts");
  const consumer = resolve("src/hpsg/action-scope.ts");
  const removed = readFileSync(grammar, "utf8").replace(
    "scheduledPositionRelation: declareStrategy", "unusedScheduledPositionRelation: declareStrategy");
  const bypass = readFileSync(consumer, "utf8").replace(
    "nativeCombinationStrategies.scheduledPositionRelation.run(", "((before, after, marker) => ({ kind: 'choose', range: marker.sourceRange }))(");
  for (const [file, changed] of [[grammar, removed], [consumer, bypass]]) {
    const violations = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram(new Map([[file, changed]])));
    assert.ok(violations.some(value => value.includes("clockPositionChoice must consume the registered scheduledPositionRelation")));
  }
});


test("partner enumeration requires a registered origin: direct and helper all-pairs fail", () => {
  const direct = resolve("src/hpsg/__partner_pair_direct_negative_fixture.ts");
  const helper = resolve("src/hpsg/__partner_pair_helper_negative_fixture.ts");
  const plan = resolve("src/hpsg/__partner_pair_plan_negative_fixture.ts");
  const positive = resolve("src/hpsg/__partner_pair_positive_fixture.ts");
  const fixtures = new Map([
    [direct, `
      import type { HpsgPhraseRule, HpsgSign } from "./signature";
      import { registeredNativeDaughter } from "./daughter-relation";
      export function combineAll(rule: HpsgPhraseRule<object>, left: HpsgSign[], right: HpsgSign[]) {
        for (const first of left)
          for (const second of right)
            registeredNativeDaughter(rule, {}, first, second);
      }
      export function combineEach(rule: HpsgPhraseRule<object>, left: HpsgSign[], right: HpsgSign[]) {
        left.forEach(first => right.forEach(second => registeredNativeDaughter(rule, {}, first, second)));
      }
      export function combineIndexed(rule: HpsgPhraseRule<object>, left: HpsgSign[], right: HpsgSign[]) {
        for (let i = 0; i < left.length; i++)
          for (let j = 0; j < right.length; j++)
            registeredNativeDaughter(rule, {}, left[i], right[j]);
      }
    `],
    [helper, `
      import type { HpsgPhraseRule, HpsgSign } from "./signature";
      import { registeredNativeDaughter } from "./daughter-relation";
      function pair(rule: HpsgPhraseRule<object>, first: HpsgSign, second: HpsgSign) {
        return registeredNativeDaughter(rule, {}, first, second);
      }
      export function combineAll(rule: HpsgPhraseRule<object>, left: HpsgSign[], right: HpsgSign[]) {
        for (const first of left)
          for (const second of right)
            pair(rule, first, second);
      }
    `],
    [plan, `
      import type { HpsgPhraseRule, HpsgSign } from "./signature";
      import { compileDaughterPlan } from "./daughter-relation";
      export function combineAll(rule: HpsgPhraseRule<object>, context: object, left: HpsgSign[], right: HpsgSign[]) {
        const compiled = compileDaughterPlan(rule, context);
        for (const first of left)
          for (const second of right)
            compiled.combine(first, second);
      }
    `],
    [positive, `
      import type { HpsgPhraseRule, HpsgSign } from "./signature";
      import { registeredNativeDaughter } from "./daughter-relation";
      import { joinIndependentOperands } from "./closed-native-product";
      import { orderedRightOperands } from "./selected-operands";
      export function fixedPair(rule: HpsgPhraseRule<object>, context: object, left: HpsgSign, right: HpsgSign) {
        return registeredNativeDaughter(rule, context, left, right);
      }
      export function sequentialFold(rule: HpsgPhraseRule<object>, context: object, row: readonly { sign: HpsgSign }[]) {
        let result: HpsgSign | undefined;
        for (const { sign } of row)
          result = registeredNativeDaughter(rule, context, result!, sign);
        return result;
      }
      export function registeredProduct(rule: HpsgPhraseRule<object>, context: object, operands: HpsgSign[]) {
        return joinIndependentOperands(operands, (left, _index, right) =>
          registeredNativeDaughter(rule, context, left, right));
      }
      export function selectedPartners(rule: HpsgPhraseRule<object>, context: object,
        lefts: readonly { sign: HpsgSign }[], row: readonly { sign?: HpsgSign }[]) {
        const plan = orderedRightOperands(rule, context, "ordinal");
        for (const { sign: fixed } of lefts)
          for (const { sign } of plan(fixed, row))
            plan.combine(fixed, sign);
      }
    `]
  ]);
  const violations = unregisteredNativeCombinationReferences(nativeCombinationAuditProgram(fixtures));
  const linesFor = path => new Set(violations.filter(value => value.includes(path))
    .map(value => Number(value.split(":")[1])));
  assert.deepEqual([...linesFor("__partner_pair_direct_negative_fixture")].sort((a, b) => a - b), [7, 10, 15]);
  assert.deepEqual([...linesFor("__partner_pair_helper_negative_fixture")].sort((a, b) => a - b), [10]);
  assert.deepEqual([...linesFor("__partner_pair_plan_negative_fixture")].sort((a, b) => a - b), [8]);
  assert.deepEqual([...linesFor("__partner_pair_positive_fixture")], []);
  assert.equal(violations.length, 5);
});
