import { selectedActionOrigin } from "../src/action-origin";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src/index";
import { expect, it, vi } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import * as chart from "../src/hpsg/chart";
import { parseHpsgClause, UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { countFrequencyRule, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import type { HpsgSign } from "../src/hpsg/signature";
import { eventContext } from "./helpers/event-chart";
function actual<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error("Missing original " + label);
  return value;
}
it.each([
  { suffix: "at 08:00", time: { timeOfDay: ["08:00:00"] }, lexicalRule: timeOfDayRule },
  { suffix: "once daily", time: { frequency: 1, period: 1, periodUnit: "d" }, lexicalRule: countFrequencyRule }
])("carries the installed bound tablet dose and $suffix into the original utterance receiver", ({ suffix, time, lexicalRule }) => {
  const text = "Take 1 tablet " + suffix;
  const context = eventContext(tokenize(text), undefined, {locale:"en"},text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  let captured: Parameters<typeof chart.parseHpsgChart>[1] | undefined;
  const parse = chart.parseHpsgChart;
  const observer = vi.spyOn(chart,"parseHpsgChart").mockImplementation((ctx,grammar,...rest) => {
    if (ctx === context) captured=grammar;
    return parse(ctx,grammar,...rest);
  });
  try {parseHpsgClause(context);}
  finally {observer.mockRestore();}
  const grammar = actual(captured,"installed grammar");
  const lexical = (id:string) => actual(grammar.lexicalRules.find(rule => rule.id===id),id);
  const methods=lexical(methodLexicalRule().id).match(context,0).filter(s=>s.span.end===1);
  const amounts=lexical(doseLexicalRule().id).match(context,1).filter(s=>s.span.end===3 && s.synsem.head.dose?.value===1 &&
    s.synsem.head.dose.unit==="tab" && s.synsem.head.dose.actionBinding);
  const amountRule=actual(grammar.phraseRules.find(r=>r.id==="hpsg.phrase.selected-amount-daughter"),"selected amount rule");
  let dose:HpsgSign|undefined;
  for (const method of methods) {
    for (const amount of amounts) {
      const binding=actual(amount.synsem.head.dose?.actionBinding,"installed binding");
      if (!method.synsem.valence.instructionActions?.some(a=>selectedActionOrigin(a)===selectedActionOrigin(binding.administration??binding.frame))) continue;
      dose=amountRule.combine(context,method,amount);
      if (dose) break;
    }
    if (dose) break;
  }
  const measured=actual(dose,"selected bound dose"), clock=actual(lexical(lexicalRule().id).match(context,3).find(s=>
    s.span.end===5 && (time.timeOfDay ? s.synsem.head.schedule?.timeOfDay?.includes("08:00:00")
      : s.synsem.head.schedule?.frequency === 1)),"original Time or cadence");
  const active=UNIFY_ADJACENT.restricted!, match=UNIFY_ADJACENT.daughterRelation!(context);
  const relations=[...("admits" in match?[match]:match),daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory=active.nativePayload!(context,UNIFY_ADJACENT.daughterPorts(context),relations);
  const current=actual(UTTERANCE_RULE.currentQuery!(context),"current receiver");

  // The selected lexical head still has a latent withholding target.
  // Authorize only the real completed mother, not an invented ready leaf.
  const ordinary=actual(UNIFY_ADJACENT.combine(context,measured,clock),"ordinary bound-clock constructor");
  const native=actual(factory.native(ordinary),"actual completed bound-clock source");
  const state=actual(native.producing,"actual completed producing interface");
  expect(factory.materialize(native).synsem).toEqual(ordinary.synsem);
  expect(ordinary.synsem.head.dose?.actionBinding?.argument).toBe(measured.synsem.head.dose?.actionBinding?.argument);
  expect(ordinary.synsem.head.dose?.value).toBe(1);
  expect(ordinary.synsem.head.schedule).toMatchObject(time);
  expect(ordinary.synsem.valence.instructionWithholding?.length).toBeGreaterThan(0);
  expect(ordinary.synsem.valence.instructionWithholding?.every(t=>t.requiresNegation && t.targetComplete)).toBe(true);
  const receiver=UTTERANCE_RULE.restricted!;
  const original=actual(receiver.classify(context,ordinary,0),"ordinary bound Clock receiver");
  const read=actual(current.native(ordinary),"current read of the completed bound Clock");
  const readKey=actual(current.classify(read),"classified original bound Clock");
  const pending=actual(current.native(measured),"original incomplete Amount owner observation");
  // The earlier Amount is not licensed to receive the upcoming positional
  // facts until this exact original Time/cadence daughter closes the clause.
  expect(measured.synsem.head.schedule?.timeOfDay).toBeUndefined();
  expect(measured.synsem.head.schedule?.frequency).toBeUndefined();
  const timeRead=actual(current.native(clock),"original Clock input observation");
  const leftInput=actual(current.classify(pending),"classified original Amount");
  const rightInput=actual(current.classify(timeRead),"classified original Time");
  const derived=actual(current.compose(active,state,leftInput,rightInput,0,3,5),
    "pure current carrier for bound Clock");
  const transferred=actual(current.transfer(active,state,pending,timeRead,0,3,5),"original bound Clock transfer");
  expect(derived.key).toBe(readKey.key);
  expect(actual(current.classify(transferred),"classified transferred bound Clock").key).toBe(readKey.key);
  const projected=actual(current.project(active,state,derived,0,5),"bound Clock receiving projection");
  expect(receiver.daughterRoles!(projected)).toEqual(receiver.daughterRoles!(original));
  const roles=actual(receiver.daughterRoles!(projected),"observed receiver roles");
  const bound=actual(receiver.constructedRoles!(context,active),"original producer's receiving role bound");
  expect(roles.left & ~bound.left).toBe(0);
  expect(roles.right & ~bound.right).toBe(0);

  const parsed = parseSig(text);
  const r6 = structuredClone(parsed.fhirNext);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  for (const wire of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
    r6, structuredClone(toFhirR5Dosages(r6))]) {
    const amounts = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.amounts ?? []);
    expect(amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    if ("timeOfDay" in time) {
      expect(nextDueDoses(wire, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    }
    expect(calculateTotalUnits({ ...query, dosage: wire, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});
