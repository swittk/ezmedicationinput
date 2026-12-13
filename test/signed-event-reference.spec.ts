import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { signedMemberFactors } from "../src/hpsg/signed-member-factors";
import { clinicalMemberInputs } from "../src/hpsg/clinical-daughter-domains";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

function references(n: number) {
  const tokens = tokenize("after take 1 noon or night ".repeat(n));
  const starts: { sign: HpsgSign }[][] = tokens.map(() => []);
  const frames: AdviceFrame[] = [];
  function slot(i: number, type: HpsgSign["type"], synsem: HpsgSynsem) {
    starts[i].push({ sign: lexicalSign({ type, tokens: [tokens[i]], rule: "test." + type, synsem }) });
  }
  for (let i = 0; i < n; i++) {
    const k = 6 * i;
    const span = (j: number) => ({ start: tokens[k + j].sourceStart, end: tokens[k + j].sourceEnd });
    const amount = { role: AdviceArgumentRole.Amount, text: "1", quantity: { value: 1 }, span: span(2) };
    const frame = { force: AdviceForce.Instruction, predicate: { lemma: "take" }, args: [amount],
      span: { start: span(1).start, end: span(2).end }, sourceText: "take 1" } as AdviceFrame;
    frames.push(frame);
    slot(k, "event-head-sign", { head: {}, valence: {},
      cont: { eventSyntax: { kind: "head", heads: [{ relation: "after" }] } } } as unknown as HpsgSynsem);
    slot(k + 1, "method-sign", { head: { method: { verb: "take", headClass: "administration", actionOwner: frame } },
      valence: { instructionActions: [frame] }, cont: {} } as HpsgSynsem);
    slot(k + 2, "dose-sign", { head: { dose: { value: 1, unit: "tablet", actionBinding: { frame, argument: amount } } },
      valence: {}, cont: {} } as HpsgSynsem);
    slot(k + 3, "schedule-sign", { head: { schedule: { timeOfDay: ["12:00"] } }, valence: {}, cont: {} } as HpsgSynsem);
    slot(k + 4, "connector-sign", { head: {}, valence: {},
      cont: { coordinationMarker: { coordination: "disjunction", sourceRange: span(4) } } } as HpsgSynsem);
    slot(k + 5, "schedule-sign", { head: { schedule: { timeOfDay: ["21:00"] } }, valence: {}, cont: {} } as HpsgSynsem);
  }
  const ctx = { tokens, clinicalCache: {}, limit: tokens.length } as HpsgClauseContext;
  const inputs = clinicalMemberInputs(ctx, starts);
  expect(inputs).toHaveLength(2 * n);
  const factors = signedMemberFactors(ctx, inputs, starts, () => undefined);
  expect(factors.dependencies).toHaveLength(n);
  expect(factors.dependencies.every(d => "reference" in d && !!d.reference)).toBe(true);
  return { frames, factors };
}

function event(start: number, end: number, ...actions: AdviceFrame[]) {
  return { start, end, daughters: actions.map(action => ({ nominal: { action } })) };
}

it("checks independent signed Event owners in one pass over the members", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { frames, factors } = references(n);
    for (const exact of [true, false]) {
      let reads = 0;
      const members = frames.map((frame, i) => {
        const action = exact ? preserveSelectedActionOrigin(frame, { ...frame }) : { ...frame };
        const selected = event(6 * i, 6 * i + 6, action);
        return { sourceRange: frame.span, phase: i, synsem: { head: {}, valence: {}, cont: {
          get eventSelections() { reads++; return [selected]; }
        } } };
      });
      const root = { type: "utterance-phrase", span: { start: 0, end: 6 * n },
        synsem: { head: {}, valence: {}, cont: { utterance: { members, links: [] } } } } as unknown as HpsgSign;
      const missing: object[] = [];
      factors.unmet(root, key => missing.push(key));
      expect(missing).toHaveLength(exact ? 0 : n);
      missing.forEach((key, i) => expect(key).toBe(factors.dependencies[i]));
      expect(reads).toBeLessThanOrEqual(n);
    }
  }
});

it("requires both boundaries and the signed nominal on the same non-adjunct Event", () => {
  const { frames: [a, b], factors } = references(2);
  const selected = [event(0, 6, b), event(0, 5, a), event(1, 6, a), event(6, 12, b)];
  const adjuncts = [{ synsem: { head: {}, valence: {}, cont: { eventSelections: [event(0, 6, a)] } } }];
  const root = { type: "utterance-phrase", span: { start: 0, end: 12 }, synsem: { head: {}, valence: {},
    cont: { eventSelections: selected, utterance: { members: [], links: [], adjuncts } } } } as unknown as HpsgSign;
  expect(factors.missing(root)).toBe(factors.dependencies[0]);
  selected.push(event(0, 6, b, a));
  expect(factors.missing(root)).toBeUndefined();
  selected.pop();
  expect(factors.missing(root)).toBe(factors.dependencies[0]);
});
