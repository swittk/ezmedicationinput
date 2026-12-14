import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { cadenceFirstFrequencyRule, countAndDurationRule, countFrequencyRule, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { scalarScopeConstraint } from "../src/hpsg/guarded-directive-domains";
import { combineSigns, type NativeUnificationSource } from "../src/hpsg/unification";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import { procedureMemberRead, procedureTreatmentLeft, procedureTreatmentRight, utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import type { HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | null | undefined, label: string): T {
  if (value === undefined || value === null) throw new TypeError("Missing registered scalar current fixture: " + label);
  return value;
}

const cases: Array<{ language: string; locale: "en" | "th"; text: string; starts: number[]; scope: boolean }> = [
  { language: "English scope", locale: "en", text: "1 tablet twice daily if needed at 08:00 for 1 days", starts: [0, 2, 4, 6, 8], scope: true },
  { language: "Thai scope", locale: "th", text: "1 เม็ด วันละ 2 ครั้ง เมื่อจำเป็น เวลา 08:00 นาน 7 วัน", starts: [0, 2, 5, 7, 9], scope: true },
  { language: "English unmeasured PRN", locale: "en", text: "twice daily as needed", starts: [0, 2], scope: false },
  { language: "Thai unmeasured PRN", locale: "th", text: "วันละ 2 ครั้ง prn", starts: [0, 3], scope: false }
];

it.each(cases)("transfers original procedure reads through registered $language scalar constructions", ({ locale, text, starts, scope }) => {
  const context = eventContext(tokenize(text), undefined, { locale }, text);
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens, sourceLocale: locale, options: { locale },
    normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
  });
  prepareInstructionCandidates(context);
  const production = required(UNIFY_ADJACENT.restricted, "registered scalar declaration");
  const utterance = utterancePhraseRule(production);
  const query = utteranceCurrentQuery(production, required(utterance.restricted, "registered receiving declaration"), context);
  const declared = required(UNIFY_ADJACENT.daughterRelation(context), "registered receiving equations");
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "registered alternatives"))];
  const factory = required(production.nativePayload, "original scalar factory")(
    context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const cadence = {
    name: "Cadence", rule: locale === "th" ? cadenceFirstFrequencyRule() : countFrequencyRule(),
    accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.frequency === 2
  };
  const steps = scope ? [
    { name: "Dose", rule: doseLexicalRule(), accepts: (sign: HpsgSign) => sign.synsem.head.dose?.value === 1 && sign.synsem.head.dose.unit === "tab" },
    cadence,
    { name: "Predicate", rule: prnLexicalRule(), accepts: (sign: HpsgSign) => !!sign.synsem.valence.instructionCondition?.prnReading?.enabled },
    { name: "Clock", rule: timeOfDayRule(), accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.timeOfDay?.[0] === "08:00:00" },
    { name: "Course", rule: countAndDurationRule(), accepts: (sign: HpsgSign) => sign.synsem.head.schedule?.duration === (locale === "th" ? 7 : 1) }
  ] : [
    cadence,
    { name: "PRN", rule: prnLexicalRule(), accepts: (sign: HpsgSign) => !!sign.synsem.valence.prn?.enabled && !sign.synsem.valence.instructionCondition }
  ];
  const leaves = steps.map((step, index) => {
    const end = starts[index + 1] ?? context.limit;
    for (const sign of step.rule.match(context, starts[index])) {
      if (sign.span.start !== starts[index] || sign.span.end !== end || !step.accepts(sign) || !scalarScopeConstraint(sign)) continue;
      const source = required(factory.native(sign), "actual " + step.name + " source");
      const active = required(production.classify(context, sign, 0), "actual " + step.name + " interface");
      const current = required(query.native(sign), "actual " + step.name + " current value");
      return { sign, source, active, current };
    }
    throw new TypeError("No original " + step.name + " source in " + text);
  });
  let source: NativeUnificationSource = leaves[0].source;
  let active = leaves[0].active, current = leaves[0].current, ordinary = leaves[0].sign;
  for (let index = 1; index < leaves.length; index++) {
    const right = leaves[index];
    const nextActive = required(production.compose(context, active, right.active,
      source.span.start, right.source.span.start, right.source.span.end), "original producing equation");
    // Advance the current query before the original constructor exists. Neither
    // callback receives a mother Sign, semantic payload, or factory callback.
    const pure = required(query.compose(production, nextActive,
      required(query.classify(current), "left query"), required(query.classify(right.current), "right query"),
      source.span.start, right.source.span.start, right.source.span.end), "pure current equation");
    const transferred = required(query.transfer(production, nextActive, current, right.current,
      source.span.start, right.source.span.start, right.source.span.end), "current transfer");
    const next = required(factory.compose(nextActive, source, right.source,
      source.span.start, right.source.span.start, right.source.span.end), "original native constructor");
    if (!("semantic" in next)) throw new TypeError("Original scalar constructor lost its native meaning");
    const expected = required(combineSigns(ordinary, right.sign, context.deps,
      "hpsg.phrase.unify-adjacent", undefined, context.limit), "ordinary reference constructor");
    expect(next.semantic).toEqual(expected.synsem);
    expect(next.fs.features.LEFT_DTR).toBe(source.fs);
    expect(next.fs.features.RIGHT_DTR).toBe(right.source.fs);
    expect(next.score).toBe(expected.score);
    const native = required(query.native(expected), "actual mother current value");
    expect(pure.key).toBe(required(query.classify(native), "native current equation").key);
    expect(required(query.classify(transferred), "transferred current equation").key).toBe(pure.key);
    if (transferred.stage !== "scalar-source") throw new TypeError("Scalar transfer lost its original stage");
    expect(transferred.memberRead).toEqual(procedureMemberRead(next.semantic));
    expect(procedureTreatmentLeft(transferred.memberRead)).toBe(procedureTreatmentLeft(next.semantic));
    expect(procedureTreatmentRight(transferred.memberRead)).toBe(procedureTreatmentRight(next.semantic));
    expect(next.semantic.head.method).toBeUndefined();
    expect(next.semantic.valence.site?.actionOwner).toBeUndefined();
    if (scope) expect(next.semantic.head.dose?.value).toBe(1);
    source = next; active = nextActive; current = transferred; ordinary = expected;
  }
  if (scope) {
    expect(ordinary.synsem.valence.instructionConditionAntecedents?.length).toBeGreaterThan(0);
    expect(ordinary.synsem.head.schedule?.timeOfDay).toEqual(["08:00:00"]);
    expect(ordinary.synsem.head.schedule?.duration).toBe(locale === "th" ? 7 : 1);
  }
});
