import { AdviceArgumentRole, type AdviceArgument, type TextRange } from "../../types";
import { hasAdviceArgumentFacts } from "../../advice";
import { countFrequencyNominalAt } from "./timing-rules";
import { equalStructuredValues } from "../../stable-structure";
import { selectedActionValenceAt } from "../procedural-context";
import { combineSignFeatureStructures, synsemFeatureStructure } from "../feature-structure";
import { lexicalSign, type HpsgDoseFeature, type HpsgLexicalRule, type HpsgNativePhraseRule, type HpsgSign, type HpsgSynsem } from "../signature";
import type { HpsgClauseContext } from "../rule-context";
import { connectorLexicalRule, doseLexicalRule } from "./core-rules";
import { nativeDaughterPorts } from "../native-relation-admission";
import { adjacentEvidence, combineSigns } from "../unification";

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
      // Preparation positions have nested prefixes. Once a consumed
      // token enters one, every longer prefix is unavailable as well.
      let checked = start;
      for (let amountStart = firstAmountStart; amountStart < context.limit &&
          context.tokens[amountStart].sourceStart < nominal.span.end; amountStart++) {
        if (!preparationTheme && amountStart !== firstAmountStart) break;
        while (checked < amountStart)
          if (context.state.consumed.has(context.tokens[checked++].index)) return signs;
        let before: HpsgSign["tokens"] | undefined;
        reading: for (const amountSign of AMOUNT_RULE.match(context, amountStart)) {
          const dose = amountSign.synsem.head.dose;
          const amountEnd = amountSign.tokens[amountSign.tokens.length - 1].sourceEnd;
          if (!dose || amountEnd > nominal.span.end || !preparationTheme && amountEnd !== amount.span.end ||
              dose.value !== licensed.value || dose.unit !== licensed.unit ||
              dose.comparator !== licensed.comparator || !equalStructuredValues(dose.range, licensed.range)) continue;
          const after = [];
          for (let index = amountSign.span.end; index < context.limit; index++) {
            const candidate = context.tokens[index];
            if (!candidate || nominal.span.end < candidate.sourceEnd) break;
            if (context.state.consumed.has(candidate.index)) continue reading;
            after.push(candidate);
          }
          if ((after.length ? after[after.length - 1].sourceEnd : amountEnd) !== nominal.span.end) continue;
          // An independent occurrence count is not a product name.
          // Require the complete residual nominal to be that exact Count,
          // without displacing qualified, registered or preparation objects.
          if (start === amountStart && after.length && !binding.preparation && licensed.attachmentClass === "administration" &&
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
          if (start < amountStart) {
            before ??= context.tokens.slice(start, amountStart);
            sign = combineMeasuredNominal(context, sign, before, nominal.argument, "right", binding);
          }
          if (sign && after.length) sign = combineMeasuredNominal(context, sign, after, nominal.argument, "left", binding);
          if (sign) signs.push(sign);
        }
      }
      return signs;
    }
  };
}


interface MeasuredProduct {
  earliestEnd: number;
  byEnd: Map<number, AdviceArgument | undefined>;
}

const measuredProducts = new WeakMap<HpsgSign, MeasuredProduct | null>();

/** A single measured Amount selects its complete product noun. Read
 * actual source coverage once per signed head, including holes. Multiple
 * compatible nouns ending at one boundary leave that boundary ambiguous. */
function measuredProduct(sign: HpsgSign): MeasuredProduct | null {
  const { dose, route } = sign.synsem.head;
  const binding = dose?.actionBinding, amount = binding?.argument;
  if (!binding || binding.nominal || binding.preparation || !amount?.span || !amount.quantity ||
      !route?.productFormKey) return null;
  const cached = measuredProducts.get(sign);
  if (cached !== undefined) return cached;
  const starts = new Set<number>(), ends = new Set<number>();
  for (const token of sign.tokens) {
    starts.add(token.sourceStart);
    ends.add(token.sourceEnd);
  }
  let earliestEnd = Infinity;
  for (const source of route.sourceRanges ?? (route.sourceRange ? [route.sourceRange] : []))
    if (amount.span.end <= source.start && starts.has(source.start) && ends.has(source.end))
      earliestEnd = Math.min(earliestEnd, source.end);
  const byEnd = new Map<number, AdviceArgument | undefined>();
  if (earliestEnd !== Infinity) for (const arg of binding.frame.args) {
    const span = arg.span;
    if (!span || arg.relation || !arg.quantity || span.start !== amount.span.start ||
        arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme &&
        arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.Material ||
        !equalStructuredValues(arg.quantity, amount.quantity)) continue;
    byEnd.set(span.end, byEnd.has(span.end) ? undefined : arg);
  }
  const result = byEnd.size ? { earliestEnd, byEnd } : null;
  measuredProducts.set(sign, result);
  return result;
}

function productLocation(sign: HpsgSign) {
  const site = sign.synsem.valence.site, range = site?.range;
  if (!site || !range || !(site.locativeGovernor || site.spatialRelation) ||
      sign.tokens[0]?.sourceStart !== range.start || sign.tokens[sign.tokens.length - 1]?.sourceEnd !== range.end) return;
  return range;
}

/** A measured product nominal keeps its selected locative Site daughter.
 * The Action licenses the complete nominal; actual Amount, product and Site
 * daughters own its source instead of treating that whole tail as an opaque noun. */
export const MEASURED_PRODUCT_SITE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.action.measured-product-site",
  daughterPorts: context => nativeDaughterPorts((sign, left) =>
    adjacentEvidence(sign, left, !!context.options?.routeMap)),
  admission: "join",
  daughterRelation() {
    return {
      left: sign => measuredProduct(sign) ?? -1,
      right: sign => productLocation(sign) ?? -1,
      keys(value, left, emit) {
        if (value === -1) return;
        if (left) {
          for (const [end, nominal] of (value as MeasuredProduct).byEnd) if (nominal) emit(end);
        } else emit((value as TextRange).end);
      },
      admits(product, site) {
        if (product === -1 || site === -1) return false;
        const { earliestEnd, byEnd } = product as MeasuredProduct, range = site as TextRange;
        return earliestEnd <= range.start && !!byEnd.get(range.end);
      }
    };
  },
  right: "site-sign",
  daughterKeys: [{ left: sign => !!sign.synsem.head.route?.productFormKey && !!sign.synsem.head.dose?.actionBinding }],
  combine(context, left, right) {
    const product = measuredProduct(left), range = productLocation(right);
    if (!product || !range || left.span.end !== right.span.start || product.earliestEnd > range.start) return;
    const nominal = product.byEnd.get(range.end);
    if (!nominal) return;
    const amount = left.synsem.head.dose!.actionBinding!.argument;
    const selected = combineSigns(left, right, context.deps, this.id);
    const selectedDose = selected?.synsem.head.dose, selectedBinding = selectedDose?.actionBinding;
    if (!selected || !selectedDose || !selectedBinding || selectedBinding.argument !== amount) return undefined;
    const synsem: HpsgSynsem = { ...selected.synsem, head: { ...selected.synsem.head,
      dose: { ...selectedDose, actionBinding: { ...selectedBinding, nominal } } } };
    return { ...selected, synsem, fs: { ...selected.fs,
      features: { ...selected.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
  }
};
