import { expect, it } from "vitest";
import "../src/index";
import { AdviceRelation } from "../src/types";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { UTTERANCE_RULE, UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { inheritedOrderedEvents, selectedActionOccurrences } from "../src/hpsg/action-binding";
import type { HpsgSign } from "../src/hpsg/signature";
import type { HpsgUtterance } from "../src/hpsg/utterance-model";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

function required<T>(value: T | null | undefined, stage: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + stage);
  return value;
}

function assertRefinement(mother: HpsgSign, before: HpsgUtterance,
  source: HpsgSign, owner: number, native: HpsgSign) {
  const value = required(mother.synsem.cont.utterance, "refined scalar members");
  const expected = required(native.synsem.cont.utterance, "original native refinement");
  expect(value.pending).toEqual(expected.pending);
  expect(value.members).toHaveLength(before.members.length);
  for (let i = 0; i + 1 < value.members.length; i++) {
    expect(value.members[i]).toBe(before.members[i]);
    expect(value.members[i].synsem).toBe(before.members[i].synsem);
  }
  const tail = value.members.length - 1;
  const last = value.members[tail], previous = before.members[tail];
  expect(last).not.toBe(previous);
  expect(last.synsem).not.toBe(previous.synsem);
  expect(last.synsem.head.dose).toBe(previous.synsem.head.dose);
  expect(last.sourceRange).toEqual(expected.members[tail].sourceRange);
  expect(last.phase).toBe(previous.phase);
  expect(last.synsem.head.method).toBeUndefined();
  expect(last.synsem.head.route).toBeUndefined();
  expect(last.synsem.head.schedule).toBeUndefined();
  expect(last.synsem.valence.site).toBe(source.synsem.valence.site);
  expect(last.synsem.valence.site?.actionOwner).toBe(source.synsem.valence.site?.actionOwner);
  const actions = required(last.synsem.valence.instructionActions, "refined native Actions");
  const originalActions = required(source.synsem.valence.instructionActions, "source Actions");
  const events = required(last.synsem.cont.eventSelections, "refined native Events");
  const originalEvents = required(source.synsem.cont.eventSelections, "source Events");
  expect(actions).toHaveLength(originalActions.length);
  expect(events).toHaveLength(originalEvents.length);
  for (let i = 0; i < actions.length; i++) expect(actions[i]).toBe(originalActions[i]);
  for (let i = 0; i < events.length; i++) expect(events[i]).toBe(originalEvents[i]);
  const siteOwner = required(last.synsem.valence.site?.actionOwner, "original Site owner");
  expect(selectedActionOccurrences(actions).get(siteOwner)).toBe(owner);
  expect(inheritedOrderedEvents(actions, events)).toBe(true);
  // Native completion can remove the scalar cadence donor. Compare the
  // actual native links rather than requiring the old donor to survive.
  expect(value.links).toEqual(expected.links);
}

it("delivers both original marked-source scalar refinements through native Work with their current observation", () => {
  const f = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
  const first = required(f.amount, "first scalar");
  const and = required(connectorLexicalRule().match(f.context, first.span.end)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "original scalar AND");
  const second = required(doseLexicalRule().match(f.context, and.span.end)
    .find(sign => Boolean(sign.synsem.head.dose?.unit) && sign.span.end === f.starts[0] - 1), "second scalar");
  const markedSecond = required(UTTERANCE_RULE.combine(f.context, and, second), "native marked second scalar");
  const originalGroup = required(UTTERANCE_RULE.combine(f.context, first, markedSecond), "native scalar group");
  const originalMembers = required(originalGroup.synsem.cont.utterance, "original scalar members");
  const marker = required(connectorLexicalRule().match(f.context, originalGroup.span.end)
    .find(sign => sign.span.end === f.starts[0] && sign.synsem.cont.instructionRelationMarkers
      ?.some(relation => relation.kind === AdviceRelation.Then && relation.implicit)), "native semicolon marker");
  const branches = f.arms.map(arm => {
    const marked = required(UNIFY_ADJACENT.combine(f.context, marker, arm.root), "original marked Site source");
    const native = required(UTTERANCE_RULE.combine(f.context, originalGroup, marked), "positive native refinement");
    expect(native.fs.features.LEFT_DTR).toBe(originalGroup.fs);
    expect(native.fs.features.RIGHT_DTR).toBe(marked.fs);
    assertRefinement(native, originalMembers, arm.root, arm.owner, native);
    return { arm, marked, native };
  });

  // Native UNIFY already supplied the actual marked source. The existing
  // Utterance Work must build the scalar group and its refined mother.
  const inputs = [first, and, second, ...branches.map(branch => branch.marked)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < inputs.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(inputs[i], { created: order, first: order });
  }
  const attempts: { left: HpsgSign; right: HpsgSign }[] = [];
  const rules = [UTTERANCE_RULE];
  const forest = constraintForest(f.context, { lexicalRules: [], phraseRules: rules },
    new Set(rules), inputs, f.tokens.length, () => 0, orders, true,
    undefined, undefined, undefined, undefined, undefined,
    (_rule, left, right) => { attempts.push({ left, right }); return true; });
  const output: HpsgSign[] = [];
  forest.selectComplete(sign => output.push(sign), () => false);
  const delivered: HpsgSign[] = [];
  for (const branch of branches) {
    const mother = required(output.find(sign => sign.span.start === 0 && sign.span.end === f.tokens.length &&
      sign.synsem.cont.utterance?.members.length === 2 &&
      sign.synsem.cont.utterance.members[1].synsem.valence.site === branch.arm.root.synsem.valence.site),
      "Work refinement for Site owner " + branch.arm.owner);
    const members = required(mother.synsem.cont.utterance, "delivered scalar group");
    expect(members.pending).toBeUndefined();
    expect(members.members[0].synsem).toBe(first.synsem);
    expect(members.members[0].synsem.head.dose).toBe(first.synsem.head.dose);
    expect(members.members[1].synsem.head.dose).toBe(second.synsem.head.dose);
    expect(members.members[1].sourceRange).toEqual(branch.native.synsem.cont.utterance!.members[1].sourceRange);

    // Follow only actual native invocations and their original daughter FS.
    // Refinement can precede or follow closing the scalar conjunction.
    const pending = [mother], seen = new Set<HpsgSign>();
    let refinement: { mother: HpsgSign; left: HpsgSign; right: HpsgSign } | undefined;
    while (pending.length) {
      const actual = pending.pop()!;
      if (seen.has(actual) || inputs.indexOf(actual) >= 0) continue;
      seen.add(actual);
      const pair = required(attempts.find(attempt =>
        actual.fs.features.LEFT_DTR === attempt.left.fs && actual.fs.features.RIGHT_DTR === attempt.right.fs),
        "original native daughter chain");
      if (pair.right === branch.marked) { refinement = { mother: actual, ...pair }; break; }
      pending.push(pair.left, pair.right);
    }
    const selected = required(refinement, "original marked-source refinement in delivered proof");
    const before = required(selected.left.synsem.cont.utterance, "Work-built scalar prefix");
    const expected = required(UTTERANCE_RULE.combine(f.context, selected.left, selected.right),
      "original native refinement at selected association");
    assertRefinement(selected.mother, before, branch.arm.root, branch.arm.owner, expected);
    expect(members.members[1].synsem).toBe(selected.mother.synsem.cont.utterance!.members[
      selected.mother.synsem.cont.utterance!.members.length - 1].synsem);
    delivered.push(mother);
  }

  // This is the current-state closure under test. The original native
  // operation and every output identity above must succeed first.
  const query = required(UTTERANCE_RULE.currentQuery?.(f.context), "registered current query");
  for (const mother of delivered) {
    const current = required(query.native(mother), "current observation for positive native refinement");
    required(query.classify(current), "current interface for positive native refinement");
  }
});
