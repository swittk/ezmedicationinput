import { expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import type { UtteranceCurrent } from "../src/hpsg/utterance";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { constraintCarrier, constraintCurrentQuery } from "../src/hpsg/constraint-forest";
import type { ConstraintNode, ConstraintEdge, ConstraintProducer, ConstraintQueryRow } from "../src/hpsg/constraint-forest";
import { nativeDerivationReader } from "../src/hpsg/agenda-derivations";
import type { AgendaOrder } from "../src/hpsg/agenda-order";
import type { HpsgSign } from "../src/hpsg/signature";

function selectedChoices(domain: { leafChoices(): { values: readonly number[]; length: number } }): number[] {
  const cut = domain.leafChoices();
  return cut.values.slice(0, cut.length);
}

function required<T>(value: T | undefined | null, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

it("keeps actual equal-I Site-owner alternatives correlated through original query domains and pending edge", () => {
  const f = nativeIndependentOwnerReadings(true);
  const marker = required(f.sequence, "sequence marker");
  const production = required(UNIFY_ADJACENT.restricted, "V9 descriptor");
  const rule = utterancePhraseRule(production);
  const sourcePlan = compileDaughterPlan(UNIFY_ADJACENT, f.context);
  const receiverPlan = compileDaughterPlan(rule, f.context);
  const sourceConstraint = required(sourcePlan.constraint, "compiled source constraint");
  const receiverConstraint = required(receiverPlan.constraint, "compiled receiver constraint");
  const query = required(receiverPlan.currentQuery, "bound native current query");
  expect(sourcePlan.production).toBe(UNIFY_ADJACENT);
  expect(sourceConstraint.production).toBe(production);
  expect(receiverPlan.production).toBe(rule);
  expect(receiverConstraint.production).toBe(rule.restricted);

  // This component control supplies only the existing plan binding consumed
  // by query/domain construction. It does not exercise the producer's Work
  // driver or substitute a query transfer for actual native realization.
  const sourceBinding = { plan: sourcePlan, rule: 0 } as ConstraintProducer;
  const receiverBinding = { plan: receiverPlan, rule: 1 } as ConstraintProducer;
  const shared: { nodes: ConstraintNode[]; leaves: ConstraintNode[] } = { nodes: [], leaves: [] };
  const sourceCarrier = constraintCarrier(f.tokens.length, shared, sourcePlan);
  const receiverCarrier = constraintCarrier(f.tokens.length, shared, receiverPlan);
  const sourceActive = f.arms.map((arm, i) => required(sourceConstraint.classify(arm.root, i), "actual V9 source"));
  expect(sourceActive[0].key).toBe(sourceActive[1].key);
  const nativeChoices = Object.freeze(f.arms.map(arm => arm.root));
  const root: ConstraintNode = {
    id: -1, start: f.arms[0].root.span.start, end: f.arms[0].root.span.end,
    active: sourceActive[0], nativeChoices, edges: [], producer: sourceBinding
  };
  sourceCarrier.index(root); sourceCarrier.setCell(root.start, root.end, root.active.key, root);
  const markerActive = required(receiverConstraint.classify(marker, 10), "actual marker constraint");
  const markerNode: ConstraintNode = {
    id: -1, start: marker.span.start, end: marker.span.end, active: markerActive,
    nativeChoices: Object.freeze([marker]), edges: [], producer: receiverBinding
  };
  receiverCarrier.index(markerNode);
  receiverCarrier.setCell(markerNode.start, markerNode.end, markerActive.key, markerNode);

  const relation = constraintCurrentQuery(receiverPlan);
  const sourceRows = relation.rows(root);
  expect(sourceRows.unresolved).toBe(false);
  expect(sourceRows.rows).toHaveLength(2);
  const byChoice: ConstraintQueryRow[] = [];
  for (const row of sourceRows.rows) {
    expect(row.node).toBe(root);
    const indexes = Array.from(row.native.keys());
    expect(indexes).toHaveLength(1);
    byChoice[indexes[0]] = row;
    const domain = required(relation.domain([row]), "source query domain");
    expect(domain.node).toBe(root);
    expect(selectedChoices(domain)).toEqual(indexes);
  }
  expect(byChoice[0]).not.toBe(byChoice[1]);
  expect(byChoice[0].active!.key).not.toBe(byChoice[1].active!.key);
  const projected = byChoice.map(row => required(relation.project(row), "receiving source interface"));
  // Same receiving source I, distinct original correlated current supports.
  expect(projected[0].key).toBe(projected[1].key);
  const pendingActive = required(receiverConstraint.compose(markerActive, projected[0],
    marker.span.start, root.start, root.end), "original pending equation");
  expect(required(receiverConstraint.compose(markerActive, projected[1],
    marker.span.start, root.start, root.end), "second original pending equation").key).toBe(pendingActive.key);
  const pendingNode: ConstraintNode = {
    id: -1, start: marker.span.start, end: root.end, active: pendingActive,
    edges: [], producer: receiverBinding
  };
  const edge: ConstraintEdge = { left: markerNode, right: root, mother: pendingNode, active: pendingActive };
  pendingNode.edges.push(edge);
  receiverCarrier.index(pendingNode);
  receiverCarrier.setCell(pendingNode.start, pendingNode.end, pendingActive.key, pendingNode);
  const nativeMothers = nativeChoices.map(sign => required(rule.combine(f.context, marker, sign), "actual pending mother"));
  const pendingRows = relation.rows(pendingNode);
  expect(pendingRows.unresolved).toBe(false);
  expect(pendingRows.rows).toHaveLength(2);
  expect(relation.stats.transfers).toBe(0);
  expect(relation.stats.pairs).toBe(2);

  const orders = new WeakMap<HpsgSign, AgendaOrder>();
  orders.set(marker, { kind: "lexical", index: 0 });
  for (let i = 0; i < nativeChoices.length; i++)
    orders.set(nativeChoices[i], { kind: "lexical", index: i + 1 });
  const read = nativeDerivationReader<ConstraintNode, ConstraintEdge>({
    leaf: node => node.nativeChoices?.map(sign => required(orders.get(sign), "native input order")),
    nativeOrder: (node, index) => orders.get(node.nativeChoices![index]),
    daughters: node => node.edges,
    edgePosition: (node, original) => node.edges.indexOf(original),
    ruleIndex: original => original.mother!.producer!.rule
  });
  const seen = new Set<number>();
  for (const row of pendingRows.rows) {
    const domain = required(relation.domain([row]), "pending query domain");
    expect(domain.node).toBe(pendingNode);
    expect(Array.from(domain.originalEdges())).toEqual([edge]);
    const pairs = Array.from(domain.daughters(edge));
    expect(pairs).toHaveLength(1);
    expect(pairs[0].left.node).toBe(markerNode);
    expect(pairs[0].right.node).toBe(root);
    expect(selectedChoices(pairs[0].left)).toEqual([0]);
    const indexes = selectedChoices(pairs[0].right);
    expect(indexes).toHaveLength(1);
    const index = indexes[0];
    seen.add(index);
    const cursor = read([pendingNode], [domain]);
    const proof = required(cursor.take(), "restricted original proof");
    expect(cursor.take()).toBeUndefined();
    expect(proof.node).toBe(pendingNode);
    expect(proof.edge).toBe(edge);
    expect(proof.left!.node).toBe(markerNode);
    expect(proof.left!.leafChoice).toBe(0);
    expect(proof.right!.node).toBe(root);
    expect(proof.right!.leafChoice).toBe(index);
    expect(relation.accepts(row, proof)).toBe(true);
    const current = required(relation.selected(row, proof), "selected current value") as UtteranceCurrent;
    const actual = required(query.native(nativeMothers[index]), "native pending observation") as UtteranceCurrent;
    if (current.stage !== "pending-member" || actual.stage !== "pending-member")
      throw new TypeError("Expected actual pending member views");
    const selected = nativeChoices[index], actions = selected.synsem.valence.instructionActions!;
    expect(current.body.owner.site).toBe(selected.synsem.valence.site);
    expect(current.body.owner.site).toBe(actual.body.owner.site);
    expect(current.body.owner.tail).toBe(actions[actions.length - 1]);
    expect(current.body.owner.tail).toBe(actual.body.owner.tail);
    expect(current.body.owner.ownerAtTail).toBe(index === 1);
    expect(current.body.owner.ownerAtTail).toBe(actual.body.owner.ownerAtTail);
    expect(current.marker.sign).toBe(marker);
    expect(nativeMothers[index].fs.features.LEFT_DTR).toBe(marker.fs);
    expect(nativeMothers[index].fs.features.RIGHT_DTR).toBe(selected.fs);
    for (const other of pendingRows.rows) if (other !== row) {
      expect(relation.accepts(other, proof)).toBe(false);
      expect(relation.selected(other, proof)).toBeUndefined();
    }
  }
  expect(Array.from(seen).sort()).toEqual([0, 1]);
  expect(root.nativeChoices).toBe(nativeChoices);
  expect(root.nativeChoices![0]).toBe(f.arms[0].root);
  expect(root.nativeChoices![1]).toBe(f.arms[1].root);
  expect(relation.stats.transfers).toBe(2);
  expect(relation.stats.native).toBe(3);
});

it("uses the open connector's roles for either original Site owner, not for terminal inheritance", () => {
  const f = nativeIndependentOwnerReadings(true, false, false, "1 tablet", ".");
  const rule = utterancePhraseRule(UNIFY_ADJACENT.restricted);
  const plan = required(compileDaughterPlan(rule, f.context).constraint, "receiver");
  const source = required(compileDaughterPlan(UNIFY_ADJACENT, f.context).constraint, "source");
  const link = required(f.sequence, "original sequence connector");
  const marker = required(plan.classify(link, 10), "selected connector");
  const whole = required(plan.constructedRoles?.(plan.production), "producer-wide roles");
  for (const arm of f.arms) {
    const root = arm.root;
    const first = required(source.classify(root, 1), "source with the selected Site owner");
    const query = required(rule.currentQuery?.(f.context), "native receiving query");
    const input = required(query.classify(required(query.native(root), "selected native current")), "native source interface");
    const current = required(query.project(source.production, first, input, root.span.start, root.span.end), "projected source");
    const member = required(plan.compose(marker, current, link.span.start, root.span.start, root.span.end), "marked member");
    const actual = required(rule.combine(f.context, link, root), "actual pending member");
    expect(actual.synsem.cont.utterance?.pending?.kind).toBe("sequence");
    const narrower = plan.constructedRoles?.(plan.production, member, root.span.end);
    expect(narrower).toEqual(rule.restricted!.daughterRoles!(member));
    expect(narrower).not.toEqual(whole);
    expect(plan.constructedRoles?.(plan.production, member, f.context.limit)).toEqual(whole);
  }
});
