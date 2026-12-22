import { expect } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../../src";
import { parseClauseSign, tokenize } from "../../src/parser";
import { lexInput } from "../../src/lexer/lex";
import { ParserState } from "../../src/parser-state";
import type { HpsgClauseContext } from "../../src/hpsg/rule-context";
import { nativeUnificationContext } from "../../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../../src/hpsg/procedural-context";
import { connectorLexicalRule, methodLexicalRule } from "../../src/hpsg/rules/core-rules";
import { proceduralActionLexicalRule } from "../../src/hpsg/rules/instruction-rules";
import { bareSiteLexicalRule } from "../../src/hpsg/rules/site-rules";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../../src/hpsg/clause-parser";
import { registeredNativeDaughter } from "../../src/hpsg/daughter-relation";
import type { HpsgSign } from "../../src/hpsg/signature";
import { selectedUtteranceSourceMembers } from "../../src/hpsg/utterance-model";

export const isolationQuery = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 7
};

export function registeredSourceMeaning(source: string, locale = "en") {
  const original = parseClauseSign(source, { locale });
  expect(original).toBeDefined();
  // Observe the actual registered source, not an injected method or wrapper.
  const originalMembers = selectedUtteranceSourceMembers(original)?.map(member => member.synsem) ?? [original!.synsem];
  const selected = parseSig(source, { locale });
  expect(selected.meta.leftoverText).toBeFalsy();
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const r6 = clone(selected.fhirNext);
  const forms = [clone(selected.meta.canonical.course!), clone(selected.fhir), r6, clone(toFhirR5Dosages(r6))].map(input => {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    return { input, members: course.stages.flatMap(stage => stage.administrations) };
  });
  return { originalMembers, forms };
}

export function expectNoMedicineSupply(input: Parameters<typeof importCanonicalCourse>[0]) {
  let supply;
  try { supply = calculateTotalUnits({ dosage: input, ...isolationQuery, durationValue: 7, durationUnit: FhirPeriodUnit.Day }); }
  catch (error) {
    expect(error).toMatchObject({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) });
  }
  if (supply !== undefined) expect(supply.totalUnits).toBe(0);
}


// Exercise both ordinary and compiled invocation of the registered
// production on the actual authored daughters.
export function expectRegisteredWashAndDry(source: string) {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {}, deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  const head = methodLexicalRule().match(context, 0).find(sign => sign.span.end === 1);
  const site = bareSiteLexicalRule().match(context, 1).find(sign => sign.span.end === 2);
  const separator = connectorLexicalRule().match(context, 2).find(sign => sign.synsem.cont.instructionRelationMarkers?.length);
  const dry = proceduralActionLexicalRule().match(context, 3).find(sign => sign.span.end === 5);
  expect(head && site && separator && dry).toBeDefined();
  const wash = registeredNativeDaughter(UNIFY_ADJACENT, context, head!, site!);
  const marked = registeredNativeDaughter(UNIFY_ADJACENT, context, separator!, dry!);
  expect(wash && marked).toBeDefined();
  const authored = (sign: HpsgSign | undefined) => sign?.synsem.valence.instructionActions?.map(action => [
    action.predicate.lemma, action.args[0]?.text, source.slice(action.span.start, action.span.end)
  ]);
  const expected = [["wash", "hands", "Wash hands"], ["dry", "hands", "dry hands"]];
  for (const rule of [UNIFY_ADJACENT, UTTERANCE_RULE]) {
    expect(authored(rule.combine(context, wash!, marked!))).toEqual(expected);
    expect(authored(registeredNativeDaughter(rule, context, wash!, marked!))).toEqual(expected);
    // A caller may decline reordered arguments or retain authored order,
    // but argument order itself must never reorder the actual procedure.
    const reordered = registeredNativeDaughter(rule, context, marked!, wash!);
    if (reordered) expect(authored(reordered)).toEqual(expected);
  }
}
