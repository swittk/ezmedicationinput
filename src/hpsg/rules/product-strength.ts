import { actionMatchAt } from "../../instruction-action-parser";
import { signFeatureStructure } from "../feature-structure";
import { getDoseUnitKind } from "../../unit-lexicon";
import { getUnitCategory } from "../../utils/units";
import { attachedNumberUnitAt, normalizeTokenLower, PRESENTATION_MULTIPLIER_TOKENS } from "../lexical-classes";
import { productStrength } from "../lexical-classes.json";
import { directDoseUnitAfter, doseNumberValue, dottedDoseUnitAt, clinicalMassTerm, normalizeClinicalDoseUnit, quantityTokenAvailable } from "../quantity-lexicon";
import type { HpsgClauseContext } from "../rule-context";
import type { CanonicalDoseRange } from "../../types";
import { lexicalSign, type HpsgInstructionFeature, type HpsgSign } from "../signature";

/** A complete ingredient term has a mass or activity unit. In liquids the
 * final denominator must be a volume, even when the slash touches a unit.
 * Record the spelling as a product modifier, never as a second dose. */
function strengthEnd(context: HpsgClauseContext, start: number, volume: boolean, enclosingEnd?: number) {
  let value: number | undefined, end: number | undefined, separator: string | undefined;
  let complete = false, denominator = false;
  for (let i = start; i < context.limit && quantityTokenAvailable(context, i); ++i) {
    const token = context.tokens[i];
    if (enclosingEnd !== undefined && token.sourceEnd > enclosingEnd) break;
    // A numeric slash might have an independent fraction reading in the
    // lexicon. A product qualifier preserves those authored components.
    const surface = token.sourceText ?? token.original;
    for (const component of surface.toLowerCase().split(/([/+])/u)) {
      const part = component.trim();
      if (!part) continue;
      if (complete) {
        if (denominator || part !== "/" && part !== "+") return end;
        separator = part;
        complete = false;
        continue;
      }
      // Two positive ingredient quantities can share the following mass
      // unit. Only a slash after a complete term licenses a volume divisor.
      if (value !== undefined && part === "/") {
        value = undefined;
        separator = undefined;
        continue;
      }
      let raw = part;
      if (value === undefined) {
        if (/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(part)) {
          value = Number(part);
          if (!(value > 0)) return end;
          continue;
        }
        const term = attachedNumberUnitAt(part);
        if (!term || !(term.value > 0)) return end;
        value = term.value;
        raw = term.rawUnit;
      }
      const dot = context.tokens[i + 1];
      const dotted = raw === token.lower && dot?.original === "." &&
        token.sourceEnd === dot.sourceStart && quantityTokenAvailable(context, i + 1) &&
        (enclosingEnd === undefined || dot.sourceEnd <= enclosingEnd)
        ? (productStrength.dottedUnits as Readonly<Record<string, string>>)[raw] : undefined;
      if (dotted) i++;
      const unit = dotted ?? normalizeClinicalDoseUnit(token.canonical ?? raw, context.options) ?? raw;
      if (!clinicalMassTerm(value, unit)) {
        if (!volume || separator !== "/" || getUnitCategory(unit) !== "volume") return end;
        denominator = true;
      }
      complete = true;
      value = undefined;
    }
    if (complete && (!volume || denominator)) end = i + 1;
  }
  return end;
}

function strengthDescription(context: HpsgClauseContext, first: number, end: number): HpsgInstructionFeature {
  const origin = context.tokens[first].sourceStart, finish = context.tokens[end - 1].sourceEnd;
  const text = context.state.input.slice(origin, finish);
  const rule = "hpsg.lex.dose.productStrength";
  return {
    attachment: "administration",
    coding: productStrength.coding,
    text: productStrength.labels.en + " " + text,
    i18n: { en: productStrength.labels.en + " " + text, th: productStrength.labels.th + " " + text },
    evidence: [{ rule, lexicalCategory: "instruction", spans: [{ start: origin, end: finish, text }] }]
  };
}

/** A numeral can select a presentation across an intervening strength.
 * Its unit and the strength's measurement are separate lexical heads. */
export function countedStrengthPresentation(
  context: HpsgClauseContext, start: number, count: number | CanonicalDoseRange, first = start + 1
): HpsgSign | undefined {
  if (first + 1 >= context.limit || !(typeof count === "number" ? count > 0 :
      count.low !== undefined && count.low > 0 && count.high !== undefined && count.high >= count.low)) return;
  const multiplier = context.tokens[first];
  if (PRESENTATION_MULTIPLIER_TOKENS.has(normalizeTokenLower(multiplier))) {
    if (first + 2 >= context.limit || !quantityTokenAvailable(context, first)) return;
    first++;
  }
  const next = context.tokens[first];
  if (!next || !/^[.0-9]/u.test(next.sourceText ?? next.original)) return;
  const end = strengthEnd(context, first, false);
  if (!end || end >= context.limit) return;
  const form = directDoseUnitAfter(context, end);
  if (!form || form.end > context.limit || getDoseUnitKind(form.unit) !== "counted_presentation") return;
  const modifier = strengthDescription(context, first, end);
  return lexicalSign({
    type: "dose-sign", rule: "hpsg.lex.dose.strengthBeforePresentation",
    tokens: context.tokens.slice(start, form.end),
    synsem: {
      head: { dose: typeof count === "number" ? { value: count, unit: form.unit }
        : { range: count, unit: form.unit } },
      valence: { instructions: [modifier] }, cont: { clauseKind: "administration" }
    },
    score: 16
  });
}

function productExtent(context: HpsgClauseContext, start: number, previousEnd: number, unit: string) {
  if (!quantityTokenAvailable(context, start)) return;
  const next = context.tokens[start];
  const enclosed = next.parenthesis;
  if (!enclosed && productStrength.connectors.indexOf(next.lower) < 0) return;
  const volume = getUnitCategory(unit) === "volume";
  if (!volume && getDoseUnitKind(unit) !== "counted_presentation") return;
  if (enclosed && enclosed.previousEnd !== previousEnd) return;
  const first = enclosed ? start : start + 1;
  const end = strengthEnd(context, first, volume, enclosed?.end);
  if (!end || enclosed && context.tokens[end - 1].sourceEnd !== enclosed.end) return;
  return { first, end };
}

/** The free instruction lexeme cannot finish inside a measured product
 * nominal. A dotted unit can still terminate a sentence when the following
 * terms do not complete a strength for the preceding presentation. */
export function ingredientUnitPeriod(context: HpsgClauseContext, index: number): boolean {
  const tokens = context.tokens;
  if (index < 4 ||
      !(productStrength.dottedUnits as Readonly<Record<string, string>>)[tokens[index - 1].lower]) return false;
  const first = index - 2;
  const start = tokens[first].parenthesis ? first : first - 1;
  const previous = tokens[start - 1];
  const dotted = previous.original === ".";
  const form = dotted ? start - 2 : start - 1;
  const amount = doseNumberValue(tokens[form - 1]);
  if (!amount || amount <= 0 || !quantityTokenAvailable(context, form - 1)) return false;
  const unit = dotted ? dottedDoseUnitAt(tokens, form) : directDoseUnitAfter(context, form)?.unit;
  const extent = unit && productExtent(context, start, previous.sourceEnd, unit);
  return !!extent && extent.end > index;
}

/** Keep the unmodified Amount available. Only this longer daughter
 * attaches the parenthesized or governed strength to that presentation. */
export function presentationWithStrength(context: HpsgClauseContext, amount: HpsgSign): HpsgSign | undefined {
  const start = amount.span.end;
  if (start >= context.limit) return;
  const dose = amount.synsem.head.dose;
  if (!dose?.unit || !dose.value || dose.actionBinding || dose.clinicalQuantity ||
      dose.unresolvedAmount) return;
  const extent = productExtent(context, start, amount.tokens[amount.tokens.length - 1].sourceEnd, dose.unit);
  if (!extent) return;
  const { first } = extent;
  let end = extent.end;
  // A following independent action can use the final unit period as
  // its clause boundary. Internal dots and enclosed strengths stay whole.
  if (!context.tokens[start].parenthesis && end < context.limit &&
      context.tokens[end - 1].original === "." &&
      actionMatchAt(context.tokens, end, context.options, false, undefined, false, false, context.limit)) end--;
  const modifier = strengthDescription(context, first, end);
  const rule = "hpsg.lex.dose.productStrength";
  const complement = lexicalSign({ type: "instruction-sign", rule, lexicalCategory: "instruction",
    tokens: context.tokens.slice(start, end),
    synsem: { head: {}, valence: { instructions: [modifier] }, cont: {} },
    score: 8 });
  // Preserve the dosage daughter's own range. Its product description
  // contributes source coverage without widening the administered amount.
  const valence = amount.synsem.valence;
  const synsem = { ...amount.synsem, valence: { ...valence,
    instructions: [...(valence.instructions ?? []), modifier] } };
  return { ...amount, span: { start: amount.span.start, end },
    tokens: [...amount.tokens, ...complement.tokens],
    consumedTokenIndices: [...amount.consumedTokenIndices, ...complement.consumedTokenIndices],
    evidence: [...amount.evidence, ...complement.evidence],
    score: amount.score + complement.score,
    synsem, fs: signFeatureStructure(amount.type, synsem) };
}
