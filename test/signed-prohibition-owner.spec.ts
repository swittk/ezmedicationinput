import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdvicePolarity, AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { signedMemberFactors } from "../src/hpsg/signed-member-factors";
import { clinicalMemberInputs } from "../src/hpsg/clinical-daughter-domains";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

function prohibited(n: number, timed = false) {
  const tokens = tokenize("or avoid 1 ".repeat(n) + (timed ? "daily noon if" : "if"));
  const starts: { sign: HpsgSign }[][] = tokens.map(() => []);
  const frames: AdviceFrame[] = [];
  for (let i = 0; i < n; i++) {
    const k = 3 * i;
    const span = { start: tokens[k + 1].sourceStart, end: tokens[k + 2].sourceEnd };
    const owner = { force: AdviceForce.Instruction, predicate: { lemma: "avoid" }, polarity: AdvicePolarity.Negate,
      args: [{ role: AdviceArgumentRole.Amount, quantity: { value: 1 },
        span: { start: tokens[k + 2].sourceStart, end: span.end } }], span, sourceText: "avoid 1" } as AdviceFrame;
    frames.push(owner);
    const marker = { coordination: "disjunction", sourceRange: { start: tokens[k].sourceStart, end: tokens[k].sourceEnd } };
    starts[k].push({ sign: lexicalSign({ type: "connector-sign", tokens: [tokens[k]], rule: "test.or",
      synsem: { head: {}, valence: {}, cont: { coordinationMarker: marker } } as HpsgSynsem }) });
    starts[k + 1].push({ sign: lexicalSign({ type: "instruction-sign", tokens: tokens.slice(k + 1, k + 3), rule: "test.avoid",
      synsem: { head: {}, valence: { instructionActions: [owner],
        instructionDirectives: [{ frame: owner, explicit: true, head: span }] }, cont: {} } as HpsgSynsem }) });
  }
  const end = tokens.length - 1;
  const time = { role: AdviceArgumentRole.Time, text: "noon",
    span: { start: tokens[end - 1].sourceStart, end: tokens[end - 1].sourceEnd } };
  const cadence = { role: AdviceArgumentRole.Time, text: "daily",
    span: { start: tokens[end - 2].sourceStart, end: tokens[end - 2].sourceEnd } };
  if (timed) {
    starts[end - 2].push({ sign: lexicalSign({ type: "schedule-sign", tokens: [tokens[end - 2]], rule: "test.cadence",
      synsem: { head: { schedule: { frequency: 1 } }, valence: {}, cont: {} } }) });
    starts[end - 1].push({ sign: lexicalSign({ type: "schedule-sign", tokens: [tokens[end - 1]], rule: "test.clock",
      synsem: { head: { schedule: { timeOfDay: ["12:00"] } }, valence: {
        temporal: { clocks: [{ arguments: [time] }] } }, cont: {} } as unknown as HpsgSynsem }) });
  }
  starts[end].push({ sign: { type: "medication-guard-phrase", span: { start: end, end: end + 1 },
    synsem: { head: {}, valence: { instructionCondition: {} }, cont: {} } } as HpsgSign });
  const ctx = { tokens, clinicalCache: {}, limit: tokens.length } as HpsgClauseContext;
  const inputs = clinicalMemberInputs(ctx, starts);
  expect(inputs).toHaveLength(n);
  expect(inputs.every(d => d.prohibition)).toBe(true);
  const factors = signedMemberFactors(ctx, inputs, starts, () => undefined);
  expect(factors.dependencies).toHaveLength(n);
  if (timed) expect(inputs[n - 1].daughters).toHaveLength(3);
  return { frames, factors, cadence, time };
}

it("looks up each prohibition by its signed owner across independent members", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { frames, factors } = prohibited(n);
    for (const exact of [true, false]) {
      let reads = 0;
      const members = frames.map((frame, phase) => {
        const action = exact ? preserveSelectedActionOrigin(frame, { ...frame }) : { ...frame };
        return { sourceRange: frame.span, phase, synsem: { head: {}, valence: {
          get instructionActions() { reads++; return [action]; }
        }, cont: {} } };
      });
      const root = { type: "utterance-phrase", span: { start: 0, end: 3 * n + 1 },
        synsem: { head: {}, valence: {}, cont: { utterance: { members, links: [] } } } } as unknown as HpsgSign;
      const missing: object[] = [];
      factors.unmet(root, key => missing.push(key));
      expect(missing).toHaveLength(exact ? 0 : n);
      missing.forEach((key, i) => expect(key).toBe(factors.dependencies[i]));
      expect(reads).toBeLessThanOrEqual(n);
      expect(factors.missing(root)).toBe(missing[0]);
    }
  }
});

it("requires the same negative reading to cover the cadence and clock", () => {
  const { frames: [owner], factors, cadence, time } = prohibited(1, true);
  const reading = (args: AdviceFrame["args"], polarity = AdvicePolarity.Negate) =>
    preserveSelectedActionOrigin(owner, { ...owner, args: [...owner.args, ...args], polarity });
  const synsem = (...instructionActions: AdviceFrame[]) => ({ head: {}, valence: { instructionActions }, cont: {} });
  const adjuncts = [{ synsem: synsem(reading([time])) }];
  const root = { type: "utterance-phrase", span: { start: 0, end: 6 }, synsem: {
    ...synsem(reading([cadence]), reading([cadence, time], AdvicePolarity.Affirm)),
    cont: { utterance: { members: [{ synsem: synsem(owner) }], links: [], adjuncts } }
  } } as unknown as HpsgSign;
  expect(factors.dependencies).toHaveLength(1);
  expect(factors.missing(root)).toBe(factors.dependencies[0]);
  adjuncts.push({ synsem: synsem(reading([cadence, time])) });
  expect(factors.missing(root)).toBeUndefined();
  adjuncts.pop();
  expect(factors.missing(root)).toBe(factors.dependencies[0]);
});
