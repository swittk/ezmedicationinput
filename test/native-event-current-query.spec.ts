import { expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { eventConstituentPhraseRule } from "../src/hpsg/event-constituents";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

it("excludes the actual pending Utterance from its adjacent native Event receiver", () => {
  const f = nativeIndependentOwnerReadings(true, false, true);
  const marker = required(f.sequence, "sequence marker"), head = required(f.eventHead, "Event head");
  const source = required(UNIFY_ADJACENT.restricted, "original independent producer");
  const utterance = utterancePhraseRule(source), receiver = required(utterance.restricted, "original Utterance producer");
  const current = utteranceCurrentQuery(source, receiver);
  const event = eventConstituentPhraseRule(() => current);
  const plan = compileDaughterPlan(event, f.context), query = required(plan.currentQuery, "Event current query");
  expect(plan.constraint).toBeUndefined();
  expect(query.operation).not.toBe(current.operation);
  const l = required(query.native(marker), "current sequence marker");
  const li = required(query.classify(l), "sequence interface");
  const left = required(receiver.classify(f.context, marker, 1), "actual marker active");
  for (let i = 0; i < f.arms.length; i++) {
    const root = f.arms[i].root;
    const pending = required(utterance.combine(f.context, marker, root), "actual pending native Utterance");
    expect(head.span.end).toBe(pending.span.start);
    expect(pending.synsem.cont.eventSyntax).toBeUndefined();
    expect(event.combine(f.context, head, pending)).toBeUndefined();
    const right = required(receiver.classify(f.context, root, i + 2), "actual body active");
    const active = required(receiver.compose(f.context, left, right,
      marker.span.start, root.span.start, root.span.end), "original pending active");
    const r = required(query.native(root), "current body"), ri = required(query.classify(r), "body interface");
    const pure = required(query.compose(receiver, active, li, ri,
      marker.span.start, root.span.start, root.span.end), "pending Event query interface");
    const transferred = required(query.transfer(receiver, active, l, r,
      marker.span.start, root.span.start, root.span.end), "pending current transfer");
    const native = required(query.native(pending), "actual pending native current");
    expect(required(query.classify(transferred), "transferred interface").key).toBe(pure.key);
    expect(required(query.classify(native), "native pending interface").key).toBe(pure.key);
    expect(query.project(receiver, active, pure, pending.span.start, pending.span.end)).toBeUndefined();
    expect(query.project({ ...receiver }, active, pure, pending.span.start, pending.span.end)).toBeNull();
    expect(query.project(source, active, pure, pending.span.start, pending.span.end)).toBeNull();
    expect(query.compose({ ...receiver }, active, li, ri,
      marker.span.start, root.span.start, root.span.end)).toBeNull();
    expect(pending.synsem.cont.utterance!.members[0].synsem.valence.site).toBe(root.synsem.valence.site);
  }
});
