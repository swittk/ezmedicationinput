import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { selectedActionDescendsFrom, selectedActionOrigin } from "../src/action-origin";
import { selectedActivityCondition } from "../src/hpsg/action-scope";
import { selectedEventRecipient } from "../src/hpsg/action-binding";
import type { ParseOptions } from "../src/types";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { markedAdjunctRule } from "../src/hpsg/utterance";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { registeredNativeDaughter } from "../src/hpsg/daughter-relation";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { bareSiteLexicalRule } from "../src/hpsg/rules/site-rules";
import { instructionLexicalRule, proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { intrinsicConditionCandidatesAt } from "../src/hpsg/constructions";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgPhraseRule, HpsgSign } from "../src/hpsg/signature";
import { expectNoMedicineSupply, isolationQuery, registeredSourceMeaning } from "./helpers/registered-source-meaning";

const Event = EVENT_CONSTITUENT_PHRASE_RULE;
const Adjacent = UNIFY_ADJACENT;
const Utterance = UTTERANCE_RULE;
type Locale = "en" | "th";

function lexical(source: string, locale: Locale, options: ParseOptions = {}) {
  const tokens = tokenize(source, { locale }), context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {}, options: { ...options, locale },
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  return { context, tokens };
}
const eventLex = eventConstituentLexicalRule();
const careLex = proceduralActionLexicalRule();
const linkLex = connectorLexicalRule();
function signAt(signs: HpsgSign[], end: number, kind: HpsgSign["type"]) {
  const sign = signs.find(s => s.span.end === end && s.type === kind);
  expect(sign, `actual lexical ${kind} at ${end}`).toBeDefined();
  return sign!;
}
function operation(context: HpsgClauseContext, compiled: boolean) {
  return (rule: HpsgPhraseRule<HpsgClauseContext>, left: HpsgSign, right: HpsgSign) =>
    compiled ? registeredNativeDaughter(rule, context, left, right) : rule.combine(context, left, right);
}
function requireProduct(result: HpsgSign | undefined, rule: HpsgPhraseRule<HpsgClauseContext>) {
  expect(result, `actual ${rule.id} product`).toBeDefined();
  return result!;
}

it.each([
  { source: "Wash hands before use then dry hands", locale: "en", direction: "before",
    marker: "then", following: "dry", endEvent: 4 },
  { source: "ล้างมือหลังใช้ แล้วเช็ดมือ", locale: "th", direction: "after",
    marker: "แล้ว", following: "wipe", endEvent: 4 },
  { source: "Wash hands before and after use then dry hands", locale: "en", direction: "before",
    marker: "then", following: "dry", endEvent: 6, paired: "after", connective: "conjunction" },
  { source: "ล้างมือก่อนและหลังใช้ยา แล้วเช็ดมือ", locale: "th", direction: "before",
    marker: "แล้ว", following: "wipe", endEvent: 7, paired: "after", connective: "conjunction" }
] as const)("carries the registered local Activity owner through an authored procedure edge in $source", row => {
  const { source, locale, direction, endEvent, following } = row;
  const { context, tokens } = lexical(source, locale);
  const mark = tokens.findIndex(token => token.original === row.marker);
  expect(mark).toBe(endEvent);
  const other = signAt(careLex.match(context, mark + 1), tokens.length, "instruction-sign");
  const link = signAt(linkLex.match(context, mark), mark + 1, "connector-sign");
  const head = signAt(methodLexicalRule().match(context, 0), 1, "method-sign");
  const site = signAt(bareSiteLexicalRule().match(context, 1), 2, "site-sign");
  const originalHead = signAt(eventLex.match(context, 2), 3, "event-head-sign");
  const relations = "paired" in row ? [direction, row.paired] : [direction];
  for (const compiled of [false, true]) {
    const combine = operation(context, compiled);
    const wash = requireProduct(combine(Adjacent, head, site), Adjacent);
    let governor = originalHead, nominalStart = 3;
    if ("paired" in row) {
      const and = signAt(eventLex.match(context, 3), 4, "event-coordinator-sign");
      const after = signAt(eventLex.match(context, 4), 5, "event-head-sign");
      const marked = requireProduct(combine(Event, and, after), Event);
      governor = requireProduct(combine(Event, governor, marked), Event);
      nominalStart = 5;
    }
    const nouns = eventLex.match(context, nominalStart).filter(sign => {
      const syntax = sign.synsem.cont.eventSyntax;
      return sign.span.end === endEvent && syntax?.kind === "nominal" && syntax.nominal.kind === "activity";
    });
    const proofs = nouns.flatMap(nominal => {
      const event = combine(Event, governor, nominal);
      return event?.synsem.cont.eventSelections?.some(s =>
        !s.owner && s.arguments?.length === relations.length &&
        s.arguments.every(a => a.role === AdviceArgumentRole.Activity)) ? [event] : [];
    });
    expect(proofs.length).toBeGreaterThan(0);
    for (const event of proofs) {
      const local = requireProduct(combine(Adjacent, wash, event), Adjacent);
      const owner = local.synsem.valence.instructionActions![0], selected = local.synsem.cont.eventSelections![0];
      expect(selectedActionDescendsFrom(owner, wash.synsem.valence.instructionActions![0])).toBe(true);
      expect(selected.owner).toBe(owner);
      expect(selected.source).toBe(event.synsem.cont.eventSelections![0].source);
      expect(selected.arguments?.map(argument => argument.relation)).toEqual(relations);
      expect(selected.coordination).toBe("connective" in row ? row.connective : undefined);
      for (const argument of selected.arguments ?? []) expect(owner.args.includes(argument)).toBe(true);
      const right = requireProduct(combine(Adjacent, link, other), Adjacent);
      const whole = requireProduct(combine(Adjacent, local, right), Adjacent);
      const frames = whole.synsem.valence.instructionActions!, edge = whole.synsem.cont.instructionRelations![0];
      expect(frames.map(a => a.predicate.lemma)).toEqual(["wash", following]);
      expect(edge.from.action).toBe(frames[0]);
      expect(edge.to.action).toBe(frames[1]);
      expect(edge.sourceRange).toBe(link.synsem.cont.instructionRelationMarkers![0].sourceRange);
      const misplaced = combine(Adjacent, other, event);
      expect(misplaced?.synsem.cont.eventSelections?.some(s => s.source === selected.source && s.owner)).toBeFalsy();
    }
  }
});

it.each([
  ["Wash hands before use. Dry hands.", "en", "wash", "before", undefined],
  ["Rinse with clean water before use. Do not rinse with water after use.", "en", "rinse", "before", "after"],
  ["ล้างด้วยน้ำสะอาดหลังใช้; ห้ามล้างด้วยน้ำก่อนใช้", "th", "rinse", "after", "before"]
] as const)("retains the actual local Activity, separate polarity and no medication after a hard boundary in %s",
(source, locale, first, ownDirection, signedDirection) => {
  const { forms } = registeredSourceMeaning(source, locale);
  for (const { input, members } of forms) {
    const frames = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(frames[0]?.predicate.lemma).toBe(first);
    expect(frames[0]?.args.find(a => a.role === AdviceArgumentRole.Activity)?.relation).toBe(ownDirection);
    expect(frames[1]?.polarity).toBe(signedDirection ? AdvicePolarity.Negate : undefined);
    expect(frames[1]?.args.find(a => a.role === AdviceArgumentRole.Activity)?.relation).toBe(signedDirection);
    expect(members.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, isolationQuery)).toEqual([]);
    expectNoMedicineSupply(input);
  }
});

it("keeps opposite original signed recipients through registered Marked Adjunct and Utterance", () => {
  const source = "Rinse with clean water before use. Do not rinse with water after use.";
  const { context } = lexical(source, "en");
  const delimiter = signAt(linkLex.match(context, 6), 7, "connector-sign");
  const markedAdjunct = markedAdjunctRule(Adjacent.restricted, Utterance.restricted);
  for (const compiled of [false, true]) {
    const combine = operation(context, compiled);
    function completed(start: number, methodEnd: number, materialEnd: number, activityEnd: number, signed: boolean) {
      const heads = careLex.match(context, start).filter(sign => sign.span.end <= materialEnd &&
        sign.synsem.valence.instructionActions?.[0]?.polarity === (signed ? AdvicePolarity.Negate : undefined));
      const materialHead = signAt(eventLex.match(context, methodEnd), methodEnd + 1, "event-head-sign");
      const materialNouns = eventLex.match(context, methodEnd + 1).filter(sign => sign.span.end === materialEnd);
      const activityHead = signAt(eventLex.match(context, materialEnd), materialEnd + 1, "event-head-sign");
      const noun = eventLex.match(context, materialEnd + 1).find(sign =>
        sign.span.end === activityEnd && sign.synsem.cont.eventSyntax?.kind === "nominal" &&
        sign.synsem.cont.eventSyntax.nominal.kind === "activity");
      expect(noun).toBeDefined();
      const event = requireProduct(combine(Event, activityHead, noun!), Event);
      const bases = heads.filter(sign => sign.span.end === materialEnd);
      for (const material of materialNouns) {
        const selected = combine(Event, materialHead, material);
        if (!selected) continue;
        for (const head of heads) if (head.span.end === methodEnd) {
          const original = combine(Adjacent, head, selected);
          if (original) bases.push(original);
        }
      }
      const bodies = bases.flatMap(base => {
        const result = combine(Adjacent, base, event), frame = result?.synsem.valence.instructionActions?.[0];
        return result && frame?.args.some(arg => arg.role === AdviceArgumentRole.Activity) ? [result] : [];
      });
      expect(bodies.length).toBeGreaterThan(0);
      return bodies;
    }
    const left = completed(0, 1, 4, 6, false), right = completed(7, 10, 12, 14, true);
    let accepted = 0;
    for (const before of left) for (const after of right) {
      const marked = combine(markedAdjunct, delimiter, after);
      const joined = marked && combine(Utterance, before, marked);
      if (!joined) continue;
      accepted++;
      const members = joined.synsem.cont.utterance?.members ?? [joined];
      const owners = members.flatMap(member => member.synsem.valence.instructionActions ?? []);
      const adjuncts = joined.synsem.cont.utterance?.adjuncts?.flatMap(member => member.synsem.valence.instructionActions ?? []) ?? [];
      const retained = new Set([...owners, ...adjuncts, ...(joined.synsem.valence.instructionActions ?? [])]);
      const first = before.synsem.valence.instructionActions![0], second = after.synsem.valence.instructionActions![0];
      const exact = [first, second].map(source => [...retained].find(owner => selectedActionDescendsFrom(owner, source)));
      expect(exact.map(value => [value?.polarity, value?.args.find(a => a.role === AdviceArgumentRole.Activity)?.relation]))
        .toEqual([[undefined, "before"], [AdvicePolarity.Negate, "after"]]);
      expect(joined.synsem.head.dose).toBeUndefined();
    }
    expect(accepted).toBeGreaterThan(0);
  }
});

it("does not transfer a selected Event to an equal-valued, independently guarded original sibling", () => {
  const source = "If pulse below 60, do not take 2 tablets with food if dizzy.";
  const { context } = lexical(source, "en");
  const first = signAt(intrinsicConditionCandidatesAt(context, 0), 4, "medication-guard-phrase");
  const comma = signAt(linkLex.match(context, 4), 5, "connector-sign");
  const body = signAt(careLex.match(context, 5), 10, "instruction-sign");
  const withHead = signAt(eventLex.match(context, 10), 11, "event-head-sign");
  const nouns = eventLex.match(context, 11).filter(sign => sign.span.end === 12);
  const last = intrinsicConditionCandidatesAt(context, 12).filter(sign =>
    sign.span.end === 14 && sign.type === "medication-guard-phrase");
  expect(last.length).toBeGreaterThan(0);
  for (const compiled of [false, true]) {
    const combine = operation(context, compiled);
    const prefix = requireProduct(combine(Adjacent, first, comma), Adjacent);
    let checked = 0;
    for (const noun of nouns) {
      const event = combine(Event, withHead, noun);
      const selected = event && combine(Adjacent, body, event);
      if (!selected?.synsem.cont.eventSelections?.some(item => item.arguments?.[0]?.role === AdviceArgumentRole.Time)) continue;
      const front = requireProduct(combine(Adjacent, prefix, selected), Adjacent);
      const original = front.synsem.valence.instructionActions![0];
      const eventOriginal = front.synsem.cont.eventSelections?.find(item => item.owner === original);
      if (!eventOriginal) continue;
      for (const guard of last) {
        const complete = combine(Adjacent, selected, guard);
        const rival = complete?.synsem.valence.instructionActions?.[0];
        if (!rival || rival === original || selectedActionOrigin(rival) !== selectedActionOrigin(original)) continue;
        const eventRival = complete!.synsem.cont.eventSelections?.find(item => item.owner === rival);
        if (!eventRival || eventRival.source.start !== eventOriginal.source.start ||
            eventRival.source.end !== eventOriginal.source.end) continue;
        checked++;
        expect(original.args).toEqual(rival.args);
        expect(selectedEventRecipient(eventOriginal, [rival, original])?.index).toBe(1);
        expect(selectedEventRecipient(eventRival, [rival, original])?.index).toBe(0);
        expect(selectedEventRecipient(eventOriginal, [rival])).toBeUndefined();
        expect(selectedEventRecipient(eventRival, [original])).toBeUndefined();
      }
    }
    expect(checked, compiled ? "compiled exact siblings" : "raw exact siblings").toBeGreaterThan(0);
  }
});

it("keeps a complete provider Material distinct from the overlapping authored Then reading", () => {
  const source = "Mix with warm water then wash hands";
  const short = { role: AdviceArgumentRole.Material, code: "test-short-water", display: "Warm water" };
  const long = { ...short, code: "test-full-material", display: "Clinic preparation" };
  const concepts = { "warm water": short, "warm water then wash hands": long };
  const { context, tokens } = lexical(source, "en", { instructionConceptMap: concepts });
  const before = tokens.findIndex(token => token.original === "then");
  const withHead = signAt(eventLex.match(context, 1), 2, "event-head-sign");
  for (const compiled of [false, true]) {
    const combine = operation(context, compiled);
    const candidates = eventLex.match(context, 2).flatMap(nominal => {
      const sign = combine(Event, withHead, nominal);
      return sign?.synsem.cont.eventSelections?.[0].arguments?.[0].conceptId ?
        [[sign.span.end, sign.synsem.cont.eventSelections[0].arguments![0].conceptId]] : [];
    });
    expect(candidates).toContainEqual([before, short.code]);
    expect(candidates).toContainEqual([tokens.length, long.code]);
  }
  for (const whole of [false, true]) {
    const parsed = parseSig(source, { instructionConceptMap: whole ? concepts : { "warm water": short } });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const wire = structuredClone(input);
      const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.some(action => action.predicate.lemma === "wash")).toBe(!whole);
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(nextDueDosesDetailed(wire, isolationQuery)).toEqual([]);
    }
  }
});

it.each([
  ["", "after unlisted care", true],
  ["Take 1 tablet ", "after unlisted care", false],
  ["", "before swimming", true],
  ["Take 1 tablet ", "before swimming", false],
  ["Take 1 tablet. ", "before swimming", true],
  ["Take 1 tablet; ", "after application", true]
] as const)("binds an independent signed recipient only from its original Activity: %s%s", (prefix, activity, permitted) => {
  const source = prefix + activity + " do not take 1 tablet";
  const { context, tokens } = lexical(source, "en");
  const start = tokens.findIndex(t => t.sourceStart === prefix.length);
  const target = tokens.findIndex(t => t.sourceStart === prefix.length + activity.length + 1);
  const head = signAt(eventLex.match(context, start), start + 1, "event-head-sign");
  const signed = signAt(careLex.match(context, target), tokens.length, "instruction-sign");
  for (const compiled of [false, true]) {
    const combine = operation(context, compiled);
    const readings = eventLex.match(context, head.span.end).flatMap(noun => {
      const operand = combine(Event, head, noun);
      if (!operand || operand.span.end !== target) return [];
      const original = operand.synsem.cont.eventSyntax;
      if (permitted && original?.kind === "phrase" && selectedActivityCondition(operand, signed)) {
        const target = signed.synsem.valence.instructionActions![0];
        const detached = { ...signed, synsem: { ...signed.synsem, valence: { ...signed.synsem.valence,
          instructionActions: [{ ...target }] } } };
        expect(selectedActivityCondition(operand, detached)).toBeUndefined();
        // Identical text and geometry cannot authorize another nominal.
        for (const selection of [{ ...original.selection, source: { ...original.selection.source } },
          { ...original.selection, daughters: original.selection.daughters.slice() }]) {
          const copied = { ...operand, synsem: { ...operand.synsem, cont: { ...operand.synsem.cont,
            eventSyntax: { ...original, selection } } } };
          expect(selectedActivityCondition(copied, signed)).toBeUndefined();
        }
      }
      return [combine(Adjacent, operand, signed)];
    });
    expect(readings.length).toBeGreaterThan(0);
    const scopes = readings.flatMap(sign => sign?.synsem.cont.scopedAdministrations?.map(s => s.condition) ?? []);
    if (!permitted) {
      expect(scopes).toEqual([]);
      continue;
    }
    expect(scopes.some(scope => scope.predicateTiming?.role === AdviceArgumentRole.Activity &&
      scope.frames.length === 1 && scope.frames[0].polarity === AdvicePolarity.Negate &&
      selectedActionOrigin(scope.frames[0]) === selectedActionOrigin(signed.synsem.valence.instructionActions![0]))).toBe(true);
  }
});

it("takes a postposed repeated Method on the original care directive, never a same-position substitute", () => {
  const activity = "หลังทา", consequent = "ให้ล้างมือ";
  for (const [prefix, accepts] of [["ทา 1 กรัม เช้าเย็น ", true], ["กิน 1 เม็ด เช้าเย็น ", false]] as const) {
    const { context, tokens } = lexical(prefix + activity + consequent, "th");
    const at = tokens.findIndex(t => t.sourceStart === prefix.length);
    const target = tokens.findIndex(t => t.sourceStart === prefix.length + activity.length);
    const head = signAt(eventLex.match(context, at), at + 1, "event-head-sign");
    const signed = signAt(instructionLexicalRule().match(context, target), tokens.length, "instruction-sign");
    for (const compiled of [false, true]) {
      const combine = operation(context, compiled);
      let owns = false;
      for (const noun of eventLex.match(context, head.span.end)) {
        const event = combine(Event, head, noun);
        if (!event || event.span.end !== target) continue;
        const scope = selectedActivityCondition(event, signed);
        if (!scope) continue;
        const original = signed.synsem.valence.instructionActions![0];
        expect(selectedActionOrigin(scope.frames[0])).toBe(selectedActionOrigin(original));
        const copy = { ...signed, synsem: { ...signed.synsem, valence: { ...signed.synsem.valence,
          instructionActions: [{ ...original }] } } };
        expect(selectedActivityCondition(event, copy)).toBeUndefined();
        owns = true;
      }
      expect(owns).toBe(accepts);
    }
  }
});
