import { describe, expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { selectedActionOccurrences } from "../src/hpsg/action-binding";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { procedureMemberRead, procedureMemberMode, procedureTreatmentLeft, procedureTreatmentRight, utteranceLink, utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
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
  const query = utteranceCurrentQuery(production, receiver, fixture.context);

  function bounded(
    currentQuery: ReturnType<typeof utteranceCurrentQuery>, active: HpsgActiveConstraint,
    observation: HpsgActiveConstraint, sign: HpsgSign
  ): number {
    const projected = required(currentQuery.project(receiver, active, observation,
      sign.span.start, sign.span.end), "original current receiving projection");
    expect(projected).toMatchObject(active);
    expect(projected.key).toBe(active.key);
    expect(projected.countFreeKey).toBe(active.countFreeKey);
    expect(projected).not.toHaveProperty("native");
    const roles = required(receiver.daughterRoles, "original receiving roles");
    expect(roles(projected)).toEqual(roles(active));
    const featureBound = required(required(receiver.ranking, "original ranking").featureBound, "original feature bound");
    const maximum = featureBound(projected);
    expect(Number.isFinite(maximum)).toBe(true);
    // Count the actual fields of this registered native family, independently
    // of the source-extent bound. The native member and owner proofs remain
    // in the assertions at each original construction below.
    let features = 0;
    for (const member of sign.synsem.cont.utterance!.members) {
      const { head, valence, cont } = member.synsem;
      expect(member.daughters).toBeUndefined();
      expect(head.method).toBeUndefined();
      expect(head.route).toBeUndefined();
      expect(head.schedule).toBeUndefined();
      expect(valence.site?.coordination).toBeUndefined();
      features += Number(!!head.dose) + Number(!!cont.clauseKind) + Number(!!valence.site) +
        (valence.instructions?.length ?? 0) + (valence.instructionActions?.length ?? 0);
    }
    expect(maximum).toBeGreaterThanOrEqual(features);
    return maximum;
  }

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
    expect(transferred.owner.site).toBe(b.owner.site ?? a.owner.site);
    expect(transferred.owner.tail).toBe(native.owner.tail);
    expect(transferred.owner.tail).toBe(b.owner.tail);
    expect(transferred.owner.ownerAtTail).toBe(native.owner.ownerAtTail);
    expect(transferred.memberRead.fields).toBe(procedureMemberRead(mother.synsem).fields);
    expect(transferred.memberRead.fields).toBe(native.memberRead.fields);
    expect(procedureTreatmentLeft(transferred.memberRead)).toBe(procedureTreatmentLeft(mother.synsem));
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

  it("preserves the last independently grounded Site across all nine actual V9 pairs", () => {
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
    let accepted = 0;
    for (let i = 0; i < states.length; i++) for (let j = 0; j < states.length; j++) {
      const a = source(left[i]), b = source(right[j]);
      expect(Boolean(a.owner.site)).toBe(i > 0);
      expect(Boolean(b.owner.site)).toBe(j > 0);
      expect(a.owner.ownerAtTail).toBe(i === 1);
      expect(b.owner.ownerAtTail).toBe(j === 1);
      const active = production.compose(fixture.context, a.source, b.source,
        left[i].span.start, right[j].span.start, right[j].span.end);
      expect(active).toBeDefined();
      const mother = required(UNIFY_ADJACENT.combine(fixture.context, left[i], right[j]), "admitted actual AND");
      const current = agree(left[i], right[j], mother);
      // Each Site remains on its own Action. Only the last selected
      // Site is available to a subsequent treatment.
      expect(current.transferred.owner.site).toBe(b.owner.site ?? a.owner.site);
      for (const site of [a.owner.site, b.owner.site]) {
        if (!site) continue;
        expect(selectedActionOccurrences(mother.synsem.valence.instructionActions!).current(site.actionOwner!))
          .toBe(site.actionOwner);
      }
      accepted++;
    }
    expect(accepted).toBe(9);
  });

  it("keeps unsupported native/current producer stages explicitly unknown", () => {
    const a = source(fixture.arms[0].root), b = source(fixture.arms[1].root);
    const ai = required(query.classify(a), "left interface"), bi = required(query.classify(b), "right interface");
    expect(query.native(fixture.bodies[0].event)).toBeNull();
    expect(query.compose({}, a.source, ai, bi, 0, 1, 2)).toBeNull();
    expect(query.transfer({}, a.source, a, b, 0, 1, 2)).toBeNull();
    expect(query.compose(receiver, a.source, ai, bi, 0, 1, 2)).toBeNull();
    expect(query.transfer(receiver, a.source, a, b, 0, 1, 2)).toBeNull();
    expect(query.compose(production, undefined, ai, bi, 0, 1, 2)).toBeNull();
    expect(query.transfer(production, undefined, a, b, 0, 1, 2)).toBeNull();
  });

  it("rejects the actual scalar Amount followed by either pending headless Site-owner reading", () => {
    // P83 proves this whole scalar Amount/source class reaches native
    // eventEllipsis rejection. These two original owner readings corroborate
    // that proof without fabricating a Sign or calling a full parser.
    const f = nativeIndependentOwnerReadings(true, true);
    const query = utteranceCurrentQuery(production, receiver, f.context);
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
    const query = utteranceCurrentQuery(production, receiver, f.context);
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
      expect(bounded(query, active, pure, nativeMother)).toBe(native.body.source.features);
    }
  });

  it("carries native scalar coordinations into their exact headless receiver rejection", () => {
    const f = nativeIndependentOwnerReadings(true, true, false,
      "1 tablet and 2 tablets and 3 tablets and 4 tablets");
    const query = utteranceCurrentQuery(production, receiver, f.context);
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

  it("preserves the original positive treatment precheck for both current Site owners", () => {
    const f = nativeIndependentOwnerReadings(false, false, false, "1 tablet", " then apply 1 drop");
    const query = utteranceCurrentQuery(production, receiver, f.context);
    const connector = required(connectorLexicalRule().match(f.context, f.bodyEnd)
      .find(sign => !!utteranceLink(sign)), "original application link");
    const link = required(utteranceLink(connector), "original selected link fields");
    const method = required(methodLexicalRule().match(f.context, connector.span.end)
      .find(sign => !!sign.synsem.head.method?.applicationVerb), "native application Method");
    const dose = required(doseLexicalRule().match(f.context, method.span.end)
      .find(sign => !!sign.synsem.head.dose?.unit && sign.span.end === f.tokens.length), "native application Dose");
    const application = required(UNIFY_ADJACENT.combine(f.context, method, dose), "actual Method and Dose");
    const right = procedureMemberRead(application.synsem);
    expect(application.fs.features.LEFT_DTR).toBe(method.fs);
    expect(application.fs.features.RIGHT_DTR).toBe(dose.fs);
    expect(procedureTreatmentRight(application.synsem)).toBe(true);
    expect(procedureTreatmentRight(right)).toBe(true);
    const project = required(compileDaughterPlan(utterance, f.context).constraint?.project, "static projection");
    const ownerKeys = new Set<string>();
    for (const arm of f.arms) {
      const current = source(arm.root);
      const { start, end } = arm.root.span;
      expect(current.source.treatment).toBe(true);
      expect(project(production, current.source, start, end)).toBeNull();
      const row = required(query.classify(current), "selected treatment owner");
      ownerKeys.add(row.key);
      const observation = required(query.project(production, current.source, row, start, end), "treatment projection");
      expect(observation.key).toBe("foreign:" + current.source.key);
      expect(query.project(production, { ...current.source, key: "different" }, row, start, end)).toBeNull();
      expect(procedureTreatmentLeft(arm.root.synsem)).toBe(true);
      expect(procedureTreatmentLeft(current.memberRead)).toBe(true);
      expect(procedureMemberMode({ synsem: arm.root.synsem }, { synsem: application.synsem }, link, true)).toBe(1);
      expect(procedureMemberMode(current.memberRead, right, link, true)).toBe(1);
      expect(current.owner.site).toBe(arm.root.synsem.valence.site);
    }
    expect(ownerKeys.size).toBe(2);
  });

  it("transports the current owner through original completed and pending scalar refinements", () => {
    const f = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
    const query = utteranceCurrentQuery(production, receiver, f.context);
    const first = required(f.amount, "first scalar");
    const and = required(connectorLexicalRule().match(f.context, first.span.end)
      .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "native AND");
    const second = required(doseLexicalRule().match(f.context, and.span.end)
      .find(sign => !!sign.synsem.head.dose?.unit && sign.span.end === f.starts[0] - 1), "second scalar");
    const tail = required(utterance.combine(f.context, and, second), "native pending scalar");
    const group = required(utterance.combine(f.context, first, tail), "native scalar group");
    const marker = required(connectorLexicalRule().match(f.context, group.span.end)
      .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(link => link.implicit)), "native punctuation");
    const singleCurrent = required(query.native(second), "single scalar current");
    const singleI = required(query.classify(singleCurrent), "single scalar I");
    const groupCurrent = required(query.native(group), "scalar group current");
    const groupI = required(query.classify(groupCurrent), "scalar group I");
    const tailCurrent = required(query.native(tail), "native pending scalar current");
    const tailI = required(query.classify(tailCurrent), "native pending scalar I");
    const firstCurrent = required(query.native(first), "native first scalar current");
    const firstI = required(query.classify(firstCurrent), "native first scalar I");
    const firstActive = required(receiver.classify(f.context, first, 1), "first scalar active");
    const tailActive = required(receiver.compose(f.context,
      required(receiver.classify(f.context, and, 2), "conjunction active"),
      required(receiver.classify(f.context, second, 3), "second scalar active"),
      and.span.start, second.span.start, second.span.end), "pending scalar active");
    const groupActive = required(receiver.compose(f.context, firstActive, tailActive,
      first.span.start, tail.span.start, tail.span.end), "scalar group active");
    expect(singleI.key).not.toBe(groupI.key);
    for (const arm of f.arms) {
      const marked = required(UNIFY_ADJACENT.combine(f.context, marker, arm.root), "actual marked native source");
      expect(marked.type).toBe("head-marker-phrase");
      expect(independentActionConstraint(marked)).toBeUndefined();
      expect(independentActionConstraint(arm.root)).toBeDefined();
      const current = required(query.native(marked), "actual marked source current");
      if (current.stage !== "marked-source") throw new TypeError("Expected native marked source stage");
      expect(current.source.type).toBe(marked.type);
      expect(current.source.members).toBe(arm.root.synsem.valence.instructionActions!.length);
      expect(current.source.kind).toBe("marked-independent-actions");
      expect(current.source.terminal).toBe(false);
      expect(current.owner.site).toBe(arm.root.synsem.valence.site);
      expect(current.owner.tail).toBe(arm.root.synsem.valence.instructionActions![3]);
      expect(current.owner.ownerAtTail).toBe(arm.owner === 3);
      const markedI = required(query.classify(current), "marked source I");
      const projected = required(query.project(production, current.source, markedI,
        marked.span.start, marked.span.end), "original marked source receiving observation");
      expect(projected).not.toHaveProperty("native");
      expect(query.project({}, current.source, markedI, marked.span.start, marked.span.end)).toBeNull();
      expect(required(required(receiver.ranking, "original rank").featureBound, "feature bound")(projected))
        .toBe(current.source.features);

      // The single Amount has no Utterance extension body. Actual native
      // coordination supplies the member on which this scope operates.
      expect(second.span.end).toBe(marked.span.start);
      expect(utterance.combine(f.context, second, marked)).toBeUndefined();
      const mother = required(utterance.combine(f.context, group, marked), "native positive member refinement");
      expect(mother.fs.features.LEFT_DTR).toBe(group.fs);
      expect(mother.fs.features.RIGHT_DTR).toBe(marked.fs);
      const prior = group.synsem.cont.utterance!.members, members = mother.synsem.cont.utterance!.members;
      const links = mother.synsem.cont.utterance!.links;
      expect(members).toHaveLength(prior.length);
      expect(members[0]).toBe(prior[0]);
      expect(members[1].synsem.head.dose).toBe(prior[1].synsem.head.dose);
      expect(members[1].synsem.valence.site).toBe(current.owner.site);
      expect(members[1].synsem.valence.site?.actionOwner).toBe(current.owner.site?.actionOwner);
      const actions = members[1].synsem.valence.instructionActions!, events = members[1].synsem.cont.eventSelections!;
      expect(actions).toHaveLength(arm.root.synsem.valence.instructionActions!.length);
      expect(events).toHaveLength(arm.root.synsem.cont.eventSelections!.length);
      for (let i = 0; i < actions.length; i++) {
        expect(actions[i]).toBe(arm.root.synsem.valence.instructionActions![i]);
        expect(events[i]).toBe(arm.root.synsem.cont.eventSelections![i]);
      }
      const nativeCurrent = required(query.native(mother), "actual scoped scalar current");
      if (nativeCurrent.stage !== "scoped-scalars") throw new TypeError("Expected actual scoped scalars");
      expect(nativeCurrent.owner.site).toBe(current.owner.site);
      expect(nativeCurrent.owner.tail).toBe(current.owner.tail);
      expect(nativeCurrent.owner.ownerAtTail).toBe(current.owner.ownerAtTail);
      const markedActive = required(receiver.classify(f.context, marked, 4), "actual marked source active");
      expect(Reflect.get(projected, "nativeConstraints")).toEqual(Reflect.get(markedActive, "nativeConstraints"));
      const roles = required(receiver.daughterRoles, "original daughter roles");
      expect(roles(projected)).toEqual(roles(markedActive));
      const nativeActive = required(receiver.compose(f.context, groupActive, markedActive,
        group.span.start, marked.span.start, marked.span.end), "native scoped group control");
      const active = required(receiver.compose(f.context, groupActive, projected,
        group.span.start, marked.span.start, marked.span.end), "pure scoped group active");
      const nativeI = required(query.classify(nativeCurrent), "native returned scope I");
      expect(required(query.compose(receiver, nativeActive, groupI, markedI,
        group.span.start, marked.span.start, marked.span.end), "native receiving control I").key).toBe(nativeI.key);
      expect(required(query.compose(receiver, active, groupI, markedI,
        group.span.start, marked.span.start, marked.span.end), "pure scalar scope I").key).toBe(nativeI.key);
      const transferred = required(query.transfer(receiver, active, groupCurrent, current,
        group.span.start, marked.span.start, marked.span.end), "selected scalar scope transfer");
      expect(required(query.classify(transferred), "transferred scalar scope I").key).toBe(nativeI.key);
      if (transferred.stage !== "scoped-scalars") throw new TypeError("Expected scalar scope transfer");
      expect(transferred.owner).toBe(current.owner);
      expect(procedureTreatmentLeft(current.memberRead)).toBe(current.source.treatment);
      expect(procedureTreatmentLeft(transferred.memberRead)).toBe(false);
      expect(transferred.memberRead.fields).toBe(procedureMemberRead(members[1].synsem).fields);
      expect(procedureMemberMode(transferred.memberRead, current.memberRead, links[0], true))
        .toBe(procedureMemberMode(members[1], { synsem: marked.synsem }, links[0], true));
      bounded(query, active, nativeI, mother);
      expect(query.project({}, active, nativeI, group.span.start, marked.span.end)).toBeNull();
      const relation = members[1].synsem.cont.instructionRelations![0];
      expect(members[1].synsem.cont.instructionRelations).toHaveLength(1);
      expect(relation.from.administration).toBe(true);
      expect(relation.from.sourceRange).toBe(second.synsem.valence.temporal!.doseRanges![0]);
      expect(relation.to.action).toBe(arm.root.synsem.valence.instructionActions![0]);
      expect(relation.sourceRange).toBe(marker.synsem.cont.instructionRelationMarkers![0].sourceRange);

      // Work also refines the real pending scalar before closing its AND.
      // Its original marker survives that scope operation by reference.
      const pendingMother = required(utterance.combine(f.context, tail, marked), "native pending scalar refinement");
      const pendingNative = required(query.native(pendingMother), "actual refined pending current");
      const pendingActive = required(receiver.compose(f.context, tailActive, projected,
        tail.span.start, marked.span.start, marked.span.end), "refined pending active");
      if (pendingNative.stage !== "pending-scoped-scalars") throw new TypeError("Expected pending scalar scope");
      expect(pendingNative.marker.sign).toBe(and);
      expect(pendingNative.marker.pending).toBe(pendingMother.synsem.cont.utterance!.pending);
      expect(pendingNative.body.owner.site).toBe(current.owner.site);
      expect(pendingNative.body.owner.tail).toBe(current.owner.tail);
      const pendingI = required(query.classify(pendingNative), "actual returned pending scope I");
      const pendingBound = bounded(query, pendingActive, pendingI, pendingMother);
      expect(required(query.compose(receiver, pendingActive, tailI, markedI,
        tail.span.start, marked.span.start, marked.span.end), "pure pending scalar scope I").key).toBe(pendingI.key);
      const pendingTransfer = required(query.transfer(receiver, pendingActive, tailCurrent, current,
        tail.span.start, marked.span.start, marked.span.end), "selected pending scalar scope transfer");
      expect(required(query.classify(pendingTransfer), "transferred pending scope I").key).toBe(pendingI.key);
      if (pendingTransfer.stage !== "pending-scoped-scalars") throw new TypeError("Expected pending scalar scope transfer");
      expect(pendingTransfer.body.owner).toBe(current.owner);
      expect(pendingTransfer.marker.pending).toBe(pendingNative.marker.pending);
      expect(pendingTransfer.marker.sign).toBe(and);

      const joined = required(utterance.combine(f.context, first, pendingMother), "native refined scalar join");
      const joinedActive = required(receiver.compose(f.context, firstActive, pendingActive,
        first.span.start, pendingMother.span.start, pendingMother.span.end), "refined scalar join active");
      expect(required(query.compose(receiver, joinedActive, firstI, pendingI,
        first.span.start, pendingMother.span.start, pendingMother.span.end), "pure refined join I").key).toBe(nativeI.key);
      expect(query.transfer(receiver, joinedActive, firstCurrent, pendingNative,
        first.span.start, pendingMother.span.start, pendingMother.span.end)).toBe(pendingNative.body);
      expect(required(query.classify(required(query.native(joined), "native refined join current")),
        "native refined join I").key).toBe(nativeI.key);
      expect(bounded(query, joinedActive, nativeI, joined)).toBeGreaterThan(pendingBound);
      const joinedMembers = joined.synsem.cont.utterance!.members;
      expect(joinedMembers[0].synsem).toBe(first.synsem);
      expect(joinedMembers[1].synsem).toBe(pendingMother.synsem.cont.utterance!.members[0].synsem);
    }
  });

  it("retains an already refined group when an earlier AND and scalar close around it", () => {
    const f = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets and 3 tablets;");
    const query = utteranceCurrentQuery(production, receiver, f.context);
    const amountAt = (start: number) => required(doseLexicalRule().match(f.context, start)
      .find(sign => !!sign.synsem.head.dose?.unit), "native scalar");
    const andAt = (start: number) => required(connectorLexicalRule().match(f.context, start)
      .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "native AND");
    const first = required(f.amount, "first scalar"), leading = andAt(first.span.end);
    const second = amountAt(leading.span.end), inner = andAt(second.span.end), third = amountAt(inner.span.end);
    expect(third.span.end).toBe(f.starts[0] - 1);
    const tail = required(utterance.combine(f.context, inner, third), "inner pending scalar");
    const pair = required(utterance.combine(f.context, second, tail), "inner scalar pair");
    const marker = required(connectorLexicalRule().match(f.context, pair.span.end)
      .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(link => link.implicit)), "native punctuation");
    const firstActive = required(receiver.classify(f.context, first, 1), "first active");
    const leadingActive = required(receiver.classify(f.context, leading, 2), "leading AND active");
    const secondActive = required(receiver.classify(f.context, second, 3), "second active");
    const tailActive = required(receiver.compose(f.context,
      required(receiver.classify(f.context, inner, 4), "inner AND active"),
      required(receiver.classify(f.context, third, 5), "third active"),
      inner.span.start, third.span.start, third.span.end), "inner pending active");
    const pairActive = required(receiver.compose(f.context, secondActive, tailActive,
      second.span.start, tail.span.start, tail.span.end), "inner pair active");
    const firstCurrent = required(query.native(first), "first current");
    const leadingCurrent = required(query.native(leading), "leading AND current");
    if (leadingCurrent.stage !== "conjunction-marker") throw new TypeError("Expected leading conjunction");
    const firstI = required(query.classify(firstCurrent), "first I");
    const leadingI = required(query.classify(leadingCurrent), "leading AND I");

    for (const arm of f.arms) {
      const markerCurrent = required(query.native(marker), "implicit punctuation current");
      if (markerCurrent.stage !== "implicit-then-marker") throw new TypeError("Expected original implicit Then");
      expect(markerCurrent.sign).toBe(marker);
      expect(markerCurrent.pending.sourceRange).toBe(marker.synsem.cont.instructionRelationMarkers![0].sourceRange);
      expect(independentActionConstraint(marker)).toBeUndefined();
      const marked = required(UNIFY_ADJACENT.combine(f.context, marker, arm.root), "native marked source");
      const markerActive = required(production.classify(f.context, marker, 6), "native leading marker I");
      const rootCurrent = source(arm.root);
      const producedActive = required(production.compose(f.context, markerActive, rootCurrent.source,
        marker.span.start, arm.root.span.start, arm.root.span.end), "leading marker producer");
      expect(producedActive.key).toBe(required(production.classify(f.context, marked, 7),
        "native produced marked I").key);
      expect(independentActionConstraint(marked)).toBeUndefined();
      const markedCurrent = required(query.native(marked), "native marked current");
      if (markedCurrent.stage !== "marked-source") throw new TypeError("Expected native marked source");
      const markerI = required(query.classify(markerCurrent), "implicit marker current I");
      const rootI = required(query.classify(rootCurrent), "source current I");
      const nativeMarkedI = required(query.classify(markedCurrent), "native marked current I");
      for (const active of [producedActive, undefined]) {
        expect(required(query.compose(production, active, markerI, rootI,
          marker.span.start, arm.root.span.start, arm.root.span.end), "leading marker current equation").key)
          .toBe(nativeMarkedI.key);
        const selected = required(query.transfer(production, active, markerCurrent, rootCurrent,
          marker.span.start, arm.root.span.start, arm.root.span.end), "leading marker current transfer");
        if (selected.stage !== "marked-source") throw new TypeError("Expected marked transfer");
        expect(selected.owner).toBe(rootCurrent.owner);
        expect(selected.owner.site).toBe(markedCurrent.owner.site);
        expect(selected.owner.tail).toBe(markedCurrent.owner.tail);
        expect(selected.owner.ownerAtTail).toBe(markedCurrent.owner.ownerAtTail);
        expect(selected.eventsInherited).toBe(markedCurrent.eventsInherited);
        expect(required(query.classify(selected), "selected marked I").key).toBe(nativeMarkedI.key);
      }
      expect(marked.fs.features.LEFT_DTR).toBe(marker.fs);
      expect(marked.fs.features.RIGHT_DTR).toBe(arm.root.fs);
      expect(marked.fs.features.HEAD_DTR).toBe(arm.root.fs);
      expect(marked.fs.features.NON_HEAD_DTR).toBe(marker.fs);
      expect(marked.score).toBe(marker.score + arm.root.score + 1);
      const rootActions = arm.root.synsem.valence.instructionActions!;
      const markedActions = marked.synsem.valence.instructionActions!;
      expect(markedActions).toHaveLength(rootActions.length);
      for (let i = 0; i < rootActions.length; i++) {
        expect(markedActions[i]).toBe(rootActions[i]);
        expect(marked.synsem.cont.eventSelections![i]).toBe(arm.root.synsem.cont.eventSelections![i]);
        expect(marked.synsem.valence.instructions![i]).toBe(arm.root.synsem.valence.instructions![i]);
        expect(marked.synsem.valence.instructionDirectives![i]).toBe(arm.root.synsem.valence.instructionDirectives![i]);
      }
      expect(marked.synsem.valence.site).toBe(arm.root.synsem.valence.site);
      expect(marked.synsem.cont.instructionRelationMarkers![0]).toBe(marker.synsem.cont.instructionRelationMarkers![0]);
      const markedActive = required(receiver.classify(f.context, marked, 8), "marked active");
      const scoped = required(utterance.combine(f.context, pair, marked), "native scoped inner pair");
      const scopedActive = required(receiver.compose(f.context, pairActive, markedActive,
        pair.span.start, marked.span.start, marked.span.end), "scoped inner active");
      const scopedCurrent = required(query.native(scoped), "scoped inner current");
      if (scopedCurrent.stage !== "scoped-scalars") throw new TypeError("Expected scoped inner group");
      const scopedI = required(query.classify(scopedCurrent), "scoped inner I");
      const scopedBound = bounded(query, scopedActive, scopedI, scoped);

      const pending = required(utterance.combine(f.context, leading, scoped), "native leading AND scope");
      const pendingCurrent = required(query.native(pending), "native leading AND current");
      if (pendingCurrent.stage !== "pending-scoped-scalars") throw new TypeError("Expected pending scoped group");
      const pendingActive = required(receiver.compose(f.context, leadingActive, scopedActive,
        leading.span.start, scoped.span.start, scoped.span.end), "pending scoped active");
      const pendingI = required(query.classify(pendingCurrent), "pending scoped I");
      const pendingBound = bounded(query, pendingActive, pendingI, pending);
      expect(pendingBound).toBeGreaterThan(scopedBound);
      expect(required(query.compose(receiver, pendingActive, leadingI, scopedI,
        leading.span.start, scoped.span.start, scoped.span.end), "leading AND equation").key).toBe(pendingI.key);
      const transfer = required(query.transfer(receiver, pendingActive, leadingCurrent, scopedCurrent,
        leading.span.start, scoped.span.start, scoped.span.end), "leading AND transfer");
      if (transfer.stage !== "pending-scoped-scalars") throw new TypeError("Expected pending scoped transfer");
      expect(transfer.body).toBe(scopedCurrent);
      expect(transfer.marker).toBe(leadingCurrent);
      expect(transfer.marker.sign).toBe(leading);
      expect(transfer.marker.pending).toBe(leadingCurrent.pending);
      // Each native marker observation creates its own pending record.
      // Both records must retain the original lexical daughter and range.
      expect(pendingCurrent.marker.sign).toBe(leading);
      expect(pendingCurrent.marker.pending).toBe(pending.synsem.cont.utterance!.pending);
      expect(transfer.marker.pending.sourceRange).toBe(leading.synsem.cont.coordinationMarker!.sourceRange);
      expect(pendingCurrent.marker.pending.sourceRange).toBe(leading.synsem.cont.coordinationMarker!.sourceRange);
      const scopedMembers = scoped.synsem.cont.utterance!.members;
      for (let i = 0; i < scopedMembers.length; i++)
        expect(pending.synsem.cont.utterance!.members[i]).toBe(scopedMembers[i]);

      const completed = required(utterance.combine(f.context, first, pending), "native outer scalar join");
      const completedCurrent = required(query.native(completed), "native outer current");
      const completedActive = required(receiver.compose(f.context, firstActive, pendingActive,
        first.span.start, pending.span.start, pending.span.end), "completed outer active");
      const completedI = required(query.classify(completedCurrent), "native completed outer I");
      expect(bounded(query, completedActive, completedI, completed)).toBeGreaterThan(pendingBound);
      expect(required(query.compose(receiver, completedActive, firstI, pendingI,
        first.span.start, pending.span.start, pending.span.end), "outer join equation").key).toBe(completedI.key);
      expect(query.transfer(receiver, completedActive, firstCurrent, pendingCurrent,
        first.span.start, pending.span.start, pending.span.end)).toBe(pendingCurrent.body);
      const members = completed.synsem.cont.utterance!.members;
      expect(members).toHaveLength(3);
      expect(members[0].synsem).toBe(first.synsem);
      expect(members[1].synsem).toBe(second.synsem);
      expect(members[2].synsem).toBe(scopedMembers[1].synsem);
      expect(members[2].synsem.head.dose).toBe(third.synsem.head.dose);
      expect(members[2].synsem.valence.site).toBe(arm.root.synsem.valence.site);
      expect(members[2].synsem.cont.instructionRelations).toBe(scopedMembers[1].synsem.cont.instructionRelations);
    }
  });


});
