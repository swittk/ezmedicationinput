import { AdviceArgumentRole, type AdviceArgument } from "../../types";
import { equalStructuredValues } from "../../stable-structure";
import { selectedActionValenceAt } from "../procedural-context";
import { combineSignFeatureStructures } from "../feature-structure";
import { lexicalSign, type HpsgDoseFeature, type HpsgLexicalRule, type HpsgSign, type HpsgSynsem } from "../signature";
import type { HpsgClauseContext } from "../rule-context";
import { doseLexicalRule } from "./core-rules";

const AMOUNT_RULE = doseLexicalRule();

function combineMeasuredNominal(
  amount: HpsgSign, tokens: HpsgSign["tokens"], nominal: AdviceArgument, headSide: "left" | "right",
  binding: NonNullable<HpsgDoseFeature["actionBinding"]>
): HpsgSign | undefined {
  const noun = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.action.directNominal",
    lexicalCategory: "instruction", tokens,
    synsem: { head: {}, valence: { nominalArgument: nominal }, cont: {} }, score: tokens.length });
  const left = headSide === "left" ? amount : noun;
  const right = headSide === "left" ? noun : amount;
  if (left.span.end !== right.span.start) return undefined;
  const dose = amount.synsem.head.dose!;
  const synsem: HpsgSynsem = { ...amount.synsem,
    head: { ...amount.synsem.head, dose: { ...dose, actionBinding: {
      ...binding, nominal
    } } } };
  const fs = combineSignFeatureStructures(left.fs, right.fs, "head-complement-phrase", headSide, synsem);
  if (!fs) return undefined;
  return { type: "head-complement-phrase", span: { start: left.span.start, end: right.span.end },
    tokens: [...left.tokens, ...right.tokens], synsem, fs,
    consumedTokenIndices: [...left.consumedTokenIndices, ...right.consumedTokenIndices],
    evidence: [...left.evidence, ...right.evidence], score: left.score + right.score,
    construction: { kind: "head-complement", operation: "unify", headSide,
      leftType: left.type, rightType: right.type } };
}

/** A direct measured nominal combines the existing Amount construction with
 * its lexical material noun, in either authored order. The amount remains open
 * until that same action head is selected. */
export function measuredActionNominalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return { id: "hpsg.cx.action.measuredNominal", type: "head-complement-phrase",
    match(context, start) {
      const token = context.tokens[start];
      if (!token) return [];
      const valence = selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
      const licensed = valence?.dose, binding = licensed?.actionBinding, amount = binding?.argument;
      if (!valence || !licensed || !binding || binding.preparation || !amount?.span || !amount.quantity) return [];
      const nominal = valence.complements.find(complement => {
        const argument = complement.argument, span = complement.span;
        return span && !argument.relation && argument.quantity &&
          (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
           argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
          span.start === token.sourceStart && span.start <= amount.span!.start && amount.span!.end <= span.end &&
          (span.start < amount.span!.start || amount.span!.end < span.end) &&
          equalStructuredValues(argument.quantity, amount.quantity);
      });
      if (!nominal?.span) return [];
      let amountStart = start;
      while (amountStart < context.limit && context.tokens[amountStart].sourceStart < amount.span.start) amountStart++;
      if (context.tokens[amountStart]?.sourceStart !== amount.span.start) return [];
      const before = context.tokens.slice(start, amountStart);
      if (before.some(candidate => context.state.consumed.has(candidate.index))) return [];
      const signs: HpsgSign[] = [];
      for (const amountSign of AMOUNT_RULE.match(context, amountStart)) {
        const dose = amountSign.synsem.head.dose;
        if (!dose || amountSign.tokens[amountSign.tokens.length - 1].sourceEnd !== amount.span.end ||
            dose.value !== licensed.value || dose.unit !== licensed.unit ||
            dose.comparator !== licensed.comparator || !equalStructuredValues(dose.range, licensed.range)) continue;
        const after = [];
        for (let index = amountSign.span.end; index < context.limit; index++) {
          const candidate = context.tokens[index];
          if (!candidate || nominal.span.end < candidate.sourceEnd) break;
          after.push(candidate);
        }
        if (after.some(candidate => context.state.consumed.has(candidate.index)) ||
            (after.length ? after[after.length - 1] : amountSign.tokens[amountSign.tokens.length - 1]).sourceEnd !== nominal.span.end) continue;
        let sign: HpsgSign | undefined = amountSign;
        if (before.length) sign = combineMeasuredNominal(sign, before, nominal.argument, "right", binding);
        if (sign && after.length) sign = combineMeasuredNominal(sign, after, nominal.argument, "left", binding);
        if (sign) signs.push(sign);
      }
      return signs;
    }
  };
}
