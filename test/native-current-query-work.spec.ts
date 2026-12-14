import { chartObservations } from "../src/hpsg/chart";
import { expect, it, onTestFinished } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { constraintForest, type ConstraintPairAdmission } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import type { HpsgPhraseRule, HpsgSign } from "../src/hpsg/signature";
import type { NativeUnificationSource } from "../src/hpsg/unification";
import { nativeSourceMeaning } from "../src/hpsg/source-history";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

it("excludes the actual Utterance scalar pending incidence before native execution and preserves original source support", () => {
  const f = nativeIndependentOwnerReadings(true, true);
  const amount = required(f.amount, "scalar Amount"), marker = required(f.sequence, "Then marker");
  const utterance = UTTERANCE_RULE;
  const receiver = required(utterance.restricted, "registered Utterance production");
  const query = required(utterance.currentQuery?.(f.context), "registered Utterance current query");

  // These are original native constituents supplied at the forest boundary.
  // The right source has two actual Site positions; each retains its native I.
  // No source Sign, feature, rule implementation, or native query is replaced.
  function pair(first: number, earlier: boolean, tail: boolean): HpsgSign {
    const a = earlier ? f.bodies[first].located : f.bodies[first].absent;
    const b = tail ? f.bodies[first + 1].located : f.bodies[first + 1].absent;
    const marked = required(UNIFY_ADJACENT.combine(f.context, f.connectors[first], b), "native marked Action");
    return required(UNIFY_ADJACENT.combine(f.context, a, marked), "native Action pair");
  }
  const left = pair(0, false, false);
  const right = [pair(2, true, false), pair(2, false, true)]
    .map(body => required(UNIFY_ADJACENT.combine(f.context, f.connectors[1], body), "native marked pair"));
  const rightI = right.map(sign => required(independentActionConstraint(sign), "native right source I"));
  for (let i = 0; i < rightI.length; i++) {
    expect(rightI[i].members).toBe(2);
    expect(rightI[i].site).toBe(true);
    expect(rightI[i].treatment).toBe(Boolean(right[i].synsem.valence.site?.treatmentLocus));
  }
  expect(right[0].synsem.valence.site).not.toBe(right[1].synsem.valence.site);
  expect(amount.span.start).toBe(0);
  expect(amount.span.end).toBe(marker.span.start);
  expect(marker.span.end).toBe(left.span.start);
  expect(left.span.end).toBe(right[0].span.start);
  expect(right[0].span).toEqual(right[1].span);
  expect(right[0].span.end).toBe(f.tokens.length);

  // Native oracle for the actual requested P83 incidence. These direct
  // constructors occur before the independent Work counters are created.
  const amountActive = required(receiver.classify(f.context, amount, 1), "original Amount active");
  const markerActive = required(receiver.classify(f.context, marker, 2), "original marker active");
  const amountCurrent = required(query.native(amount), "native scalar current");
  const amountI = required(query.classify(amountCurrent), "native scalar interface");
  for (let i = 0; i < right.length; i++) {
    const nativeSource = required(UNIFY_ADJACENT.combine(f.context, left, right[i]), "native complete source");
    const nativePending = required(utterance.combine(f.context, marker, nativeSource), "native pending source");
    expect(utterance.combine(f.context, amount, nativePending)).toBeUndefined();
    const sourceActive = required(receiver.classify(f.context, nativeSource, i + 3), "original source active");
    const pendingActive = required(receiver.compose(f.context, markerActive, sourceActive,
      marker.span.start, nativeSource.span.start, nativeSource.span.end), "original pending active");
    const rootActive = required(receiver.compose(f.context, amountActive, pendingActive,
      amount.span.start, nativePending.span.start, nativePending.span.end), "original candidate root");
    const pendingCurrent = required(query.native(nativePending), "native pending current");
    expect(query.compose(receiver, rootActive, amountI,
      required(query.classify(pendingCurrent), "native pending interface"),
      amount.span.start, nativePending.span.start, nativePending.span.end)).toBeUndefined();
  }

  const native = [amount, marker, left, ...right];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const rules = [UNIFY_ADJACENT, utterance];
  const attempts: { rule: HpsgPhraseRule<typeof f.context>; left: HpsgSign; right: HpsgSign }[] = [];
  const nativeAttempts: { rule: HpsgPhraseRule<typeof f.context>;
    left: NativeUnificationSource; right: NativeUnificationSource }[] = [];
  const observePair: ConstraintPairAdmission<typeof f.context> = (rule, left, right) => {
    attempts.push({ rule, left, right });
    return true;
  };
  // This callback only records attempted Work. Native payload execution has
  // the same observer, without forcing its actual sources into Signs.
  observePair.native = (rule, left, right) => {
    nativeAttempts.push({ rule, left, right });
    return true;
  };
  const observations = chartObservations(f.context);
  onTestFinished(observations.close);
  Object.assign(observePair, { observe: observations.observeWork,
    writeLiveProperty: f.context.writeLiveProperty });
  const forest = constraintForest(f.context, { lexicalRules: [], phraseRules: rules },
    new Set(rules), native, f.tokens.length, () => 0, orders, true,
    undefined, undefined, undefined, undefined, undefined, observePair);
  const complete: HpsgSign[] = [];
  forest.selectComplete(sign => complete.push(sign), () => false);
  expect(forest.completeInterfaces).toBe(true);

  // This forest contains the actual independent-Action and Utterance
  // factors. Its Amount+pending roots are excluded by the own current
  // operation. Other registered native UNIFY operations are exercised below
  // as ordinary consumers of the exact sources delivered by this forest.
  expect(complete).toHaveLength(0);
  const p83Attempts = () => attempts.filter(attempt => attempt.rule === utterance &&
    attempt.left.span.start === amount.span.start && attempt.left.span.end === amount.span.end &&
    attempt.right.span.start === marker.span.start && attempt.right.span.end === f.tokens.length &&
    Boolean(attempt.right.synsem.cont.utterance?.pending));
  expect(p83Attempts()).toHaveLength(0);
  expect(nativeAttempts.filter(attempt => {
    const meaning = nativeSourceMeaning(attempt.right);
    return attempt.rule === utterance &&
      attempt.left.span.start === amount.span.start && attempt.left.span.end === amount.span.end &&
      attempt.right.span.start === marker.span.start && attempt.right.span.end === f.tokens.length &&
      "valence" in meaning && Boolean(meaning.cont.utterance?.pending);
  })).toHaveLength(0);

  // The same original forest still supports its legitimate source and
  // pending fragments when a separate unrestricted diagnostic consumer asks.
  // That raw request does not inherit this receiving scope's work assertion.
  forest.all();
  expect(nativeAttempts.length).toBeGreaterThan(0);
  const output = forest.output;
  const sources = output.filter(sign => sign.span.start === left.span.start &&
    sign.span.end === f.tokens.length && sign.type === "coordination-phrase" &&
    !sign.synsem.cont.utterance);
  expect(sources).toHaveLength(2);
  const pending = output.filter(sign => sign.span.start === marker.span.start &&
    sign.span.end === f.tokens.length && Boolean(sign.synsem.cont.utterance?.pending));
  expect(pending).toHaveLength(2);
  const markedAmount = required(UNIFY_ADJACENT.combine(f.context, amount, marker), "native marked Amount");
  for (const operand of right) {
    const source = required(sources.find(sign => sign.fs.features.RIGHT_DTR === operand.fs), "original source proof");
    expect(source.fs.features.LEFT_DTR).toBe(left.fs);
    expect(source.synsem.valence.site).toBe(operand.synsem.valence.site);
    const selected = required(pending.find(sign => sign.fs.features.RIGHT_DTR === source.fs), "original pending proof");
    expect(selected.fs.features.LEFT_DTR).toBe(marker.fs);
    const value = required(selected.synsem.cont.utterance, "native pending Utterance");
    expect(value.members).toHaveLength(1);
    expect(value.members[0].synsem).toBe(source.synsem);
    expect(value.members[0].synsem.valence.site).toBe(operand.synsem.valence.site);
    expect(attempts.some(attempt => attempt.rule === utterance &&
      attempt.left === marker && attempt.right === source)).toBe(true);

    // These independent full clauses are ordinary native operations, outside
    // the headless Action factor. The rejected receiving scope must preserve
    // their original source, exact Site, and native construction inputs.
    const markedSource = required(UNIFY_ADJACENT.combine(f.context, marker, source), "native marked source");
    const full = [
      required(UNIFY_ADJACENT.combine(f.context, markedAmount, source), "native marked Amount clause"),
      required(UNIFY_ADJACENT.combine(f.context, amount, markedSource), "native marked source clause")
    ];
    for (const sign of full) {
      expect(sign.type).toBe("clause-sign");
      expect(sign.span).toEqual({ start: 0, end: f.tokens.length });
      expect(sign.synsem.head.dose?.value).toBe(amount.synsem.head.dose!.value);
      expect(sign.synsem.head.dose?.unit).toBe(amount.synsem.head.dose!.unit);
    }
  }
});
