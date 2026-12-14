import { expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { independentActionPayload, type IndependentActionSource } from "../src/hpsg/unification";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { admittedSelectedProcedure, recordSelectedProcedure, type SelectedProcedureRuns } from "../src/hpsg/procedure-spans";
import { bindTreatmentSiteDaughters, hasTreatmentSiteDaughters } from "../src/hpsg/action-scope";
import { JoinedVector, nativeSourceIdentity } from "../src/hpsg/source-history";
import type { HpsgActiveConstraint, HpsgMotherAcceptance } from "../src/hpsg/signature";

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new TypeError("Missing original native source");
  return value;
}

const fixture = nativeIndependentOwnerReadings();
const production = required(UNIFY_ADJACENT.restricted);

function observedTable(preserveHead: boolean) {
  const reads: (() => unknown)[] = [];
  const observed: { read: () => unknown; target?: object; key?: unknown }[] = [];
  const writes: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    observeLive: (read: () => unknown, target?: object, key?: unknown) => {
      reads.push(read);
      observed.push({ read, target, key });
    }
  });
  const table: SelectedProcedureRuns = {
    selected: new Map(), preserveHead, accept,
    writeLiveProperty: (target, key, before, after) => { writes.push({ target, key, before, after }); }
  };
  return { table, reads, observed, writes };
}

const fields = ["tokens", "coverage", "actions", "instructions", "events", "directives", "coordinations"] as const;
function vectorState(source: IndependentActionSource) {
  const states = new Map<JoinedVector<unknown>, unknown>();
  const pending: unknown[] = [];
  for (const field of fields) pending.push(source[field]);
  while (pending.length) {
    const value = pending.pop();
    if (!(value instanceof JoinedVector) || states.has(value)) continue;
    states.set(value, value.values);
    pending.push(value.left, value.right);
  }
  return states;
}
function unchangedVectors(states: ReturnType<typeof vectorState>) {
  for (const [source, values] of states) expect(source.values).toBe(values);
}

it.each([false, true])("preserves original admission and live reads without forcing source prefixes (head %s)", preserveHead => {
  for (const arm of fixture.arms) {
    const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
    const ordinary = observedTable(preserveHead), retained = observedTable(preserveHead);
    let left = required(factory.native(arm.steps[0].left));
    let active: HpsgActiveConstraint = required(independentActionConstraint(arm.steps[0].left));
    let accepted = 0;
    const prefixes: IndependentActionSource[] = [];
    for (const step of arm.steps) {
      const right = required(factory.native(step.right));
      const current = required(production.compose(fixture.context, active,
        required(independentActionConstraint(step.right)), left.span.start, right.span.start, right.span.end));
      const mother = factory.compose(current, left, right, left.span.start, right.span.start, right.span.end);
      const states = vectorState(mother);
      const before = admittedSelectedProcedure(ordinary.table, step.left, step.right);
      expect(admittedSelectedProcedure(retained.table, left, right)).toBe(before);
      const watched = retained.reads.slice(), prior = watched.map(read => read());
      const observed = retained.observed.slice(), writeStart = retained.writes.length;
      recordSelectedProcedure(ordinary.table, step.left, step.right, step.mother);
      recordSelectedProcedure(retained.table, left, right, mother);
      const after = admittedSelectedProcedure(ordinary.table, step.left, step.right);
      expect(admittedSelectedProcedure(retained.table, left, right)).toBe(after);
      for (let i = 0; i < observed.length; i++) {
        const entry = observed[i];
        if (Object.is(entry.read(), prior[i])) continue;
        expect(entry.target, "changed original procedure read has an actual slot").toBeDefined();
        expect(retained.writes.slice(writeStart).some(write =>
          write.target === entry.target && write.key === entry.key && !Object.is(write.before, write.after)),
        "changed original procedure slot publishes through the chart callback").toBe(true);
      }
      if (after) {
        accepted++;
        if (!before) expect(watched.some((read, i) => read() !== prior[i])).toBe(true);
      }
      unchangedVectors(states);
      expect(mother.sign).toBeUndefined();
      prefixes.push(mother);
      left = mother;
      active = current;
    }
    expect(accepted).toBeGreaterThan(0);
    const selected = required(retained.table.selected.get(left));
    expect(selected.parts.length).toBe(arm.steps.length + 1);
    expect(selected.parts instanceof JoinedVector).toBe(true);
    for (const prefix of prefixes) expect(prefix.sign).toBeUndefined();
    const result = factory.materialize(left);
    expect(result.synsem.valence.site).toBe(arm.root.synsem.valence.site);
    expect(result.synsem.valence.instructionActions).toEqual(arm.root.synsem.valence.instructionActions);
  }
});

it("keeps one table witness when a retained source is materialized and reimported", () => {
  for (const arm of fixture.arms) {
    const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
    const ordinary = observedTable(true), retained = observedTable(true);
    let left = required(factory.native(arm.steps[0].left));
    let active: HpsgActiveConstraint = required(independentActionConstraint(arm.steps[0].left));
    for (const step of arm.steps) {
      const right = required(factory.native(step.right));
      const current = required(production.compose(fixture.context, active,
        required(independentActionConstraint(step.right)), left.span.start, right.span.start, right.span.end));
      const mother = factory.compose(current, left, right, left.span.start, right.span.start, right.span.end);
      recordSelectedProcedure(ordinary.table, step.left, step.right, step.mother);
      recordSelectedProcedure(retained.table, left, right, mother);
      const expected = admittedSelectedProcedure(ordinary.table, step.left, step.right);
      expect(admittedSelectedProcedure(retained.table, left, right)).toBe(expected);
      const l = factory.materialize(left), r = factory.materialize(right);
      expect(admittedSelectedProcedure(retained.table, l, r)).toBe(expected);
      expect(admittedSelectedProcedure(retained.table, required(factory.native(l)), r)).toBe(expected);
      const selected = retained.table.selected.get(mother);
      const sign = factory.materialize(mother), imported = required(factory.native(sign));
      expect(nativeSourceIdentity(sign)).toBe(mother);
      expect(nativeSourceIdentity(imported)).toBe(mother);
      expect(retained.table.selected.get(nativeSourceIdentity(sign))).toBe(selected);
      expect(retained.table.selected.get(nativeSourceIdentity(imported))).toBe(selected);
      left = imported;
      active = current;
    }
  }
});

it("preserves the actual treatment-Site dependency for mixed ordinary and retained daughters", () => {
  const native = nativeIndependentOwnerReadings(false, false, false, "1 tablet", " and clean");
  const context = native.context;
  const marker = required(connectorLexicalRule().match(context, native.bodyEnd)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"));
  const head = required(proceduralActionLexicalRule().match(context, native.bodyEnd + 1)
    .find(sign => sign.span.end === native.tokens.length));
  const ordinary = required(UNIFY_ADJACENT.combine(context, marker, head));
  for (const arm of native.arms) {
    const factory = independentActionPayload(context.deps, independentActionConstraint);
    let source = required(factory.native(arm.steps[0].left));
    let active: HpsgActiveConstraint = required(independentActionConstraint(arm.steps[0].left));
    for (const step of arm.steps) {
      const right = required(factory.native(step.right));
      const current = required(production.compose(context, active,
        required(independentActionConstraint(step.right)), source.span.start, right.span.start, right.span.end));
      source = factory.compose(current, source, right, source.span.start, right.span.start, right.span.end);
      active = current;
    }
    const before = vectorState(source);
    const bound = required(bindTreatmentSiteDaughters(arm.root, ordinary));
    expect(bound.left.valence.site!.preparationHeads).toEqual(ordinary.synsem.valence.instructionActions);
    expect(hasTreatmentSiteDaughters(arm.root, ordinary)).toBe(true);
    expect(hasTreatmentSiteDaughters(source, ordinary)).toBe(true);
    unchangedVectors(before);
    expect(source.sign).toBeUndefined();
  }
});
