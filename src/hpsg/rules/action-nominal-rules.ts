import { AdviceArgumentRole, type AdviceArgument } from "../../types";
import { hasAdviceArgumentFacts } from "../../advice";
import { countFrequencyNominalAt } from "./timing-rules";
import { equalStructuredValues } from "../../stable-structure";
import { selectedActionValenceAt } from "../procedural-context";
import { combineSignFeatureStructures, synsemFeatureStructure } from "../feature-structure";
import { lexicalSign, type HpsgDoseFeature, type HpsgLexicalRule, type HpsgNativePhraseRule, type HpsgSign, type HpsgSynsem } from "../signature";
import type { HpsgClauseContext } from "../rule-context";
import { connectorLexicalRule, doseLexicalRule } from "./core-rules";
import { combineSigns } from "../unification";

const AMOUNT_RULE = doseLexicalRule();
const CONNECTOR_RULE = connectorLexicalRule();

function combineMeasuredNominal(
  context: HpsgClauseContext, amount: HpsgSign, tokens: HpsgSign["tokens"], nominal: AdviceArgument, headSide: "left" | "right",
  binding: NonNullable<HpsgDoseFeature["actionBinding"]>
): HpsgSign | undefined {
  // A selected neutral connector, such as a per-dose marker, is not a
  // medication noun. Preserve that existing daughter and its source evidence.
  const connector = CONNECTOR_RULE.match(context, tokens[0].index).find(candidate =>
    candidate.span.end === tokens[tokens.length - 1].index + 1);
  const noun = connector ?? lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.action.directNominal",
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
      const preparationTheme = binding?.preparation === "theme" && amount?.role === AdviceArgumentRole.Theme;
      if (!valence || !licensed || !binding || binding.preparation && !preparationTheme ||
          !amount?.span || !amount.quantity) return [];
      const nominal = valence.complements.find(complement => {
        const argument = complement.argument, span = complement.span;
        if (!span || argument.relation || !argument.quantity || span.start !== token.sourceStart) return false;
        // A preparation's Theme is the complete measured noun. Its actual
        // quantity daughter may follow a declared noun prefix such as product.
        if (preparationTheme) return argument === amount;
        return (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
           argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
          span.start <= amount.span!.start && amount.span!.end <= span.end &&
          (span.start < amount.span!.start || amount.span!.end < span.end) &&
          equalStructuredValues(argument.quantity, amount.quantity);
      });
      if (!nominal?.span) return [];
      let firstAmountStart = start;
      if (!preparationTheme) {
        while (firstAmountStart < context.limit && context.tokens[firstAmountStart].sourceStart < amount.span.start)
          firstAmountStart++;
        if (context.tokens[firstAmountStart]?.sourceStart !== amount.span.start) return [];
      }
      const signs: HpsgSign[] = [];
      for (let amountStart = firstAmountStart; amountStart < context.limit &&
          context.tokens[amountStart].sourceStart < nominal.span.end; amountStart++) {
        if (!preparationTheme && amountStart !== firstAmountStart) break;
        const before = context.tokens.slice(start, amountStart);
        if (before.some(candidate => context.state.consumed.has(candidate.index))) continue;
        for (const amountSign of AMOUNT_RULE.match(context, amountStart)) {
          const dose = amountSign.synsem.head.dose;
          const amountEnd = amountSign.tokens[amountSign.tokens.length - 1].sourceEnd;
          if (!dose || amountEnd > nominal.span.end || !preparationTheme && amountEnd !== amount.span.end ||
              dose.value !== licensed.value || dose.unit !== licensed.unit ||
              dose.comparator !== licensed.comparator || !equalStructuredValues(dose.range, licensed.range)) continue;
          const after = [];
          for (let index = amountSign.span.end; index < context.limit; index++) {
            const candidate = context.tokens[index];
            if (!candidate || nominal.span.end < candidate.sourceEnd) break;
            after.push(candidate);
          }
          if (after.some(candidate => context.state.consumed.has(candidate.index)) ||
              (after.length ? after[after.length - 1] : amountSign.tokens[amountSign.tokens.length - 1]).sourceEnd !== nominal.span.end)
            continue;
          // An independent occurrence count is not a product name.
          // Require the complete residual nominal to be that exact Count,
          // without displacing qualified, registered or preparation objects.
          if (!before.length && after.length && !binding.preparation && licensed.attachmentClass === "administration" &&
              nominal.argument.role === AdviceArgumentRole.Object && !nominal.argument.authoredPhrase &&
              !hasAdviceArgumentFacts({ ...nominal.argument, quantity: undefined })) {
            const count = countFrequencyNominalAt(context, amountSign.span.end);
            if (count?.schedule.count !== undefined && count.end === after[after.length - 1].index + 1) continue;
          }
          let sign: HpsgSign | undefined = amountSign;
          if (preparationTheme) {
            const synsem = { ...amountSign.synsem, head: { ...amountSign.synsem.head,
              dose: { ...dose, attachmentClass: licensed.attachmentClass,
                actionBinding: { ...binding, nominal: nominal.argument } } } };
            sign = { ...amountSign, synsem, fs: { ...amountSign.fs,
              features: { ...amountSign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
          }
          if (before.length) sign = combineMeasuredNominal(context, sign, before, nominal.argument, "right", binding);
          if (sign && after.length) sign = combineMeasuredNominal(context, sign, after, nominal.argument, "left", binding);
          if (sign) signs.push(sign);
        }
      }
      return signs;
    }
  };
}


/** A measured product nominal keeps its selected locative Site daughter.
 * The Action licenses the complete nominal; actual Amount, product and Site
 * daughters own its source instead of treating that whole tail as an opaque noun. */
export const MEASURED_PRODUCT_SITE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.action.measured-product-site",
  admission: "join",
  daughterRelation() {
    // Nominal and Site must end at the same authored position. Preserve
    // competing arguments at that position for quantity and owner checks.
    return {
      left(sign) {
        const binding = sign.synsem.head.dose?.actionBinding, ends: number[] = [];
        if (binding && !binding.nominal && !binding.preparation && binding.argument.span &&
            binding.argument.quantity && sign.synsem.head.route?.productFormKey) {
          for (const arg of binding.frame.args) if (arg.quantity && !arg.relation &&
              arg.span?.start === binding.argument.span.start) ends.push(arg.span.end);
        }
        return ends;
      },
      right(sign) {
        const site = sign.synsem.valence.site;
        return site?.range && (site.locativeGovernor || site.spatialRelation) ? site.range.end : -1;
      },
      keys(value, left, emit) {
        if (left) for (const end of value as number[]) emit(end);
        else if (value !== -1) emit(value);
      },
      admits: (ends, end) => (ends as number[]).indexOf(end as number) >= 0
    };
  },
  right: "site-sign",
  daughterKeys: [{ left: sign => !!sign.synsem.head.route?.productFormKey && !!sign.synsem.head.dose?.actionBinding }],
  combine(context, left, right) {
    const dose = left.synsem.head.dose, binding = dose?.actionBinding;
    const amount = binding?.argument, product = left.synsem.head.route;
    const site = right.synsem.valence.site, location = site?.range;
    if (!binding || binding.nominal || binding.preparation || !amount?.span || !amount.quantity ||
        !product?.productFormKey || !site || !location || left.span.end !== right.span.start ||
        !(site.locativeGovernor || site.spatialRelation) ||
        right.tokens[0]?.sourceStart !== location.start ||
        right.tokens[right.tokens.length - 1]?.sourceEnd !== location.end) return undefined;
    const products = product.sourceRanges ?? (product.sourceRange ? [product.sourceRange] : []);
    if (!products.some(source => amount.span!.end <= source.start && source.end <= location.start &&
        left.tokens.some(token => token.sourceStart === source.start) &&
        left.tokens.some(token => token.sourceEnd === source.end))) return undefined;
    const nominals = binding.frame.args.filter(argument => {
      const span = argument.span;
      return span && !argument.relation && argument.quantity &&
        (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
         argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
        span.start === amount.span!.start && span.end === location.end &&
        equalStructuredValues(argument.quantity, amount.quantity);
    });
    if (nominals.length !== 1) return undefined;
    const selected = combineSigns(left, right, context.deps, this.id);
    const selectedDose = selected?.synsem.head.dose, selectedBinding = selectedDose?.actionBinding;
    if (!selected || !selectedDose || !selectedBinding || selectedBinding.argument !== amount) return undefined;
    const synsem: HpsgSynsem = { ...selected.synsem, head: { ...selected.synsem.head,
      dose: { ...selectedDose, actionBinding: { ...selectedBinding, nominal: nominals[0] } } } };
    return { ...selected, synsem, fs: { ...selected.fs,
      features: { ...selected.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
  }
};
