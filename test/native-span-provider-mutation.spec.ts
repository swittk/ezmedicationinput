import { expect, it } from "vitest";
import "../src/index";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, type AdviceFrame } from "../src/types";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { procedureSequenceDomains } from "../src/hpsg/procedure-sequence-domains";
import { selectedDirectiveDomains } from "../src/hpsg/directive-domains";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { emptySynsem, type HpsgMotherAcceptance, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Scope {
  admits(start: number, end: number): boolean;
  admitsStaged?(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  completeProduct?(inventory: Inventory, unique: (choices: HpsgSign[]) => HpsgSign | undefined):
    HpsgSign | undefined;
}

function fixture(source: string) {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  const rows: { sign: HpsgSign }[][] = [];
  const range = (start: number, end: number) => ({
    start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd
  });
  function add(start: number, end: number, type: HpsgSign["type"], fill: (synsem: HpsgSynsem) => void) {
    const synsem = emptySynsem();
    fill(synsem);
    const sign: HpsgSign = { type, span: { start, end }, tokens: tokens.slice(start, end), synsem,
      fs: signFeatureStructure(type, synsem), score: 1, evidence: [],
      consumedTokenIndices: Array.from({ length: end - start }, (_, index) => start + index) };
    (rows[start] ??= []).push({ sign });
    return sign;
  }
  function action(start: number, end: number, measured: boolean, preparation = false) {
    const span = range(start, end);
    const owner: AdviceFrame = {
      force: AdviceForce.Sequence, predicate: { lemma: tokens[start].original, semanticClass: "administration" },
      args: measured ? [{ role: AdviceArgumentRole.Amount, span: range(start + 1, end),
        quantity: { value: 1, unit: "tab" } }] : [],
      span, sourceText: source.slice(span.start, span.end)
    };
    return add(start, end, "method-sign", synsem => {
      synsem.head.method = { verb: tokens[start].original, headClass: "administration",
        actionOwner: owner, sourceRange: range(start, start + 1) };
      if (measured) synsem.head.dose = { value: 1, unit: "tab",
        actionBinding: { frame: owner, argument: owner.args[0], preparation: preparation ? "amount" : undefined } };
      synsem.valence.instructionActions = [owner];
      synsem.valence.instructionDirectives = [{ frame: owner, head: range(start, start + 1), explicit: true }];
    });
  }
  function connector(start: number, conjunction = false) {
    add(start, start + 1, "connector-sign", synsem => {
      if (conjunction) synsem.cont.coordinationMarker = {
        coordination: "conjunction", sourceRange: range(start, start + 1)
      };
      else synsem.cont.instructionRelationMarkers = [{
        kind: AdviceRelation.Then, implicit: true, sourceRange: range(start, start + 1)
      }];
    });
  }
  function cadence(start: number) {
    add(start, start + 1, "schedule-sign", synsem => {
      const sourceRange = range(start, start + 1);
      synsem.head.schedule = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, sourceRanges: [sourceRange] };
      synsem.valence.temporal = { independentCadence: true, recurrenceRanges: [sourceRange] };
    });
  }
  return { context, rows, action, connector, cadence };
}

function checkPublication(scope: Scope | undefined, context: HpsgClauseContext, key: "separated" | "local") {
  if (!scope?.admitsStaged || !scope.completeProduct) throw new Error("Missing actual scoped product fixture");
  const predicate = scope.admitsStaged;
  const reads: { read: () => unknown; target?: object; key?: unknown }[] = [];
  const observe: NonNullable<HpsgMotherAcceptance["observeLive"]> =
    (read, target, key) => { reads.push({ read, target, key }); };
  expect(predicate(0, context.limit, observe)).toBe(false);
  expect(scope.admits(0, context.limit)).toBe(false);
  expect(predicate(0, 1)).toBe(true);
  expect(reads).toHaveLength(1);
  const original = reads[0], before = original.read();
  expect(original.key).toBe(key);
  expect(original.target).toBeDefined();
  expect(Reflect.get(original.target!, key)).toBe(before);
  if (key === "local") expect(before).toBeInstanceOf(Int32Array);
  else expect(before).toBe(true);

  const events: string[] = [];
  context.writeLiveProperty = (target, field, old, next) => {
    if (target !== original.target || field !== key) return;
    expect(old).toBe(before);
    expect(next).toBe(key === "local" ? undefined : false);
    expect(original.read()).toBe(next);
    expect(Reflect.get(target, key)).toBe(next);
    // A notification may synchronously reenter the same original scope.
    expect(predicate(0, context.limit)).toBe(true);
    events.push("published");
  };
  // No completed operand is available. The actual product must release its
  // scope before the ranking callback observes that first empty local choice.
  const product = scope.completeProduct([], choices => {
    expect(choices).toEqual([]);
    expect(events).toEqual(["published"]);
    expect(predicate(0, context.limit)).toBe(true);
    expect(scope.admits(0, context.limit)).toBe(true);
    events.push("ranked");
    return undefined;
  });
  expect(product).toBeUndefined();
  expect(events).toEqual(["published", "ranked"]);
  expect(scope.admitsStaged).toBe(predicate);
  expect(predicate(0, 1)).toBe(true);
  expect(predicate(0, context.limit, observe)).toBe(true);
  expect(reads[1].target).toBe(original.target);
  expect(reads[1].key).toBe(key);
  expect(reads[1].read()).toBe(key === "local" ? undefined : false);
}

it("publishes the original timed-sequence scope before a failed product ranks its operands", () => {
  const f = fixture("take dose daily then take dose daily");
  f.action(0, 2, true); f.cadence(2); f.connector(3);
  f.action(4, 6, true); f.cadence(6);
  const scope = procedureSequenceDomains(f.context, f.rows, UNIFY_ADJACENT, UTTERANCE_RULE);
  if (!scope || !("admits" in scope)) throw new Error("Missing actual sequence scope");
  checkPublication(scope, f.context, "separated");
});

it("publishes the original paired-directive scope before a failed product ranks its operands", () => {
  const f = fixture("mix dose and drink then mix dose and drink");
  f.action(0, 2, true, true); f.connector(2, true); f.action(3, 4, false);
  f.connector(4);
  f.action(5, 7, true, true); f.connector(7, true); f.action(8, 9, false);
  checkPublication(selectedDirectiveDomains(f.context, f.rows, f.context.limit, false, false, UTTERANCE_RULE),
    f.context, "local");
});
