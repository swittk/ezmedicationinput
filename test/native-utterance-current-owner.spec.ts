import { describe, expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { selectedActionOccurrences } from "../src/hpsg/action-binding";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import type { UtteranceSourceCurrent } from "../src/hpsg/utterance";
import type { HpsgActiveConstraint, HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

describe("actual native current Site owner query", () => {
  const fixture = nativeIndependentOwnerReadings();
  const production = required(UNIFY_ADJACENT.restricted, "V9 descriptor");
  const utterance = utterancePhraseRule(production);
  const receiver = required(utterance.restricted, "Utterance descriptor");
  const query = utteranceCurrentQuery(production, receiver);

  function source(sign: HpsgSign): UtteranceSourceCurrent {
    const current = required(query.native(sign), "native query value");
    if (current.stage !== "independent-source") throw new TypeError("Expected actual independent source");
    return current;
  }

  function agree(left: HpsgSign, right: HpsgSign, mother: HpsgSign) {
    const a = source(left), b = source(right), native = source(mother);
    const active = required(production.compose(fixture.context, a.source, b.source,
      left.span.start, right.span.start, right.span.end), "pure V9 mother");
    expect(active.key).toBe(native.source.key);
    const pure = required(query.compose(production, active,
      required(query.classify(a), "left query interface"), required(query.classify(b), "right query interface"),
      left.span.start, right.span.start, right.span.end), "pure query mother");
    const transferred = required(query.transfer(production, active, a, b,
      left.span.start, right.span.start, right.span.end), "selected query transfer");
    expect(required(query.classify(transferred), "transferred query interface").key)
      .toBe(required(query.classify(native), "native mother query interface").key);
    expect(pure.key).toBe(required(query.classify(native), "native mother query interface").key);
    if (transferred.stage !== "independent-source") throw new TypeError("Unexpected transfer stage");
    expect(transferred.owner.site).toBe(native.owner.site);
    expect(transferred.owner.site).toBe(a.owner.site ?? b.owner.site);
    expect(transferred.owner.tail).toBe(native.owner.tail);
    expect(transferred.owner.tail).toBe(b.owner.tail);
    expect(transferred.owner.ownerAtTail).toBe(native.owner.ownerAtTail);
    expect(mother.fs.features.LEFT_DTR).toBe(left.fs);
    expect(mother.fs.features.RIGHT_DTR).toBe(right.fs);
    return { active, pure, transferred, native };
  }

  it("keeps both equal-I native readings and their different current Site owners", () => {
    const currents = fixture.arms.map(arm => source(arm.root));
    expect(currents[0].source.key).toBe(currents[1].source.key);
    expect(fixture.arms[0].root.score).toBe(fixture.arms[1].root.score);
    expect(fixture.arms[0].root.span).toEqual(fixture.arms[1].root.span);
    expect(currents[0].owner.site).not.toBe(currents[1].owner.site);
    expect(currents[0].owner.ownerAtTail).toBe(false);
    expect(currents[1].owner.ownerAtTail).toBe(true);
    expect(required(query.classify(currents[0]), "first interface").key)
      .not.toBe(required(query.classify(currents[1]), "second interface").key);
    for (let i = 0; i < fixture.arms.length; i++) {
      const arm = fixture.arms[i], current = currents[i], actions = arm.root.synsem.valence.instructionActions!;
      expect(current.owner.site).toBe(fixture.bodies[arm.owner].located.synsem.valence.site);
      expect(selectedActionOccurrences(actions).current(current.owner.site!.actionOwner!)).toBe(actions[arm.owner]);
      expect(selectedActionOccurrences(actions).get(current.owner.site!.actionOwner!)).toBe(arm.owner);
      for (const step of arm.steps) agree(step.left, step.right, step.mother);
      const projected = query.project(production, current.source,
        required(query.classify(current), "source interface"), arm.root.span.start, arm.root.span.end);
      expect(projected).not.toBeNull();
      expect(projected).toBeDefined();
      expect(query.project({}, current.source, required(query.classify(current), "source interface"),
        arm.root.span.start, arm.root.span.end)).toBeNull();
    }
  });

  it("closes all nine actual V9 Site-position pairs, including the four two-Site exclusions", () => {
    // A certified native Site has one actual current owner. Its reachable
    // relation to this source is absent, at tail, or before tail.
    const states = ["absent", "tail", "earlier"] as const;
    function pair(first: number, state: typeof states[number]) {
      const a = state === "earlier" ? fixture.bodies[first].located : fixture.bodies[first].absent;
      const b = state === "tail" ? fixture.bodies[first + 1].located : fixture.bodies[first + 1].absent;
      const marked = required(UNIFY_ADJACENT.combine(fixture.context, fixture.connectors[first], b), "marked pair body");
      return required(UNIFY_ADJACENT.combine(fixture.context, a, marked), "actual pair");
    }
    const left = states.map(state => pair(0, state));
    const right = states.map(state => required(UNIFY_ADJACENT.combine(fixture.context,
      fixture.connectors[1], pair(2, state)), "marked right pair"));
    let accepted = 0, excluded = 0;
    for (let i = 0; i < states.length; i++) for (let j = 0; j < states.length; j++) {
      const a = source(left[i]), b = source(right[j]);
      expect(Boolean(a.owner.site)).toBe(i > 0);
      expect(Boolean(b.owner.site)).toBe(j > 0);
      expect(a.owner.ownerAtTail).toBe(i === 1);
      expect(b.owner.ownerAtTail).toBe(j === 1);
      const active = production.compose(fixture.context, a.source, b.source,
        left[i].span.start, right[j].span.start, right[j].span.end);
      if (i > 0 && j > 0) {
        // The original V9 producer excludes two selected Sites. A null query
        // transfer cannot override that producer decision.
        expect(active).toBeUndefined();
        excluded++;
        continue;
      }
      const mother = required(UNIFY_ADJACENT.combine(fixture.context, left[i], right[j]), "admitted actual AND");
      agree(left[i], right[j], mother);
      accepted++;
    }
    expect({ accepted, excluded }).toEqual({ accepted: 5, excluded: 4 });
  });

  it("keeps unsupported native/current producer stages explicitly unknown", () => {
    const a = source(fixture.arms[0].root), b = source(fixture.arms[1].root);
    const ai = required(query.classify(a), "left interface"), bi = required(query.classify(b), "right interface");
    expect(query.native(fixture.bodies[0].event)).toBeNull();
    expect(query.compose({}, a.source, ai, bi, 0, 1, 2)).toBeNull();
    expect(query.transfer({}, a.source, a, b, 0, 1, 2)).toBeNull();
    expect(query.compose(receiver, a.source, ai, bi, 0, 1, 2)).toBeNull();
    expect(query.transfer(receiver, a.source, a, b, 0, 1, 2)).toBeNull();
  });

  it("rejects the actual scalar Amount followed by either pending headless Site-owner reading", () => {
    // P83 proves this whole scalar Amount/source class reaches native
    // eventEllipsis rejection. These two original owner readings corroborate
    // that proof without fabricating a Sign or calling a full parser.
    const f = nativeIndependentOwnerReadings(true, true);
    const amount = required(f.amount, "closed scalar Amount"), marker = required(f.sequence, "sequence marker");
    const s = amount.synsem;
    expect(amount.type).toBe("dose-sign");
    expect(s.head.dose!.unit).toBeTruthy();
    expect(Object.keys(s.head).filter(k => s.head[k as keyof typeof s.head] !== undefined)).toEqual(["dose"]);
    expect(Object.keys(s.head.dose!).every(k => ["unit", "value", "range", "comparator"].indexOf(k) >= 0)).toBe(true);
    expect(Object.keys(s.valence).filter(k => s.valence[k as keyof typeof s.valence] !== undefined)
      .every(k => k === "temporal")).toBe(true);
    expect(Object.keys(s.valence.temporal ?? {}).every(k => k === "doseRanges")).toBe(true);
    expect(Object.keys(s.cont).filter(k => s.cont[k as keyof typeof s.cont] !== undefined)).toEqual(["clauseKind"]);
    expect(Object.keys(s.nonlocal ?? {}).length).toBe(0);
    expect(amount.span.end).toBe(marker.span.start);
    const amountCurrent = required(query.native(amount), "actual scalar Amount query");
    if (amountCurrent.stage !== "scalar-amount") throw new TypeError("Expected scalar Amount");
    expect(amountCurrent.sign).toBe(amount);
    const amountI = required(query.classify(amountCurrent), "Amount interface");
    const amountActive = required(receiver.classify(f.context, amount, 1), "native Amount active");
    const markerActive = required(receiver.classify(f.context, marker, 2), "native marker active");
    for (let i = 0; i < f.arms.length; i++) {
      const arm = f.arms[i];
      const nativePending = required(utterance.combine(f.context, marker, arm.root), "pending native Site group");
      expect(nativePending.span.start).toBe(amount.span.end);
      const current = required(query.native(nativePending), "actual pending current");
      if (current.stage !== "pending-member") throw new TypeError("Expected pending member");
      expect(current.body.owner.site).toBe(arm.root.synsem.valence.site);
      expect(current.body.owner.ownerAtTail).toBe(arm.owner === 3);
      expect(utterance.combine(f.context, amount, nativePending)).toBeUndefined();
      const pendingActive = required(receiver.compose(f.context, markerActive,
        required(receiver.classify(f.context, arm.root, i + 3), "native source active"),
        marker.span.start, arm.root.span.start, arm.root.span.end), "constructed pending active");
      const active = required(receiver.compose(f.context, amountActive, pendingActive,
        amount.span.start, nativePending.span.start, nativePending.span.end), "original candidate active");
      expect(query.compose(receiver, active, amountI, required(query.classify(current), "pending interface"),
        amount.span.start, nativePending.span.start, nativePending.span.end)).toBeUndefined();
      expect(query.transfer(receiver, active, amountCurrent, current,
        amount.span.start, nativePending.span.start, nativePending.span.end)).toBeUndefined();
    }
  });

  it("advances the actual own sequence-marker production and keeps exact body, tail, and marker references", () => {
    const f = nativeIndependentOwnerReadings(true), marker = required(f.sequence, "sequence marker");
    const markerCurrent = required(query.native(marker), "sequence current");
    const markerI = required(query.classify(markerCurrent), "sequence interface");
    const markerActive = required(receiver.classify(f.context, marker, 1), "marker active");
    for (let i = 0; i < f.arms.length; i++) {
      const arm = f.arms[i], body = source(arm.root);
      const nativeMother = required(utterance.combine(f.context, marker, arm.root), "native pending Utterance");
      const bodyActive = required(receiver.classify(f.context, arm.root, i + 2), "body active");
      const bodyI = required(query.classify(body), "body interface");
      const active = required(receiver.compose(f.context, markerActive, bodyActive,
        marker.span.start, arm.root.span.start, arm.root.span.end),
        "pure pending Utterance");
      const project = required(compileDaughterPlan(utterance, f.context).constraint?.project, "compiled own projection");
      expect(project(receiver, active, marker.span.start, arm.root.span.end)).toBeNull();
      expect(project(receiver, active, marker.span.start, arm.root.span.end,
        { left: markerActive, right: bodyActive })).toBe(active);
      expect(project(receiver, active, marker.span.start, arm.root.span.end,
        { left: markerActive, right: bodyActive, leftCurrent: null })).toBeNull();
      expect(project(receiver, active, marker.span.start, arm.root.span.end,
        { left: markerActive, right: bodyActive, rightCurrent: null })).toBeNull();
      expect(project(receiver, active, marker.span.start, arm.root.span.end,
        { left: markerActive, right: bodyActive, leftCurrent: markerI, rightCurrent: bodyI })).toBeNull();
      const pure = required(query.compose(receiver, active, markerI, bodyI,
        marker.span.start, arm.root.span.start, arm.root.span.end), "pending query interface");
      const transferred = required(query.transfer(receiver, active, markerCurrent, body,
        marker.span.start, arm.root.span.start, arm.root.span.end), "pending selected transfer");
      const native = required(query.native(nativeMother), "native pending observation");
      expect(required(query.classify(transferred), "transferred interface").key).toBe(pure.key);
      expect(required(query.classify(native), "native pending interface").key).toBe(pure.key);
      if (transferred.stage !== "pending-member" || native.stage !== "pending-member")
        throw new TypeError("Expected actual pending member");
      expect(transferred.body).toBe(body);
      expect(transferred.marker).toBe(markerCurrent);
      expect(transferred.marker.sign).toBe(marker);
      expect(transferred.body.owner.site).toBe(native.body.owner.site);
      expect(transferred.body.owner.tail).toBe(native.body.owner.tail);
      expect(transferred.body.owner.ownerAtTail).toBe(native.body.owner.ownerAtTail);
      expect(native.marker.sign).toBe(marker);
      expect(native.marker.pending).toBe(nativeMother.synsem.cont.utterance!.pending);
      expect(query.project(receiver, active, pure, marker.span.start, arm.root.span.end)).toBe(active);
    }
  });

  it("carries native scalar coordinations into their exact headless receiver rejection", () => {
    const f = nativeIndependentOwnerReadings(true, true, false,
      "1 tablet and 2 tablets and 3 tablets and 4 tablets");
    const sequence = required(f.sequence, "original sequence");
    let identity = 1;
    function leaf(sign: HpsgSign) {
      const current = required(query.native(sign), "native current");
      return {
        sign, current, observation: required(query.classify(current), "native current interface"),
        active: required(receiver.classify(f.context, sign, identity++), "native receiving interface")
      };
    }
    type Scalar = ReturnType<typeof leaf>;
    const amounts: Scalar[] = [], connectors: Scalar[] = [];
    let start = 0;
    while (start < sequence.span.start) {
      const candidates = doseLexicalRule().match(f.context, start);
      let amount: HpsgSign | undefined;
      for (const candidate of candidates) {
        if (candidate.synsem.head.dose?.unit && candidate.span.end <= sequence.span.start &&
            (!amount || candidate.span.end < amount.span.end)) amount = candidate;
      }
      const signed = required(amount, "actual scalar Amount");
      amounts.push(leaf(signed));
      start = signed.span.end;
      if (start < sequence.span.start) {
        const connector = required(connectorLexicalRule().match(f.context, start)
          .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "actual scalar AND");
        connectors.push(leaf(connector));
        start = connector.span.end;
      }
    }
    expect(amounts).toHaveLength(4);
    expect(connectors).toHaveLength(3);

    function compose(left: Scalar, marker: Scalar, right: Scalar): Scalar {
      const pending = required(utterance.combine(f.context, marker.sign, right.sign), "native marked scalars");
      const pendingActive = required(receiver.compose(f.context, marker.active, right.active,
        marker.sign.span.start, right.sign.span.start, right.sign.span.end), "original marked candidate");
      const pendingI = required(query.compose(receiver, pendingActive, marker.observation, right.observation,
        marker.sign.span.start, right.sign.span.start, right.sign.span.end), "marked scalar query interface");
      const pendingCurrent = required(query.transfer(receiver, pendingActive, marker.current, right.current,
        marker.sign.span.start, right.sign.span.start, right.sign.span.end), "marked scalar query transfer");
      const pendingNative = required(query.native(pending), "actual marked scalar current");
      expect(required(query.classify(pendingNative), "native marked interface").key).toBe(pendingI.key);
      expect(required(query.classify(pendingCurrent), "transferred marked interface").key).toBe(pendingI.key);

      const sign = required(utterance.combine(f.context, left.sign, pending), "native scalar coordination");
      const active = required(receiver.compose(f.context, left.active, pendingActive,
        left.sign.span.start, pending.span.start, pending.span.end), "original coordination candidate");
      const observation = required(query.compose(receiver, active, left.observation, pendingI,
        left.sign.span.start, pending.span.start, pending.span.end), "scalar coordination interface");
      const current = required(query.transfer(receiver, active, left.current, pendingCurrent,
        left.sign.span.start, pending.span.start, pending.span.end), "scalar coordination transfer");
      expect(required(query.classify(current), "transferred coordination interface").key).toBe(observation.key);
      expect(required(query.classify(required(query.native(sign), "native coordinated current")),
        "native coordination interface").key).toBe(observation.key);
      expect(sign.fs.features.LEFT_DTR).toBe(left.sign.fs);
      expect(sign.fs.features.RIGHT_DTR).toBe(pending.fs);
      // This observation is sufficient for the rejection below, not for a
      // generic receiving projection of exact rank/member/source facts.
      expect(query.project(receiver, active, observation, sign.span.start, sign.span.end)).toBeNull();
      return { sign, active, observation, current };
    }

    const firstPair = compose(amounts[0], connectors[0], amounts[1]);
    const lastPair = compose(amounts[2], connectors[2], amounts[3]);
    const prefixes = [
      compose(compose(firstPair, connectors[1], amounts[2]), connectors[2], amounts[3]),
      compose(amounts[0], connectors[0], compose(amounts[1], connectors[1], lastPair)),
      compose(firstPair, connectors[1], lastPair)
    ];
    const sequenceActive = required(receiver.classify(f.context, sequence, identity++), "sequence active");
    for (const prefix of prefixes) {
      expect(prefix.sign.synsem.cont.utterance!.members).toHaveLength(amounts.length);
      for (let i = 0; i < amounts.length; i++)
        expect(prefix.sign.synsem.cont.utterance!.members[i].synsem.head.dose).toBe(amounts[i].sign.synsem.head.dose);
      for (const arm of f.arms) {
        const pending = required(utterance.combine(f.context, sequence, arm.root), "native pending Site source");
        const pendingCurrent = required(query.native(pending), "actual pending Site current");
        const pendingI = required(query.classify(pendingCurrent), "pending Site interface");
        const body = required(receiver.classify(f.context, arm.root, identity++), "native Site active");
        const pendingActive = required(receiver.compose(f.context, sequenceActive, body,
          sequence.span.start, arm.root.span.start, arm.root.span.end), "original pending Site active");
        const active: HpsgActiveConstraint = required(receiver.compose(f.context, prefix.active, pendingActive,
          prefix.sign.span.start, pending.span.start, pending.span.end), "original receiver candidate");
        expect(utterance.combine(f.context, prefix.sign, pending)).toBeUndefined();
        expect(query.compose(receiver, active, prefix.observation, pendingI,
          prefix.sign.span.start, pending.span.start, pending.span.end)).toBeUndefined();
        expect(query.transfer(receiver, active, prefix.current, pendingCurrent,
          prefix.sign.span.start, pending.span.start, pending.span.end)).toBeUndefined();
      }
    }
  });

});
