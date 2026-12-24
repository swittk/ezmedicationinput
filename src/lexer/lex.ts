import {courseDurationUnit} from "../hpsg/timing-lexicon";
import {isDoseFormPresentationUnit} from "../unit-lexicon";
import {annotateLiteralDates} from "./literal-dates";
import {compactUnitQuotient} from "./quantity-quotient";
import {measuredUnitDimension} from "../utils/units";
import {annotatePositionalQuantities} from "./positional-quantity";
import { STARTS_DECIMAL, ALL_DECIMAL, DECIMAL_RANGE } from "../unicode-patterns";
import type { ParseOptions } from "../types";
import { DAY_OF_WEEK_TOKENS, EVENT_TIMING_TOKENS } from "../maps";
import { EventTiming } from "../types";
import lexicalVocabulary, {
  hardSegmentBoundaryTokens as fixedLexicalHardSegmentBoundaryTokens
} from "../hpsg/lexical-classes.json";
import { FREQUENCY_NUMBER_WORDS_DATA,isOriginalVisitClassifier,normalizeTokenLower,DOSE_UNIT_CONNECTORS,compactDurationParts,compactFrequencyParts, DOSE_COMPARATOR_SYMBOLS, doseComparatorNumberAt, EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES, DURATION_LEAD_TOKENS, INSTRUCTION_DURATION_UNITS,
  RELATIVE_INTERVAL_TRAILING_RELATIONS, MEAL_RELATION_BY_TOKEN, CLOCK_LEAD_TOKENS, isClockListSeparator,
  parseClockToken, parseClockAt, attachedNumberUnitAt, COMPOUND_DOSE_UNITS, DOSE_NUMBER_WORDS, DOSE_FRACTION_WORDS,
  DOSE_FRACTION_DENOMINATOR_WORDS, DOSE_ADDITIVE_QUANTITY_CONNECTORS, additiveDoseContinuationAt, millionDoseNumberAt,
  INSTRUCTION_NOMINAL_ARTICLES, RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS, doseRangeNumberAt } from "../hpsg/lexical-classes";
import { directDoseUnitAfter,directDoseUnitAt, dottedDoseUnitAt, doseNumberValue, medicationAmountAt, normalizeClinicalDoseUnit,
  plainClinicalNumberAt } from "../hpsg/quantity-lexicon";
import { LexKind, LexToken, SurfaceToken, SurfaceTokenKind } from "./token-types";
import { classifyLexKind, scanSurfaceTokens } from "./surface";
import { applyLocaleLexicon, getMedicationLexerLocalePack,declaredSurfaceTokenizer } from "./locale";
import { resolvedMedicationSourceLocale } from "../locale-detection";
import { eventTimingExpressionAt } from "../event-timing-expression";

const PER_SLASH_UNITS = new Set(lexicalVocabulary.compactLexicalFeatures.perSlashUnits);
const TYPOGRAPHIC_APOSTROPHES = /[‘’ʼ]/gu;
// An optional partitive/article can precede the longest declared compound unit.
const ADJACENT_DOSE_UNIT_TOKEN_LIMIT = 2 + COMPOUND_DOSE_UNITS.reduce((longest, unit) =>
  Math.max(longest, 2, ...(unit.tailSequences ?? []).map(tail => tail.length + 1)), 1);

const COMPACT_DISCRETE_UNITS_PATTERN = new RegExp(lexicalVocabulary.compactLexicalFeatures.discreteUnits, "i");
const PER_SLASH_QUANTITY = new RegExp("^([0-9]+(?:\\.[0-9]+)?)/(" + lexicalVocabulary.compactLexicalFeatures.perSlashUnits.join("|") + ")$", "i");
const ORDINAL_SUFFIX_SOURCE = lexicalVocabulary.compactLexicalFeatures.ordinalSuffixes.join("|");
const ORDINAL_SUFFIX = new RegExp("^(?:" + ORDINAL_SUFFIX_SOURCE + ")$", "i");
const COMPACT_DISCRETE_UNIT_SUFFIX_PATTERN = /^[A-Za-z-]+$/;

function isNumericText(value: string): boolean {
  return /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(value);
}

function hasWhitespaceAround(surface: SurfaceToken, input: string): boolean {
  const before = surface.start > 0 ? input[surface.start - 1] : "";
  const after = surface.end < input.length ? input[surface.end] : "";
  return /\s/.test(before) && /\s/.test(after);
}

function isSurfaceText(surface: SurfaceToken | undefined): surface is SurfaceToken {
  return Boolean(surface && surface.kind === SurfaceTokenKind.Text);
}

function buildToken(
  text: string,
  surfaces: SurfaceToken[],
  input: string,
  start?: number,
  end?: number,
  derived?: true
): LexToken {
  const first = surfaces[0];
  const last = surfaces[surfaces.length - 1];
  const sourceStart = start ?? first.start;
  const sourceEnd = end ?? last.end;
  const classified = classifyLexKind(text);

  return {
    original: text,
    ...(surfaces.length===1 && first.exteriorSentenceStop && sourceStart===first.start && sourceEnd===first.end?{exteriorSentenceStop:true as const}:{}),
    // Punctuation equivalents share lexical lookup identity, never source text.
    lower: text.toLowerCase().replace(TYPOGRAPHIC_APOSTROPHES, "'"),
    index: -1,
    kind: classified.kind,
    value: classified.value,
    low: classified.low,
    high: classified.high,
    sourceStart,
    sourceEnd,
    surfaceIndices: surfaces.map((surface) => surface.index),
    sourceText: input.slice(sourceStart, sourceEnd),
    derived
  };
}

function pushIfPresent<T>(values: T[], value: T | undefined): void {
  if (value !== undefined) {
    values.push(value);
  }
}

function buildFractionPartToken(
  part: string,
  surface: SurfaceToken | undefined,
  input: string,
  start: number | undefined,
  end: number | undefined
): LexToken | undefined {
  if (!part || !surface || start === undefined || end === undefined || end <= start) {
    return undefined;
  }
  return buildToken(part, [surface], input, start, end, true);
}

function buildFractionTokens(
  left: SurfaceToken,
  slash: SurfaceToken,
  right: SurfaceToken,
  input: string,
  options?: ParseOptions
): LexToken[] | undefined {
  const leftMatch = left.lower.match(/^([a-z]*)([0-9]+(?:\.[0-9]+)?)$/i);
  if (!leftMatch) return undefined;
  const rightMatch = right.lower.match(/^([0-9]+(?:\.[0-9]+)?)([a-z]*)$/i);
  let denominator: number;
  let suffix: string;
  if (rightMatch) {
    denominator = parseFloat(rightMatch[1]);
    suffix = rightMatch[2];
  } else {
    // Reuse the common attached-number and complete-unit owners, then emit
    // the fraction and suffix once through the ordinary construction below.
    if (!right.original.includes("/")) return undefined;
    const attached = attachedNumberUnitAt(right.lower);
    if (!attached || !normalizeClinicalDoseUnit(attached.rawUnit, options)) return undefined;
    denominator = attached.value;
    suffix = attached.rawUnit;
  }

  const numerator = parseFloat(leftMatch[2]);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return undefined;
  }

  const tokens: LexToken[] = [];
  const prefix = leftMatch[1];
  const value = numerator / denominator;
  const valueText = value.toString();

  pushIfPresent(
    tokens,
    buildFractionPartToken(prefix, left, input, left.start, left.start + prefix.length)
  );
  const fraction = buildToken(valueText, [left, slash, right], input,
    left.start + prefix.length, right.end - suffix.length, true);
  if (value > 0 && value < 1) fraction.fractionNumeral = true;
  tokens.push(fraction);
  pushIfPresent(
    tokens,
    buildFractionPartToken(
      suffix,
      right,
      input,
      right.end - suffix.length,
      right.end
    )
  );

  return tokens;
}

/** Expose both numeral surfaces when whitespace or segmentation splits a fraction. */
function separatedFractionSurfaces(numerator: SurfaceToken, surfaces: SurfaceToken[], index: number) {
  const following = surfaces[index];
  if (!isSurfaceText(following)) return undefined;
  if (numerator.original.endsWith("/")) {
    const start = numerator.end - 1;
    return {
      numerator: { ...numerator, original: numerator.original.slice(0, -1), lower: numerator.lower.slice(0, -1), end: start },
      divider: { ...numerator, original: "/", lower: "/", start },
      denominator: following, nextIndex: index + 1
    };
  }
  if (following.original === "/") {
    const denominator = surfaces[index + 1];
    return isSurfaceText(denominator) ? { numerator, divider: following, denominator, nextIndex: index + 2 } : undefined;
  }
  if (!following.original.startsWith("/")) return undefined;
  const end = following.start + 1;
  return {
    numerator, divider: { ...following, original: "/", lower: "/", end },
    denominator: { ...following, original: following.original.slice(1), lower: following.lower.slice(1), start: end },
    nextIndex: index + 1
  };
}

function pushSplitParts(
  output: LexToken[],
  surface: SurfaceToken,
  parts: string[],
  input: string
): void {
  let searchOffset = 0;
  const sourceLower = surface.lower;

  for (const part of parts) {
    const lowerPart = part.toLowerCase();
    const found = sourceLower.indexOf(lowerPart, searchOffset);
    if (found === -1) {
      output.push(buildToken(part, [surface], input, undefined, undefined, true));
      continue;
    }

    const partStart = surface.start + found;
    const partEnd = partStart + part.length;
    searchOffset = partEnd - surface.start;
    output.push(
      buildToken(
        part,
        [surface],
        input,
        partStart,
        partEnd,
        part !== surface.original ? true : undefined
      )
    );
  }
}

function splitCompactToken(token: string): string[] {
  // Punctuation after a *complete* numeric operand is a distinct original
  // source token; a colon inside a clock/ratio is not such a closure.
  if(token.endsWith(":")||token.endsWith("：")){
    const prefix=token.slice(0,-1),kind=classifyLexKind(prefix).kind;
    if(kind===LexKind.Number||kind===LexKind.NumberRange||kind===LexKind.Ordinal)return [prefix,token.slice(-1)];
  }
  // The compact source spelling has the same three original constituents
  // as "x 7 d". Keep original endpoints, including decimal and uppercase
  // spellings, and never turn an unknown unit into a treatment length.
  const duration=compactDurationParts(token);
  if(duration&&courseDurationUnit(duration.unitSurface))return [token.slice(0,duration.numberStart),
    token.slice(duration.numberStart,duration.unitStart),token.slice(duration.unitStart)];
  const compactDiscrete = token.match(
    /^((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))([A-Za-z-]+)$/
  );
  if (compactDiscrete && COMPACT_DISCRETE_UNIT_SUFFIX_PATTERN.test(compactDiscrete[2]) &&
      COMPACT_DISCRETE_UNITS_PATTERN.test(compactDiscrete[2])) {
    return [compactDiscrete[1], compactDiscrete[2]];
  }
  if (/^[0-9]+(?:\.[0-9]+)?$/.test(token)) {
    return [token];
  }

  // Keep the original numeric factors and multiplication sign separately
  // addressable. Only a grammatical recipient can assign these a dose sense.
  const factors=token.match(/^(\d+(?:\.\d+)?)([x*×])(\d+(?:\.\d+)?)$/i);
  if(factors)return factors.slice(1);
  const compactTimesWord = token.match(/^([0-9]+(?:\.[0-9]+)?[x*])([A-Za-z-]+)$/i);
  if (compactTimesWord) {
    return [compactTimesWord[1], compactTimesWord[2]];
  }

  const compactPoMeal = token.match(/^(po)(ac|pc|c)$/i);
  if (compactPoMeal) {
    return [compactPoMeal[1], compactPoMeal[2]];
  }

  if (/^[A-Za-z]+$/.test(token)) {
    return [token];
  }

  const qRange = token.match(/^q([0-9]+(?:\.[0-9]+)?)-([0-9]+(?:\.[0-9]+)?)([A-Za-z-]+)$/i);
  if (qRange) {
    return [token.charAt(0), `${qRange[1]}-${qRange[2]}`, qRange[3]];
  }

  const match = token.match(/^([0-9]+(?:\.[0-9]+)?)([A-Za-z-]+)$/);
  if (match) {
    const [, numberPart, suffix] = match;
    if (ORDINAL_SUFFIX.test(suffix)) {
      return [token];
    }
    const compactPoMealUnit = suffix.match(/^(po)(ac|pc|c)$/i);
    if (compactPoMealUnit) {
      return [numberPart, compactPoMealUnit[1], compactPoMealUnit[2]];
    }
    if (!/^x\d+/i.test(suffix) && !/^q\d+/i.test(suffix)) {
      return [numberPart, suffix];
    }
  }

  return [token];
}

function tryDayRangeToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string
): { token: LexToken; nextIndex: number } | undefined {
  const start = surfaces[index];
  const hyphen = surfaces[index + 1];
  const end = surfaces[index + 2];

  if (
    !isSurfaceText(start) ||
    !hyphen ||
    hyphen.original !== "-" ||
    !isSurfaceText(end) ||
    !DAY_OF_WEEK_TOKENS[start.lower] ||
    !DAY_OF_WEEK_TOKENS[end.lower]
  ) {
    return undefined;
  }

  return {
    token: buildToken(`${start.original}-${end.original}`, [start, hyphen, end], input, undefined, undefined, true),
    nextIndex: index + 3
  };
}

function tryQRangeToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string
): { token: LexToken; nextIndex: number } | undefined {
  const start = surfaces[index];
  const hyphen = surfaces[index + 1];
  const end = surfaces[index + 2];

  if (!isSurfaceText(start) || !hyphen || hyphen.original !== "-" || !isSurfaceText(end)) {
    return undefined;
  }

  const startMatch = start.lower.match(/^q([0-9]+(?:\.[0-9]+)?)$/);
  const endMatch = end.lower.match(/^([0-9]+(?:\.[0-9]+)?)([a-z]+)$/);
  if (!startMatch || !endMatch) {
    return undefined;
  }

  return {
    token: buildToken(
      `q${startMatch[1]}-${endMatch[1]}${endMatch[2]}`,
      [start, hyphen, end],
      input,
      undefined,
      undefined,
      true
    ),
    nextIndex: index + 3
  };
}

/** Expose a slash between two explicitly measured quantities. The surface
 * may contain the end of the first measure and only the number of the next
 * (e.g. "mg/5" + "mL"). A bare unit quotient, fraction, clock, date or a
 * caller-declared compound unit keeps its own existing lexical reading. */
function splitAdjacentMeasures(surface:SurfaceToken,following:SurfaceToken|undefined,options?:ParseOptions):string[]|undefined{
  if(!isSurfaceText(surface))return;
  const word=surface.original,cut=word.indexOf("/");
  if(cut<1||cut!==word.lastIndexOf("/")||normalizeClinicalDoseUnit(word,options))return;
  const a=/^([0-9]+(?:[.][0-9]+)?|[.][0-9]+)?([^0-9.\s/]+)$/u.exec(word.slice(0,cut));
  const b=/^([0-9]+(?:[.][0-9]+)?|[.][0-9]+)([^0-9.\s/]*)$/u.exec(word.slice(cut+1));
  if(!a||!b)return;
  const before=normalizeClinicalDoseUnit(a[2],options),after=normalizeClinicalDoseUnit(b[2]||(isSurfaceText(following)?following.original:""),options);
  if(!before||!after)return;
  const u=measuredUnitDimension(before),v=measuredUnitDimension(after);
  if((u!=="mass"&&u!=="biologic-activity")||(v!=="mass"&&v!=="volume"&&v!=="biologic-activity"))return;
  return [...(a[1]?[a[1]]:[]),a[2],"/",b[1],...(b[2]?[b[2]]:[])];
}

/** A range endpoint may carry a compound unit. The slash remains unit text;
 * this lexical split does not interpret or normalize it. */
function splitNumericRangeEndpoint(surface: string): string[] {
  if (surface.indexOf('/') >= 0) {
    const attached = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)([^0-9.\s][^\s]*\/[^\s]+)$/u.exec(surface);
    if (attached) return [attached[1], attached[2]];
  }
  const attached = attachedNumberUnitAt(surface.toLowerCase());
  if (attached) {
    const unitStart = surface.length - attached.rawUnit.length;
    return [surface.slice(0, unitStart), surface.slice(unitStart)];
  }
  return splitCompactToken(surface);
}

/** Both dose ranges and compact cadence share numeric endpoints. Keep the
 * complete count-per-period constituent before splitting a compound unit. */
function numericRangeTokens(
  left: string, dash: string, right: SurfaceToken,
  surfaces: SurfaceToken[], input: string
): LexToken[] | undefined {
  const combined = left + dash + right.original;
  if (compactFrequencyParts(combined)) {
    return [buildToken(combined, surfaces, input, undefined, undefined, true)];
  }
  const parts = splitNumericRangeEndpoint(right.original);
  if (!isNumericText(parts[0])) return undefined;
  const tokens = [buildToken(left + dash + parts[0], surfaces, input,
    surfaces[0].start, right.start + parts[0].length, true)];
  pushSplitParts(tokens, right, parts.slice(1), input);
  return tokens;
}

const COMPACT_NUMERIC_RANGE = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)([-–—])(.+)$/u;

function compactRangeUpperSurface(surface: SurfaceToken, upper: string): SurfaceToken {
  return { ...surface, original: upper, lower: upper.toLowerCase(), start: surface.end - upper.length };
}

/** Reuse the selected provider on the one adjacent lexical atom. Source offsets
 * are local to this bounded input; only its recognized lexical facts are read. */
function boundedLocaleTokens(token: LexToken, input: string, locale: string): LexToken[] {
  const source = input.slice(token.sourceStart, token.sourceEnd);
  return applyLocaleLexicon([{ ...token, sourceStart: 0, sourceEnd: source.length,
    sourceText: source }], source, locale);
}

function boundedLocaleToken(token: LexToken, input: string, locale: string): LexToken | undefined {
  return boundedLocaleTokens(token, input, locale)[0];
}

/** Existing clock heads and adjacent list atoms keep their operand before
 * irreversible numeric folding. Only the ambiguous local boundary is inspected. */
function clockOperandBeforeNumericFold(
  surface: SurfaceToken, preceding: readonly LexToken[], input: string, locale: string,
  rangeEnd?: SurfaceToken, followingUnit?: SurfaceToken, options?: ParseOptions
): LexToken | undefined {
  // An explicit compound unit belongs to the adjacent range endpoint. Keep
  // that existing quantity span before considering a clock-shaped number.
  const rangeUnit = rangeEnd && (splitNumericRangeEndpoint(rangeEnd.original)[1] ?? followingUnit?.original);
  if (rangeUnit && /^[^0-9.\s/]/u.test(rangeUnit) && rangeUnit.includes("/")) return undefined;
  const token = buildToken(surface.original, [surface], input);
  const rawClock = parseClockToken(token);
  // A declared dose unit owns a range after a list separator. A direct
  // clock head still owns its clock before a following medication amount.
  if (!hasClockListContext(preceding, input, locale, undefined,
      !rangeUnit || !normalizeClinicalDoseUnit(rangeUnit, options))) return undefined;
  if (rawClock) return token;
  // Before splitting a compound slash unit, read this one licensed clock
  // operand through the same registered provider as the ordinary clock list.
  const localized = boundedLocaleToken(token, input, locale);
  return parseClockToken(localized) ? { ...token, canonical: localized?.canonical } : undefined;
}

/** The same typed head/list context licenses a preserved atom and a compact list. */
function hasClockListContext(
  preceding: readonly LexToken[], input: string, locale: string, separator?: LexToken, allowList = true,
  precedingCount = preceding.length
): boolean {
  const previous = separator ?? preceding[precedingCount - 1];
  if (!previous) return false;
  const head = CLOCK_LEAD_TOKENS.has(previous.canonical ?? previous.lower) ||
    isClockListSeparator(previous.canonical ?? previous.lower) ? previous :
    boundedLocaleToken(previous, input, locale);
  const key = head?.canonical ?? head?.lower;
  if (key && CLOCK_LEAD_TOKENS.has(key)) return true;
  const clockIndex = precedingCount - (separator ? 1 : 2);
  const previousClock = preceding[clockIndex];
  if (!allowList || !key || !isClockListSeparator(key) || !previousClock) return false;
  if (parseClockToken(previousClock)) return true;
  const clockTail = boundedLocaleToken(previousClock, input, locale);
  if (parseClockToken(clockTail)) return true;
  const withMeridiem = parseClockToken(preceding[clockIndex - 1], clockTail);
  return withMeridiem?.tokens.length === 2;
}

function tryNumericRangeToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string,
  preceding: readonly LexToken[],
  locale: string,
  options?: ParseOptions
): { tokens: LexToken[]; nextIndex: number } | undefined {
  const start = surfaces[index];
  const hyphen = surfaces[index + 1];
  const end = surfaces[index + 2];

  if (isSurfaceText(start)) {
    // A colon clock cannot be the lower endpoint of a quantity range.
    // Keep its exact span (or an already complete meridiem clock) and
    // expose the dash only with a separate, measured right operand.
    const seam = start.original.search(/[-–—]/u);
    if (seam >= 0 && seam + 1 < start.original.length &&
        (seam === 0 || start.original.indexOf(":") >= 0)) {
      const left = seam ? buildToken(start.original.slice(0, seam), [start], input,
        start.start, start.start + seam, true) : undefined;
      const prior = preceding.length;
      if (left ? parseClockToken(left) :
          prior > 1 && parseClockToken(preceding[prior - 2], preceding[prior - 1])?.tokens.length === 2) {
        const right = compactRangeUpperSurface(start, start.original.slice(seam + 1));
        const amount: LexToken[] = [];
        pushSplitParts(amount, right, splitNumericRangeEndpoint(right.original), input);
        if (amount[0]?.kind === LexKind.Number &&
            (directDoseUnitAfter({ tokens: amount, options }, 1) ||
              amount.length === 1 && hasAdjacentDoseUnit(surfaces, index + 1, input, locale, options))) {
          const dash = buildToken(start.original[seam], [start], input, right.start - 1, right.start, true);
          return { tokens: left ? [left, dash, ...amount] : [dash, ...amount], nextIndex: index + 1 };
        }
      }
    }
    const compact = COMPACT_NUMERIC_RANGE.exec(start.original);
    if (compact) {
      const [, left, dash, upper] = compact;
      const right = compactRangeUpperSurface(start, upper);
      const clockSurface = { ...start, original: left, lower: left.toLowerCase(), end: start.start + left.length };
      const clock = clockOperandBeforeNumericFold(clockSurface, preceding, input, locale, right, surfaces[index + 1], options);
      if (clock) {
        const tokens = [clock, buildToken(dash, [start], input, clockSurface.end, right.start, true)];
        pushSplitParts(tokens, right, splitNumericRangeEndpoint(right.original), input);
        return { tokens, nextIndex: index + 1 };
      }
      const tokens = numericRangeTokens(left, dash, right, [start], input);
      if (tokens) return { tokens, nextIndex: index + 1 };
    }
  }
  // Either numeric endpoint may own the adjacent dash. Both spellings are
  // the same bounded range, including an attached unit on the right endpoint.
  if (isSurfaceText(start) && isSurfaceText(hyphen)) {
    const leftDash = /[-–—]$/u.test(start.lower);
    const left = leftDash ? start.original.slice(0, -1) : start.original;
    const rightOffset = leftDash ? 0 : 1;
    if (leftDash || /^[-–—]/u.test(hyphen.lower)) {
      const right = { ...hyphen, original: hyphen.original.slice(rightOffset),
        lower: hyphen.lower.slice(rightOffset), start: hyphen.start + rightOffset };
      const dash = leftDash ? start.original.slice(-1) : hyphen.original[0];
      const clockSurface = leftDash ? { ...start, original: left, lower: left.toLowerCase(), end: start.end - 1 } : start;
      const clock = clockOperandBeforeNumericFold(clockSurface, preceding, input, locale, right, surfaces[index + 2], options);
      if (clock && right.original) {
        const boundary = leftDash ? start : hyphen;
        const dashStart = leftDash ? start.end - 1 : hyphen.start;
        const tokens = [clock, buildToken(dash, [boundary], input, dashStart, dashStart + 1, true)];
        pushSplitParts(tokens, right, splitNumericRangeEndpoint(right.original), input);
        return { tokens, nextIndex: index + 2 };
      }
      if (!isNumericText(left)) return undefined;
      const tokens = numericRangeTokens(left, dash, right, [start, hyphen], input);
      if (tokens) return { tokens, nextIndex: index + 2 };
    }
  }
  if (!isSurfaceText(start) || !hyphen || !/^[-–—]$/u.test(hyphen.original) ||
      !isSurfaceText(end) || !isNumericText(start.lower)) return undefined;
  const clock = clockOperandBeforeNumericFold(start, preceding, input, locale, end, surfaces[index + 3], options);
  if (clock) return { tokens: [clock, buildToken(hyphen.original, [hyphen], input)], nextIndex: index + 2 };
  const tokens = numericRangeTokens(start.original, hyphen.original, end, [start, hyphen, end], input);
  return tokens ? { tokens, nextIndex: index + 3 } : undefined;
}

function trySlashUnitExpansion(
  surfaces: SurfaceToken[],
  index: number,
  input: string
): { tokens: LexToken[]; nextIndex: number } | undefined {
  const valueToken = surfaces[index];
  const slash = surfaces[index + 1];
  const unitToken = surfaces[index + 2];

  if (
    !isSurfaceText(valueToken) ||
    !slash ||
    slash.original !== "/" ||
    !isSurfaceText(unitToken) ||
    !isNumericText(valueToken.lower) ||
    !PER_SLASH_UNITS.has(unitToken.lower)
  ) {
    return undefined;
  }

  return {
    tokens: [
      buildToken(valueToken.original, [valueToken], input),
      buildToken("per", [slash], input, slash.start, slash.end, true),
      buildToken(unitToken.original, [unitToken], input)
    ],
    nextIndex: index + 3
  };
}

function appendDoseUnitLookahead(tokens: LexToken[], surfaces: SurfaceToken[], index: number, input: string): void {
  const limit = Math.min(surfaces.length, index + ADJACENT_DOSE_UNIT_TOKEN_LIMIT);
  for (let cursor = index; cursor < limit; cursor++) {
    const surface = surfaces[cursor];
    if (!isSurfaceText(surface)) break;
    pushTextToken(tokens, surface, input);
  }
}

function localeTokensForScratchSpan(tokens: LexToken[], input: string, locale: string): LexToken[] {
  const start = tokens[0].sourceStart;
  const source = input.slice(start, tokens[tokens.length - 1].sourceEnd);
  for (const token of tokens) {
    token.sourceStart -= start;
    token.sourceEnd -= start;
  }
  return applyLocaleLexicon(tokens, source, locale);
}

/** Retain the selected adjacent lexemes when the unit does not start here.
 * A detached fraction or range can need those same lexical daughters. */
function adjacentDoseLexemes(
  surfaces: SurfaceToken[], index: number, input: string, locale: string, options?: ParseOptions
): true | LexToken[] | undefined {
  const first = surfaces[index];
  if (!isSurfaceText(first)) return undefined;
  if (normalizeClinicalDoseUnit(first.original, options)) return true;
  const tokens: LexToken[] = [];
  appendDoseUnitLookahead(tokens, surfaces, index, input);
  if (directDoseUnitAfter({ tokens, options }, 0)) return true;
  const localized = localeTokensForScratchSpan(tokens, input, locale);
  return directDoseUnitAfter({ tokens: localized, options }, 0) ? true : localized;
}

function hasAdjacentDoseUnit(
  surfaces: SurfaceToken[], index: number, input: string, locale: string, options?: ParseOptions
): boolean {
  return adjacentDoseLexemes(surfaces, index, input, locale, options) === true;
}

function slashOperandDoseEvidence(
  tokens: LexToken[] | undefined, surfaces: SurfaceToken[], index: number,
  input: string, locale: string, options?: ParseOptions
): true | LexToken[] | undefined {
  const kind = tokens?.[0]?.kind;
  if (!tokens || kind !== LexKind.Number && kind !== LexKind.NumberRange) return undefined;
  if (directDoseUnitAfter({ tokens, options }, 1)) return true;
  const adjacent = adjacentDoseLexemes(surfaces, index, input, locale, options);
  if (kind !== LexKind.NumberRange || !adjacent || adjacent === true) return adjacent;
  const following = surfaces[index];
  const selected = adjacent[0];
  const mixed = DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(selected?.canonical ?? selected?.lower ?? following.lower) ||
    STARTS_DECIMAL.test(following.original) &&
      (following.original.includes("/") || surfaces[index + 1]?.original.startsWith("/"));
  // A measured continuation licenses the boundary. Leave its constituents
  // for the same numeric completion that handles the fully spaced form.
  return mixed && hasSlashDoseRange(tokens, surfaces, index, input, locale, options) ? true : adjacent;
}

/** Expose the fraction, dash and endpoint within one compact mixed-number
 * range. The shared range construction owns those daughters once lexed. */
function compactMixedRangeParts(
  surface: SurfaceToken, numerator: string, tail: string, preceding: readonly LexToken[],
  surfaces: SurfaceToken[], index: number, input: string, locale: string, options?: ParseOptions
): { tokens: LexToken[]; nextIndex: number } | undefined {
  const whole = preceding[preceding.length - 1];
  if (!whole || !/^\d+$/u.test(numerator) || !numeralsSeparatedBySpace(whole, surface.start, input)) return undefined;
  const wholeValue = doseNumberValue(whole);
  if (wholeValue === undefined || !Number.isInteger(wholeValue) || wholeValue <= 0) return undefined;
  const match = /^(\d+)([-–—])(.+)$/u.exec(tail);
  if (!match) return undefined;
  const value = Number(numerator) / Number(match[1]);
  if (!(value > 0 && value < 1)) return undefined;
  const endpoint = splitNumericRangeEndpoint(match[3]);
  if (!isNumericText(endpoint[0])) return undefined;
  let nextIndex = index + 1;
  let upperFraction: LexToken[] | undefined;
  if (endpoint.length > 1) {
    if (!normalizeClinicalDoseUnit(endpoint[1], options)) return undefined;
  } else if (!hasAdjacentDoseUnit(surfaces, nextIndex, input, locale, options)) {
    const adjacent = surfaces[nextIndex];
    const upper = Number(endpoint[0]);
    if (!Number.isInteger(upper) || upper <= 0 || !isSurfaceText(adjacent) ||
        !adjacent.original.includes("/") || surface.end >= adjacent.start ||
        !/^\s+$/u.test(input.slice(surface.end, adjacent.start))) return undefined;
    upperFraction = [];
    pushTextToken(upperFraction, adjacent, input);
    if (!upperFraction[0]?.fractionNumeral ||
        !(upperFraction.length === 1 ? hasAdjacentDoseUnit(surfaces, nextIndex + 1, input, locale, options) :
          directDoseUnitAfter({ tokens: upperFraction, options }, 1))) return undefined;
    nextIndex += 1;
  }

  const dashStart = surface.start + numerator.length + 1 + match[1].length;
  const fraction = buildToken(String(value), [surface], input, surface.start, dashStart, true);
  fraction.fractionNumeral = true;
  const tokens = [fraction, buildToken(match[2], [surface], input, dashStart, dashStart + 1, true)];
  pushSplitParts(tokens, { ...surface, original: match[3], lower: match[3].toLowerCase(), start: dashStart + 1 },
    endpoint, input);
  if (upperFraction) tokens.push(...upperFraction);
  return { tokens, nextIndex };
}

function clockSuffixLimit(locale: string): number {
  const pack = getMedicationLexerLocalePack(locale) ?? getMedicationLexerLocalePack("en");
  let limit = 1;
  for (const suffix of pack?.clockSuffixSequences ?? []) if (suffix.length > limit) limit = suffix.length;
  return limit;
}

/** Read the registered clock suffix without consuming its adjacent surfaces. */
function clockWithFollowingSuffix(
  token: LexToken | undefined, operandStart: number,
  surfaces: readonly SurfaceToken[], start: number, input: string, locale: string,
  suffixLimit?: number
): ReturnType<typeof parseClockToken> {
  if (!token || !isSurfaceText(surfaces[start])) return undefined;
  const following: LexToken[] = [];
  const lookahead = suffixLimit ?? clockSuffixLimit(locale);
  for (let index = start; index < surfaces.length && index < start + lookahead; index++) {
    const surface = surfaces[index];
    // An intermediate meridiem can touch the slash leading to the next clock.
    const divider = surface.original.indexOf("/");
    if (divider === 0) break;
    following.push(divider < 0 ? buildToken(surface.original, [surface], input) :
      buildToken(surface.original.slice(0, divider), [surface], input, surface.start, surface.start + divider, true));
    if (divider >= 0) break;
  }
  let clock = parseClockAt([token, ...following], 0);
  if (!clock || clock.tokens.length === 1) {
    // Only the bounded operand is local. The suffix surfaces already
    // refer to the complete source supplied to the registered provider.
    const head = slashOperandSourceOffset(token, operandStart);
    const localized = applyLocaleLexicon([head, ...following], input, locale, undefined, true);
    clock = parseClockAt(localized, 0);
  }
  return clock && clock.tokens.length > 1 ? clock : undefined;
}

function clockEndsAtRegisteredSuffix(
  preceding: readonly LexToken[], surfaces: readonly SurfaceToken[], divider: number,
  tail: LexToken, input: string, locale: string
): boolean {
  const pack = getMedicationLexerLocalePack(locale) ?? getMedicationLexerLocalePack("en");
  for (const words of pack?.clockSuffixSequences ?? []) {
    const start = divider - words.length;
    if (!words.length || start < 0 || !words.every((word, i) => !i || word === surfaces[start + i].lower))
      continue;
    if (surfaces[start].lower !== words[0]) {
      // The hour and first suffix word may share a surface. Require the
      // provider to recognize the entire bounded operand up to the divider.
      const first = preceding.length - words.length;
      const joined = preceding[first];
      if (joined?.kind !== LexKind.Word || joined.sourceStart !== surfaces[start].start ||
          !joined.lower.endsWith(words[0])) continue;
      const localized = applyLocaleLexicon(preceding.slice(first), input, locale, undefined, true);
      const clock = parseClockAt(localized, 0);
      if (clock && clock.tokens.length === localized.length &&
          clock.tokens[0].sourceStart === joined.sourceStart &&
          clock.tokens[clock.tokens.length - 1].sourceEnd === tail.sourceEnd) return true;
      continue;
    }
    const head = preceding[preceding.length - words.length - 1];
    if (!head || head.surfaceIndices[head.surfaceIndices.length - 1] + 1 !== start ||
        head.kind !== LexKind.Number && head.kind !== LexKind.TimeLike && head.kind !== LexKind.Word) continue;
    const clock = clockWithFollowingSuffix(head, 0, surfaces, start, input, locale, words.length);
    if (clock && clock.tokens[clock.tokens.length - 1].sourceEnd === tail.sourceEnd) return true;
  }
  return false;
}

/** The locale can expose a complete dose inside the operand or a numeric
 * or fraction head whose unit starts at the next surface boundary. */
function localizedSlashDose(
  tokens: LexToken[] | undefined, start: number, surfaces: SurfaceToken[], unitIndex: number,
  input: string, locale: string, options?: ParseOptions
): LexToken[] | undefined {
  if (!tokens?.length) return undefined;
  if (tokens.length === 1) {
    const head = tokens[0];
    if ((head.kind === LexKind.Number || DOSE_FRACTION_WORDS.has(head.canonical ?? head.lower)) &&
        hasAdjacentDoseUnit(surfaces, unitIndex, input, locale, options)) return tokens;
    // Expose the original digit surfaces when the provider needs a
    // boundary before it can select their numeric meanings.
    const range = head.kind === LexKind.Word ? DECIMAL_RANGE.exec(head.original) : undefined;
    if (!range) return undefined;
    const surface: SurfaceToken = { original: head.original, lower: head.lower, kind: SurfaceTokenKind.Text,
      index: head.surfaceIndices[0], start: head.sourceStart + start, end: head.sourceEnd + start };
    const prefix: LexToken[] = [];
    pushSplitParts(prefix, surface, range.slice(1), input);
    return hasSlashDoseRange(prefix, surfaces, unitIndex, input, locale, options)
      ? slashOperandSourceOffsets(prefix, -start) : undefined;
  }
  // A provider can expose the range as separate numeric daughters. Reuse the
  // measured-range owner for its unit and any fractional upper continuation.
  const range = doseRangeNumberAt(tokens, 0, tokens.length);
  if (range?.numericIndex === tokens.length - 1 && hasSlashDoseRange(
    slashOperandSourceOffsets(tokens, start), surfaces, unitIndex, input, locale, options
  )) return tokens;
  const amount = medicationAmountAt({ tokens, options }, 0);
  return amount?.unit && amount.end === tokens.length ? tokens : undefined;
}

function slashOperandSourceOffset(token: LexToken, start: number): LexToken {
  return { ...token, sourceStart: token.sourceStart + start, sourceEnd: token.sourceEnd + start };
}

function slashOperandSourceOffsets(tokens: LexToken[], start: number): LexToken[] {
  return tokens.map(token => slashOperandSourceOffset(token, start));
}

/** Use the ordinary lexical amount owner to distinguish a detached range
 * from another clock operand. Only the already exposed prefix is emitted. */
function hasSlashDoseRange(
  prefix: LexToken[], surfaces: SurfaceToken[], index: number,
  input: string, locale: string, options?: ParseOptions
): boolean {
  // The scratch lexer rebases offsets in place.
  const window = prefix.map(token => ({ ...token }));
  // The range connector and both numeric daughters can extend the usual
  // unit window, for example "and a half to two and a half tablets".
  const limit = Math.min(surfaces.length, index + 8 + ADJACENT_DOSE_UNIT_TOKEN_LIMIT);
  for (let cursor = index; cursor < limit;) {
    const surface = surfaces[cursor];
    if (!isSurfaceText(surface)) break;
    const separated = STARTS_DECIMAL.test(surface.original)
      ? separatedFractionSurfaces(surface, surfaces, cursor + 1) : undefined;
    if (separated && separated.nextIndex <= limit) {
      const parts = buildFractionTokens(separated.numerator, separated.divider, separated.denominator, input, options);
      if (parts?.[0]?.fractionNumeral) {
        window.push(...parts);
        cursor = separated.nextIndex;
        continue;
      }
    }
    pushTextToken(window, surface, input);
    cursor++;
  }
  const source = input.slice(window[0].sourceStart, window[window.length - 1].sourceEnd);
  const tokens = completeNumericLexemes(localeTokensForScratchSpan(window, input, locale), source, options,
    prefix[0]?.kind === LexKind.NumberRange);
  return Boolean(medicationAmountAt({ tokens, options }, 0)?.range);
}

/** A detached connector can also be exposed by the selected lexer pack. */
function slashFractionRangeFollows(
  fraction: LexToken[], whole: LexToken | undefined, surfaces: SurfaceToken[], index: number,
  input: string, locale: string, options?: ParseOptions
): boolean {
  const surface = surfaces[index];
  if (fraction.length !== 1 || !isSurfaceText(surface)) return false;
  if (!RANGE_CONNECTORS.has(surface.lower)) {
    const connector = boundedLocaleToken(buildToken(surface.original, [surface], input), input, locale);
    if (!connector || !RANGE_CONNECTORS.has(connector.canonical ?? connector.lower)) return false;
  }
  return hasSlashDoseRange(whole ? [whole, ...fraction] : fraction, surfaces, index, input, locale, options);
}

/** A clock's final slash operand can itself be a fraction. Let the existing
 * compact and locale readers expose it, then require a measured amount. */
function numericSlashFractionDose(
  surface: SurfaceToken, tokens: LexToken[], surfaces: SurfaceToken[], unitIndex: number,
  input: string, locale: string, options?: ParseOptions, whole?: LexToken
): LexToken[] | undefined {
  const divider = surface.original.indexOf("/");
  if (divider < 1) return undefined;
  if (surface.original.indexOf("/", divider + 1) >= 0) {
    // A later slash may belong to the complete registered unit suffix.
    // Keep the existing fraction reader and refuse a partial unit/clock tail.
    const endpoint = splitNumericRangeEndpoint(surface.original.slice(divider + 1));
    if (endpoint.length !== 2) return undefined;
    const unitStart = surface.start + divider + 1 + endpoint[0].length;
    const unit = buildToken(endpoint[1], [surface], input, unitStart, surface.end, true);
    if (directDoseUnitAfter({ tokens: [unit], options }, 0)?.end !== 1) return undefined;
    const original = surface.original.slice(0, unitStart - surface.start);
    const fraction: LexToken[] = [];
    pushTextToken(fraction, { ...surface, original, lower: original.toLowerCase(), end: unitStart }, input);
    if (fraction.length !== 1 || !fraction[0].fractionNumeral) return undefined;
    fraction.push(unit);
    return fraction;
  }
  const rawFraction = tokens[0]?.fractionNumeral;
  const fraction = rawFraction ? tokens : boundedLocaleTokens(buildToken(surface.original, [surface], input), input, locale);
  const number = fraction[0];
  if (!rawFraction && (number?.kind !== LexKind.Number || number.value === undefined || number.value <= 0 ||
      number.value >= 1 || number.sourceStart > divider || number.sourceEnd <= divider)) return undefined;
  const hasUnit = fraction.length === 1 ? hasAdjacentDoseUnit(surfaces, unitIndex, input, locale, options)
    : medicationAmountAt({ tokens: fraction, options }, 0)?.end === fraction.length;
  const sourceTokens = rawFraction ? tokens : slashOperandSourceOffsets(fraction, surface.start);
  if (hasUnit || slashFractionRangeFollows(sourceTokens, whole, surfaces, unitIndex, input, locale, options))
    return sourceTokens;
  return undefined;
}

function separatedSlashFractionDose(
  left: SurfaceToken, surfaces: SurfaceToken[], index: number, input: string, locale: string, options?: ParseOptions,
  whole?: LexToken
): { tokens: LexToken[]; nextIndex: number } | undefined {
  const parts = separatedFractionSurfaces(left, surfaces, index);
  if (!parts) return undefined;
  const { numerator, divider, denominator, nextIndex } = parts;
  if (!ALL_DECIMAL.test(numerator.original) || !STARTS_DECIMAL.test(denominator.original)) return undefined;

  const raw = buildFractionTokens(numerator, divider, denominator, input, options);
  if (raw?.[0]?.fractionNumeral) {
    const hasUnit = raw.length === 1 ? hasAdjacentDoseUnit(surfaces, nextIndex, input, locale, options)
      : directDoseUnitAfter({ tokens: raw, options }, 1)?.end === raw.length;
    if (hasUnit || slashFractionRangeFollows(raw, whole, surfaces, nextIndex, input, locale, options))
      return { tokens: raw, nextIndex };
  }

  // The provider can need the adjacent unit to resolve its numeral daughters.
  // Read the same bounded unit window and emit only the fraction and any suffix
  // inside the denominator surface. Detached unit surfaces stay in the lexer.
  const window = [numerator, divider, denominator].map(surface => buildToken(surface.original, [surface], input));
  appendDoseUnitLookahead(window, surfaces, nextIndex, input);
  const start = numerator.start;
  const localized = localeTokensForScratchSpan(window, input, locale);
  const fraction = localized[0];
  if (fraction?.kind !== LexKind.Number || fraction.value === undefined || fraction.value <= 0 || fraction.value >= 1 ||
      fraction.sourceStart + start > divider.start || fraction.sourceEnd + start <= divider.end ||
      fraction.sourceEnd + start > denominator.end || !medicationAmountAt({ tokens: localized, options }, 0)?.unit) return undefined;
  const tokens = slashOperandSourceOffsets([fraction], start);
  const end = tokens[0].sourceEnd;
  if (end < denominator.end) tokens.push(buildToken(input.slice(end, denominator.end), [denominator], input, end, denominator.end, true));
  return { tokens, nextIndex };
}

/** Admit the continued quantity at the clock boundary. The numeric owners
 * still combine the original daughters during ordinary clause parsing. */
function continuedSlashDose(
  head: LexToken[] | undefined, start: number, surfaces: SurfaceToken[], index: number,
  input: string, locale: string, options?: ParseOptions, adjacent?: LexToken[]
): { tokens: LexToken[]; nextIndex: number } | undefined {
  if (head?.length !== 1) return undefined;
  const value = doseNumberValue(head[0]);
  const key = head[0].canonical ?? head[0].lower;
  const paired = RANGE_HEAD_CONNECTORS.has(key);
  const following = surfaces[index];
  if (!isSurfaceText(following) || value === undefined && !paired && !DOSE_FRACTION_WORDS.has(key)) return undefined;
  const [whole] = slashOperandSourceOffsets(head, start);
  if (!numeralsSeparatedBySpace(whole, following.start, input)) return undefined;
  const detached = { tokens: [whole], nextIndex: index };
  if (paired) return hasSlashDoseRange([whole], surfaces, index, input, locale, options) ? detached : undefined;

  if (!STARTS_DECIMAL.test(following.original)) {
    const next = buildToken(following.original, [following], input);
    const canContinue = (key: string) =>
      DOSE_FRACTION_DENOMINATOR_WORDS.has(key) || DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(key) || RANGE_CONNECTORS.has(key);
    if (!canContinue(next.lower)) {
      const selected = adjacent ? adjacent[0] : boundedLocaleToken(next, input, locale);
      const key = selected?.canonical ?? selected?.lower;
      if (!key || !canContinue(key)) return undefined;
      next.canonical = key;
    }
    if (RANGE_CONNECTORS.has(next.canonical ?? next.lower)) {
      return hasSlashDoseRange([whole], surfaces, index, input, locale, options) ? detached : undefined;
    }
    if (value === undefined || value <= 0 || !Number.isInteger(value)) return undefined;
    const window = [{ ...whole }, next];
    appendDoseUnitLookahead(window, surfaces, index + 1, input);
    const tokens = localeTokensForScratchSpan(window, input, locale);
    const context = { tokens, options };
    const number = plainClinicalNumberAt(context, 0);
    if (!number?.fractional) return undefined;
    if (directDoseUnitAfter(context, number.numericIndex + 1)) return detached;
    const connector = tokens[number.numericIndex + 1];
    return connector && RANGE_CONNECTORS.has(connector.canonical ?? connector.lower) &&
      hasSlashDoseRange([whole], surfaces, index, input, locale, options) ? detached : undefined;
  }

  if (value === undefined || value <= 0 || !Number.isInteger(value)) return undefined;
  const separated = separatedSlashFractionDose(following, surfaces, index + 1, input, locale, options, whole);
  if (separated?.tokens[0]?.fractionNumeral) return { tokens: [whole, ...separated.tokens], nextIndex: separated.nextIndex };
  const slash = following.original.indexOf("/");
  if (slash < 1) return undefined;
  const tail = following.original.slice(slash + 1);
  if (/[-–—]/u.test(tail)) {
    const range = compactMixedRangeParts(following, following.original.slice(0, slash), tail, [whole],
      surfaces, index, input, locale, options);
    if (range) return { tokens: [whole, ...range.tokens], nextIndex: range.nextIndex };
  }
  const parts: LexToken[] = [];
  pushTextToken(parts, following, input);
  const tokens = numericSlashFractionDose(following, parts, surfaces, index + 1, input, locale, options, whole);
  return tokens?.[0]?.fractionNumeral ? { tokens: [whole, ...tokens], nextIndex: index + 1 } : undefined;
}

function tryNumericSlashToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string,
  preceding: readonly LexToken[],
  locale: string,
  precedingSuffix: ReturnType<typeof parseClockToken>,
  options?: ParseOptions
): { tokens: LexToken[]; nextIndex: number; followingSuffix?: ReturnType<typeof parseClockToken> } | undefined {
  const left = surfaces[index];
  const slash = surfaces[index + 1];

  if (isSurfaceText(left) && left.original.includes("/")) {
    const parts = left.original.split("/");
    if (parts.length > 2) {
      const first = { ...left, original: parts[0], lower: parts[0].toLowerCase(), end: left.start + parts[0].length };
      const clock = clockOperandBeforeNumericFold(first, preceding, input, locale);
      if (clock) {
        // A licensed clock owns this divider before a complete attached dose;
        // the later slash remains part of that dose's registered unit.
        const original = left.original.slice(parts[0].length + 1);
        const dose = { ...left, original, lower: original.toLowerCase(), start: first.end + 1 };
        const amount = tryNumericRangeToken([dose], 0, input, [], locale, options)?.tokens ?? [];
        if (!amount.length) pushSplitParts(amount, dose, splitNumericRangeEndpoint(original), input);
        if (amount.length === 2 && directDoseUnitAfter({ tokens: amount, options }, 1)?.end === amount.length) {
          return { tokens: [{ ...clock, kind: LexKind.TimeLike },
            buildToken("/", [left], input, first.end, first.end + 1, true), ...amount], nextIndex: index + 1 };
        }
      } else if (isNumericText(parts[0])) {
        const fraction = numericSlashFractionDose(left, [], surfaces, index + 1, input, locale, options);
        if (fraction) return { tokens: fraction, nextIndex: index + 1 };
      }
    }
    if (parts.length === 2 && parts[1] && /[-–—]/u.test(parts[1])) {
      const range = compactMixedRangeParts(left, parts[0], parts[1], preceding, surfaces, index, input, locale, options);
      if (range) return range;
    }
    const tokens: LexToken[] = [];
    let start = left.start;
    let explicitClockCount = 0;
    let onlyExplicitClocks = true;
    let leadingClockIndex: number | undefined;
    let followingSuffix: ReturnType<typeof parseClockToken>;
    let followingFraction: LexToken[] | undefined;
    let nextIndex = index + 1;
    // A surface boundary may fall on either side of the slash. The preceding
    // clock and the next complete clock still license the same local list.
    if (!parts[0]) {
      const separator = buildToken("/", [left], input, start, start + 1, true);
      if (!hasClockListContext(preceding, input, locale, separator)) {
        const tail = preceding[preceding.length - 1];
        if (!tail || tail.sourceEnd > start || !/^\s*$/u.test(input.slice(tail.sourceEnd, start))) return undefined;
        // A previous operand may have proved this entire suffix already.
        // Otherwise probe only a declared suffix ending just before the slash.
        const proved = precedingSuffix?.tokens[precedingSuffix.tokens.length - 1];
        if (proved?.sourceEnd !== tail.sourceEnd &&
            !clockEndsAtRegisteredSuffix(preceding, surfaces, index, tail, input, locale)) return undefined;
      }
      tokens.push(separator);
      start++;
    }
    const trailingNumerator = parts.length > 2 && !parts[parts.length - 1] && ALL_DECIMAL.test(parts[parts.length - 2]);
    if (!parts[parts.length - 1] && !trailingNumerator) {
      const following = surfaces[index + 1];
      if (!isSurfaceText(following)) return undefined;
      if (parts.length === 2 && parts[0]) {
        const fraction = separatedFractionSurfaces(left, surfaces, index + 1);
        if (fraction) {
          const tokens = buildFractionTokens(fraction.numerator, fraction.divider, fraction.denominator, input, options);
          if (tokens && !clockOperandBeforeNumericFold(fraction.numerator, preceding, input, locale))
            return { tokens, nextIndex: fraction.nextIndex };
        }
      }
      const first = following.original.split("/")[0];
      const token = buildToken(first, [following], input, following.start, following.start + first.length, true);
      // A following quantity licenses the same dose separator as a spaced slash.
      // Inspect its ordinary compact expansion without consuming that operand.
      const range = tryNumericRangeToken(surfaces, index + 1, input, [], locale, options);
      const amountTokens: LexToken[] = range?.tokens ?? [];
      const amountEnd = range?.nextIndex ?? index + 2;
      if (!range) pushTextToken(amountTokens, following, input);
      const adjacent = slashOperandDoseEvidence(amountTokens, surfaces, amountEnd, input, locale, options);
      const quantity = adjacent === true;
      const rawClock = quantity ? undefined : parseClockToken(token);
      const separated = quantity || rawClock ? undefined
        : separatedSlashFractionDose(following, surfaces, index + 2, input, locale, options);
      const localized = quantity || rawClock || separated ? undefined : boundedLocaleTokens(token, input, locale);
      const localizedDose = localizedSlashDose(localized, token.sourceStart, surfaces, amountEnd, input, locale, options);
      const continued = localizedDose ? undefined : continuedSlashDose(localized, token.sourceStart, surfaces,
        index + 2, input, locale, options, adjacent === true ? undefined : adjacent);
      if (separated) {
        followingFraction = separated.tokens;
        nextIndex = separated.nextIndex;
      } else if (continued) {
        followingFraction = continued.tokens;
        nextIndex = continued.nextIndex;
      } else if (!quantity && !localizedDose && !rawClock) {
        followingFraction = numericSlashFractionDose(following, amountTokens, surfaces, index + 2, input, locale, options);
        if (followingFraction) nextIndex = index + 2;
      }
      const isDose = quantity || localizedDose || followingFraction;
      const clockToken = isDose ? undefined : rawClock ? token : localized?.[0];
      const attached = !isDose && localized && localized.length > 1 ? parseClockAt(localized, 0) : undefined;
      let clock = attached && attached.tokens.length === localized?.length
        ? attached : rawClock ?? parseClockToken(clockToken);
      if (!isDose && !clock) {
        followingSuffix = clockWithFollowingSuffix(clockToken, token.sourceStart, surfaces, index + 2, input, locale);
        clock = followingSuffix;
      }
      if (!isDose && !clock) return undefined;
      if (clock) explicitClockCount++;
      else onlyExplicitClocks = false;
    }
    for (let operand = parts[0] ? 0 : 1; operand < parts.length; operand++) {
      const part = parts[operand];
      if (!part && operand === parts.length - 1) break;
      const endsWithDivider = trailingNumerator && operand === parts.length - 2;
      if ((endsWithDivider || operand === parts.length - 1 && slash?.original.startsWith("/")) &&
          (explicitClockCount > 0 || !parts[0]) && ALL_DECIMAL.test(part)) {
        const original = endsWithDivider ? part + "/" : part;
        const numerator = { ...left, original, lower: original, start, end: start + original.length };
        const fraction = separatedSlashFractionDose(numerator, surfaces, index + 1, input, locale, options);
        if (fraction) {
          tokens.push(...fraction.tokens);
          nextIndex = fraction.nextIndex;
          onlyExplicitClocks = false;
          break;
        }
      }
      if (operand < parts.length - 1 && parts[operand + 1] && (explicitClockCount > 0 || !parts[0]) && ALL_DECIMAL.test(part)) {
        const original = left.original.slice(start - left.start);
        const surface = { ...left, original, lower: original.toLowerCase(), start };
        const amountTokens: LexToken[] = [];
        pushTextToken(amountTokens, surface, input);
        const fraction = numericSlashFractionDose(surface, amountTokens, surfaces, index + 1, input, locale, options);
        if (fraction) {
          tokens.push(...fraction);
          onlyExplicitClocks = false;
          break;
        }
      }
      const token = buildToken(part, [left], input, start, start + part.length, true);
      // Rebase locale-produced dose daughters before emitting them.
      let amountTokens: LexToken[] | undefined;
      if (operand === parts.length - 1) {
        // A joined slash can expose a complete compact dose range, just as a
        // spaced slash does. The registered unit below still licenses it.
        const surface = { ...left, original: part, lower: part.toLowerCase(), start, end: start + part.length };
        const range = COMPACT_NUMERIC_RANGE.exec(part);
        if (range) {
          const [, low, dash, upper] = range;
          amountTokens = numericRangeTokens(low, dash, compactRangeUpperSurface(surface, upper), [surface], input);
        }
        if (!amountTokens) {
          amountTokens = [];
          pushTextToken(amountTokens, surface, input);
        }
      }
      const adjacent = slashOperandDoseEvidence(amountTokens, surfaces, index + 1, input, locale, options);
      let quantity = adjacent === true ? amountTokens : undefined;
      // A selected numeric daughter can continue into the existing measured
      // range before an otherwise ambiguous decimal is admitted as a clock.
      const numericContinuation = !quantity && amountTokens?.[0]?.kind === LexKind.Number
        ? continuedSlashDose(amountTokens, 0, surfaces, index + 1, input, locale, options,
          adjacent === true ? undefined : adjacent) : undefined;
      if (numericContinuation) {
        quantity = numericContinuation.tokens;
        nextIndex = numericContinuation.nextIndex;
      }
      const rawClock = quantity ? undefined : parseClockToken(token);
      const localized = quantity || rawClock ? undefined : boundedLocaleTokens(token, input, locale);
      const localizedDose = operand === parts.length - 1
        ? localizedSlashDose(localized, start, surfaces, index + 1, input, locale, options) : undefined;
      if (localizedDose) quantity = slashOperandSourceOffsets(localizedDose, start);
      else if (!quantity && operand === parts.length - 1) {
        const continued = continuedSlashDose(localized, start, surfaces, index + 1, input, locale, options,
          adjacent === true ? undefined : adjacent);
        if (continued) {
          quantity = continued.tokens;
          nextIndex = continued.nextIndex;
        }
      }
      const clockToken = quantity ? undefined : rawClock ? token : localized?.[0];
      // A single surface may already contain the complete suffix. Admit
      // that reading only if it exhausts the operand and no dose owns it.
      const attached = !quantity && localized && localized.length > 1 ? parseClockAt(localized, 0) : undefined;
      let adjacentMeridiem = Boolean(attached && attached.tokens.length === localized?.length);
      let clock = adjacentMeridiem ? attached : rawClock ?? parseClockToken(clockToken);
      if (!quantity && !clock) {
        // A slash may touch the meridiem of the preceding clock or the hour
        // of the following one. Read those existing neighbors without folding
        // either pair or taking a measured dose's unit.
        // The previous operand can already have proved a registered suffix
        // ending at this divider. Keep the source spelling for the full pass.
        const suffix = precedingSuffix?.tokens[precedingSuffix.tokens.length - 1];
        const prior = preceding[preceding.length - 1];
        let precedingClock = operand === 0
          ? suffix && suffix.sourceStart === token.sourceStart && suffix.sourceEnd === token.sourceEnd
            ? precedingSuffix : parseClockToken(prior, clockToken)
          : undefined;
        let headIndex = preceding.length - 1;
        if (!precedingClock && operand === 0 && prior) {
          // The last suffix word touches the divider. Bound the search for
          // its clock head by the same inventory as the forward probe.
          const limit = clockSuffixLimit(locale);
          const first = Math.max(0, preceding.length - limit);
          while (headIndex > first && preceding[headIndex].kind !== LexKind.Number &&
              preceding[headIndex].kind !== LexKind.TimeLike) headIndex--;
          const head = preceding[headIndex];
          if (head.kind === LexKind.Number || head.kind === LexKind.TimeLike) {
            const start = head.surfaceIndices[head.surfaceIndices.length - 1] + 1;
            const joined = start <= index && index - start < limit
              ? clockWithFollowingSuffix(head, 0, surfaces, start, input, locale, limit) : undefined;
            if (joined && joined.tokens[joined.tokens.length - 1].sourceEnd === token.sourceEnd)
              precedingClock = joined;
          }
        }
        if (precedingClock && precedingClock.tokens.length > 1) {
          clock = precedingClock;
          leadingClockIndex = headIndex;
          adjacentMeridiem = true;
        } else if (operand === parts.length - 1) {
          followingSuffix = clockWithFollowingSuffix(clockToken, token.sourceStart, surfaces, index + 1, input, locale);
          if (followingSuffix) {
            clock = followingSuffix;
            adjacentMeridiem = true;
          }
        }
      }
      if (!quantity && !clock) return undefined;
      if (clock) explicitClockCount++;
      else onlyExplicitClocks = false;
      if (quantity) tokens.push(...quantity);
      // The provider may only recognize the original word. Keep its isolated
      // clock reading when promoting the token, but leave a suffix-dependent
      // operand in its original category for the complete locale pass.
      else if (adjacentMeridiem) tokens.push(token);
      else if (!rawClock && clockToken?.canonical)
        tokens.push({ ...token, kind: LexKind.TimeLike, canonical: clockToken.canonical });
      else tokens.push({ ...token, kind: LexKind.TimeLike });
      start += part.length;
      if (operand < parts.length - 1) {
        tokens.push(buildToken("/", [left], input, start, start + 1, true));
        start++;
      }
    }
    // The shared clock reader admits complete spellings, including dotted
    // times. The measured-dose checks have priority over clock admission.
    if (parts[0] && !(onlyExplicitClocks && explicitClockCount >= 2) &&
        !hasClockListContext(preceding, input, locale) &&
        !(leadingClockIndex !== undefined && hasClockListContext(preceding, input, locale, undefined, true, leadingClockIndex)))
      return undefined;
    if (followingFraction) tokens.push(...followingFraction);
    return { tokens, nextIndex, followingSuffix };
  }

  if (isSurfaceText(left) && slash?.original.startsWith("/")) {
    const clock = clockOperandBeforeNumericFold(left, preceding, input, locale);
    if (clock) return { tokens: [{ ...clock, kind: LexKind.TimeLike }], nextIndex: index + 1 };
  }

  if (!isSurfaceText(left)) return undefined;
  const fraction = separatedFractionSurfaces(left, surfaces, index + 1);
  if (!fraction) return undefined;
  const tokens = buildFractionTokens(fraction.numerator, fraction.divider, fraction.denominator, input, options);
  return tokens ? { tokens, nextIndex: fraction.nextIndex } : undefined;
}

function tryTimeLikeToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string
): { token: LexToken; nextIndex: number } | undefined {
  const hour = surfaces[index];
  const separator = surfaces[index + 1];
  const minute = surfaces[index + 2];

  if (
    !isSurfaceText(hour) ||
    !separator ||
    (separator.original !== ":" && separator.original !== ".") ||
    !isSurfaceText(minute) ||
    separator.start !== hour.end ||
    separator.end !== minute.start ||
    !/^\d{1,2}$/.test(hour.lower) ||
    !/^\d{2}$/.test(minute.lower)
  ) {
    return undefined;
  }

  return {
    token: buildToken(`${hour.original}${separator.original}${minute.original}`, [hour, separator, minute], input, undefined, undefined, true),
    nextIndex: index + 3
  };
}

function isListedEventWord(word: string): boolean {
  const timing = EVENT_TIMING_TOKENS[word];
  return !!timing && timing !== EventTiming.Immediate;
}

function pushTextToken(output: LexToken[], surface: SurfaceToken, input: string): void {
  const {original,lower,start}=surface;
  let at=0,tagTail=false;
  // Advance within the original surface; never construct/reinterpret the
  // entire remaining compound once for every listed position.
  while(at<original.length) {
    if(original[at]==="/" && original.length-at>1 &&
       !fixedLexicalHardSegmentBoundaryTokens.some(key=>key.length===lower.length-at&&lower.startsWith(key,at))){
      const slash=buildToken("/",[surface],input,start+at,start+at+1,true);
      if(tagTail)slash.compactEventCoordination=true;
      output.push(slash);at++;tagTail=false;continue;
    }
    const split=lower.indexOf("/",at);
    if(split<=at||!isListedEventWord(lower.slice(at,split)))break;
    const next=lower.indexOf("/",split+1);
    if(!isListedEventWord(lower.slice(split+1,next<0?lower.length:next)))break;
    const head=buildToken(original.slice(at,split),[surface],input,start+at,start+split,true);
    head.compactEventCoordination=true;output.push(head,buildToken("/",[surface],input,start+split,start+split+1,true));
    at=split+1;tagTail=true;
  }
  const first=output.length;
  pushTextAtom(output,at?{...surface,original:original.slice(at),lower:lower.slice(at),start:start+at}:surface,input);
  if(tagTail&&output[first])output[first].compactEventCoordination=true;
}
function pushTextAtom(output:LexToken[],surface:SurfaceToken,input:string):void {
  const slashUnitMatch = surface.original.match(
    PER_SLASH_QUANTITY
  );
  if (slashUnitMatch) {
    const slashIndex = surface.original.indexOf("/");
    const valuePart = slashUnitMatch[1];
    const unitPart = slashUnitMatch[2];
    output.push(
      buildToken(valuePart, [surface], input, surface.start, surface.start + valuePart.length, true)
    );
    output.push(
      buildToken(
        "per",
        [surface],
        input,
        surface.start + slashIndex,
        surface.start + slashIndex + 1,
        true
      )
    );
    output.push(
      buildToken(
        unitPart,
        [surface],
        input,
        surface.end - unitPart.length,
        surface.end,
        true
      )
    );
    return;
  }

  const fractionMatch = surface.lower.match(
    /^([a-z]*)([0-9]+(?:\.[0-9]+)?)\/([0-9]+(?:\.[0-9]+)?)([a-z]*)$/i
  );
  if (fractionMatch) {
    const slashIndex = surface.original.indexOf("/");
    const left = {
      original: surface.original.slice(0, slashIndex),
      lower: surface.lower.slice(0, slashIndex),
      index: surface.index,
      kind: surface.kind,
      start: surface.start,
      end: surface.start + slashIndex
    };
    const slash = {
      original: "/",
      lower: "/",
      index: surface.index,
      kind: SurfaceTokenKind.Punctuation,
      start: surface.start + slashIndex,
      end: surface.start + slashIndex + 1
    };
    const right = {
      original: surface.original.slice(slashIndex + 1),
      lower: surface.lower.slice(slashIndex + 1),
      index: surface.index,
      kind: surface.kind,
      start: surface.start + slashIndex + 1,
      end: surface.end
    };
    const tokens = buildFractionTokens(left, slash, right, input);
    if (tokens) {
      output.push(...tokens);
      return;
    }
  }

  // A leading symbol belongs to an immediately preceding original numerical
  // factor. Standalone x4 after a regimen remains the existing count source.
  const previous=output[output.length-1],tail=previous?.kind===LexKind.Number&&surface.original.match(/^([x*×])(\d+(?:\.\d+)?)$/i);
  pushSplitParts(output,surface,tail?tail.slice(1):splitCompactToken(surface.original),input);
}

export { dottedDoseUnitAt } from "../hpsg/quantity-lexicon";

function numeralsSeparatedBySpace(previous: LexToken, start: number, input: string): boolean {
  return previous.sourceEnd < start && /^\s+$/u.test(input.slice(previous.sourceEnd, start));
}

/** The scalar or its range may supply the single written medication unit.
 * Inspect only the adjacent connector and the other numeric endpoint. */
function mixedDoseUnitFollows(
  tokens: readonly LexToken[], index: number, head: LexToken | undefined, input: string, options?: ParseOptions
): boolean {
  const context = { tokens, options };
  if (directDoseUnitAfter(context, index)) return true;
  const connector = tokens[index];
  if (!connector) return false;
  const key = connector.canonical ?? connector.lower;
  const paired = head && RANGE_HEAD_CONNECTORS.get(head.canonical ?? head.lower);
  if (paired ? key !== paired : !RANGE_CONNECTORS.has(key)) return false;
  const high = tokens[index + 1];
  const highValue = doseNumberValue(high);
  if (highValue === undefined) return false;
  const fraction = tokens[index + 2];
  const highIsMixed = fraction?.fractionNumeral && Number.isInteger(highValue) && highValue > 0 &&
    numeralsSeparatedBySpace(high, fraction.sourceStart, input);
  return Boolean(directDoseUnitAfter(context, index + (highIsMixed ? 3 : 2)));
}

function completeDoseLexeme(
  whole: LexToken, tokens: readonly LexToken[], start: number, end: number, input: string,
  value: number, comparator?: string
): LexToken {
  const range = whole.kind === LexKind.NumberRange;
  const sourceEnd = tokens[end].sourceEnd;
  const original = input.slice(whole.sourceStart, sourceEnd);
  const surfaceIndices = new Set(whole.surfaceIndices);
  for (let cursor = start; cursor <= end; cursor++) {
    for (const index of tokens[cursor].surfaceIndices) surfaceIndices.add(index);
  }
  return { ...whole, original, lower: original.toLowerCase(),
    canonical: range ? `${whole.low}-${value}` : (comparator ?? "") + value,
    kind: range || comparator ? whole.kind : LexKind.Number,
    value: range || comparator ? undefined : value, high: range ? value : whole.high,
    sourceEnd, sourceText: original, surfaceIndices: [...surfaceIndices], derived: true };
}

/** A zero denominator cannot yield two independent quantities. Protect
 * the complete nominal after locale normalization, including a registered
 * unit, without consuming a clock list or a slash-separated schedule. */
function invalidFractionEnd(tokens: LexToken[], start: number, options?: ParseOptions): number | undefined {
  let index = start;
  if (DOSE_COMPARATOR_SYMBOLS[tokens[index].lower]) index++;
  const first = tokens[index];
  if (!first || first.lower.indexOf("/") < 0 && !tokens[index + 1]?.lower.startsWith("/")) return;
  let text = first.lower;
  if (text.indexOf("/") < 0) text += tokens[++index].lower;
  if (text.endsWith("/") && tokens[index + 1]) text += tokens[++index].lower;
  // An already-completed fraction beside a slash belongs to a longer series.
  if (first.kind === LexKind.Number && first.sourceText?.includes("/") ||
      tokens[index].kind === LexKind.Number && tokens[index].sourceText?.includes("/")) return;
  const parts = text.match(/^([~≈<>≥≤]=?)?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\/(0+(?:\.0+)?)([a-zμµ]*)$/u);
  if (!parts || parts[1] && !DOSE_COMPARATOR_SYMBOLS[parts[1]] || tokens[index + 1]?.lower.startsWith("/")) return;
  if (parts[3]) return normalizeClinicalDoseUnit(parts[3], options) ? index + 1 : undefined;
  return directDoseUnitAfter({ tokens, options }, index + 1)?.end ?? index + 1;
}

/** Complete local numeric constituents and dotted unit continuations.
 * A unit abbreviation may continue into a licensed duration or Time phrase,
 * but its period remains a sentence boundary before independent advice. Locale
 * normalization has supplied the canonical unit/relation/numeric daughters. */
function completeNumericLexemes(tokens: LexToken[], input: string, options?: ParseOptions, hasCompactRange = false): LexToken[] {
  if (!hasCompactRange && !/[./]/u.test(input)) return tokens;
  const slash = input.includes("/");
  // All lexical reads refer to this original vector. A separate output
  // retains the rewritten predecessor without mutating unread/source slots.
  // The shared quantity index therefore remains valid after compaction too.
  const emitted:LexToken[]=[];
  const quantityContext={tokens,options};
  let output = 0;
  for (let cursor = 0; cursor < tokens.length; cursor += 1) {
    let token = tokens[cursor];
    const whole = emitted[output - 1];
    if (slash && (token.lower.includes("/") || tokens[cursor + 1]?.lower.startsWith("/") || DOSE_COMPARATOR_SYMBOLS[token.lower]) &&
        token.lower !== "/" && !whole?.lower.endsWith("/")) {
      const end = invalidFractionEnd(tokens, cursor, options);
      if (end !== undefined) {
        const sourceEnd = tokens[end - 1].sourceEnd, original = input.slice(token.sourceStart, sourceEnd);
        const indices = new Set(token.surfaceIndices);
        for (let i = cursor + 1; i < end; i++) for (const index of tokens[i].surfaceIndices) indices.add(index);
        cursor = end - 1;
        token = { kind: LexKind.Word, original, lower: original.toLowerCase(), sourceText: original,
          index: output, sourceStart: token.sourceStart, sourceEnd, surfaceIndices: [...indices],
          invalidFraction: true, derived: true };
      }
    }
    if (hasCompactRange && whole?.kind === LexKind.NumberRange && whole.high !== undefined &&
        DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(token.canonical ?? token.lower) &&
        numeralsSeparatedBySpace(whole, token.sourceStart, input)) {
      const upper = additiveDoseContinuationAt(tokens, cursor, tokens.length, whole.high, false);
      if (upper) {
        // Leave a written scale token for the range reader, which scales
        // both bounds. Only a measured dose licenses the compact extension.
        const scale = millionDoseNumberAt(tokens, upper.numericIndex, tokens.length, upper.value);
        const unitIndex = (scale?.numericIndex ?? upper.numericIndex) + 1;
        if (directDoseUnitAfter(quantityContext, unitIndex)) {
          emitted[output - 1] = completeDoseLexeme(whole, tokens, cursor, upper.numericIndex, input, upper.value);
          cursor = upper.numericIndex;
          continue;
        }
      }
    }
    if (token.fractionNumeral && token.value !== undefined && whole) {
      if (numeralsSeparatedBySpace(whole, token.sourceStart, input)) {
        const word = whole.canonical ?? whole.lower;
        const qualified = whole.kind === LexKind.Word
          ? doseComparatorNumberAt(emitted, output - 1, output, word) : undefined;
        const rangeUpper = whole.kind === LexKind.NumberRange ? whole.high : undefined;
        const cardinal = whole.kind === LexKind.Number ? whole.value : rangeUpper ??
          qualified?.value ?? (!INSTRUCTION_NOMINAL_ARTICLES.has(word) ? DOSE_NUMBER_WORDS.get(word) : undefined);
        if (cardinal !== undefined && Number.isInteger(cardinal) && cardinal > 0 &&
            !qualified?.rawUnit && (rangeUpper === undefined
              ? mixedDoseUnitFollows(tokens, cursor + 1, emitted[output - 2], input, options)
              : directDoseUnitAfter(quantityContext, cursor + 1))) {
          emitted[output - 1] = completeDoseLexeme(whole, tokens, cursor, cursor, input,
            cardinal + token.value, qualified?.comparator);
          continue;
        }
      }
    }
    const dot = tokens[cursor + 1];
    if (dot?.lower === "." && token.sourceEnd === dot.sourceStart) {
      const canonical = dottedDoseUnitAt(tokens, cursor);
      const lead = tokens[cursor + 2];
      const durationLead = lead && DURATION_LEAD_TOKENS.has(lead.canonical ?? lead.lower);
      // A dotted unit can precede a bounded interval with an explicit
      // relative anchor, just as it can precede a course duration.
      const boundedLead = canonical && lead && EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES.some(sequence =>
        sequence.length === 1 && sequence[0] === (lead.canonical ?? lead.lower));
      const durationIndex = durationLead || boundedLead ? cursor + 3 : cursor + 2;
      const duration = tokens[durationIndex];
      const durationUnit = tokens[durationIndex + 1];
      const relativeEnd = tokens[durationIndex + 2];
      const relativeKey = relativeEnd && (relativeEnd.canonical ?? relativeEnd.lower);
      const eventRelation = relativeKey && MEAL_RELATION_BY_TOKEN.get(relativeKey);
      const leadKey = lead && (lead.canonical ?? lead.lower);
      const timeStart = leadKey && (MEAL_RELATION_BY_TOKEN.has(leadKey) || CLOCK_LEAD_TOKENS.has(leadKey))
        ? cursor + 3 : cursor + 2;
      const clock = canonical && lead ? parseClockToken(tokens[timeStart], tokens[timeStart + 1]) : undefined;
      // An unmarked decimal quantity can begin the next dose; a clock needs
      // its lexical clock form, meridiem or explicit governor at this boundary.
      const clockContinuation = clock && (timeStart !== cursor + 2 ||
        lead?.kind !== LexKind.Number || clock.tokens.length > 1);
      const timeContinuation = canonical && lead && (eventTimingExpressionAt(tokens, cursor + 2) ||
        eventTimingExpressionAt(tokens, timeStart) || clockContinuation);
      // Division grammar consumes the separately offered dotted Unit; a later
      // count must not be recognized inside the lexical punctuation pass.
      if (canonical && (timeContinuation ||
          duration && (duration.kind === LexKind.Number || duration.kind === LexKind.NumberRange) &&
          durationUnit && INSTRUCTION_DURATION_UNITS.has(durationUnit.canonical ?? durationUnit.lower) &&
          !(relativeKey && RELATIVE_INTERVAL_TRAILING_RELATIONS.has(relativeKey)) &&
          (boundedLead ? eventRelation === "before" || eventRelation === "after" :
            durationLead || eventRelation !== "before" && eventRelation !== "after"))) {
        const original = input.slice(token.sourceStart, dot.sourceEnd);
        token = { ...token, original, lower: original.toLowerCase(), canonical,
          sourceEnd: dot.sourceEnd, sourceText: original,
          surfaceIndices: token.surfaceIndices.concat(dot.surfaceIndices), derived: true };
        cursor += 1;
      }
    }
    emitted[output]=token.index===output?token:{...token,index:output};
    output++;
  }
  return emitted;
}

/** Use the one selected input locale for both tokenization and original lexical readings. */
export function lexInput(input: string, options?: ParseOptions): LexToken[] {
  const inputOptions=options;
  const locale=resolvedMedicationSourceLocale(input,options);
  const surfaces=scanSurfaceTokens(input,declaredSurfaceTokenizer(locale));
  const output: LexToken[] = [];
  let parentheses: { surface: number; token: number }[] | undefined;
  type Pair=NonNullable<LexToken["parenthesis"]>;
  let enclosed: {pair:Pair;direct:boolean}[] | undefined;
  // Built only when adjacent delimiters actually hide a content edge.
  let nonParens: Uint32Array | undefined;
  function parensOnly(a:number,b:number){
    if(a===b)return true;
    if(!nonParens){nonParens=new Uint32Array(surfaces.length+1);
      for(let i=0;i<surfaces.length;i++){
        const s=surfaces[i];nonParens[i+1]=nonParens[i]+(s.kind===SurfaceTokenKind.Separator&&(s.original==="("||s.original===")")?0:1);
      }}
    return a<=b&&nonParens[a]===nonParens[b];
  }
  let hasCompactRange = false;
  let precedingSuffix: ReturnType<typeof parseClockToken>;
  let index = 0;

  while (index < surfaces.length) {
    const current = surfaces[index];

    const dayRange = tryDayRangeToken(surfaces, index, input);
    if (dayRange) {
      output.push(dayRange.token);
      index = dayRange.nextIndex;
      continue;
    }

    const qRange = tryQRangeToken(surfaces, index, input);
    if (qRange) {
      output.push(qRange.token);
      index = qRange.nextIndex;
      continue;
    }

    const numericRange = tryNumericRangeToken(surfaces, index, input, output, locale, options);
    if (numericRange) {
      if (numericRange.tokens[0]?.kind === LexKind.NumberRange) hasCompactRange = true;
      output.push(...numericRange.tokens);
      index = numericRange.nextIndex;
      continue;
    }

    const measures=splitAdjacentMeasures(current,surfaces[index+1],options);
    if(measures){pushSplitParts(output,current,measures,input);index++;continue;}

    const slashUnit = trySlashUnitExpansion(surfaces, index, input);
    if (slashUnit) {
      output.push(...slashUnit.tokens);
      index = slashUnit.nextIndex;
      continue;
    }

    const fraction = tryNumericSlashToken(surfaces, index, input, output, locale, precedingSuffix, options);
    if (fraction) {
      precedingSuffix = fraction.followingSuffix;
      if (fraction.tokens[fraction.tokens.length - 1]?.kind === LexKind.NumberRange) hasCompactRange = true;
      output.push(...fraction.tokens);
      index = fraction.nextIndex;
      continue;
    }

    const timeLike = tryTimeLikeToken(surfaces, index, input);
    if (timeLike) {
      output.push(timeLike.token);
      index = timeLike.nextIndex;
      continue;
    }

    if (current.kind === SurfaceTokenKind.Separator) {
      // Parentheses delimit constituents but do not separate clauses.
      // Pair the actual delimiters before discarding the surface tokens.
      if (current.original === "(") {
        (parentheses ??= []).push({ surface: index, token: output.length });
      } else if (current.original === ")") {
        const open = parentheses?.pop(), first = open && output[open.token];
        if(open && first){
          const last=output[output.length-1],a=first.surfaceIndices[0],b=last.surfaceIndices[last.surfaceIndices.length-1];
          const direct=first.sourceStart===surfaces[open.surface+1].start&&last.sourceEnd===surfaces[index-1].end;
          if(direct||(surfaces[a]?.start===first.sourceStart && surfaces[b]?.end===last.sourceEnd &&
             parensOnly(open.surface+1,a) && parensOnly(b+1,index))){
            (enclosed??=[]).push({pair:{start:first.sourceStart,end:last.sourceEnd,previousEnd:surfaces[open.surface-1]?.end},
              direct});
          }
        }
      } else if ([",", ";", ".", "!", "?"].indexOf(current.original) >= 0) {
        output.push(buildToken(current.original, [current], input));
      }
      index += 1;
      continue;
    }

    if (current.kind === SurfaceTokenKind.Punctuation) {
      if (current.original === "-" && hasWhitespaceAround(current, input)) {
        output.push(buildToken(";", [current], input, current.start, current.end, true));
      } else if (
        current.original === "@" ||
        current.original === "&" ||
        current.original === "+"
      ) {
        output.push(buildToken(current.original, [current], input));
      }
      index += 1;
      continue;
    }

    pushTextToken(output, current, input);
    index += 1;
  }

  const tokens=completeNumericLexemes(applyLocaleLexicon(output,input,locale,options),input,options,hasCompactRange);
  // Locale morphology may legitimately split or merge original words.
  // Transport a real balanced pair only when *both* of its exact source
  // endpoints survived on the final lexical tape. Never match by spelling.
  if (enclosed) {
    const firstAt = new Map<number, LexToken>(), lastAt = new Map<number, LexToken>();
    for (const t of tokens) {
      if (!firstAt.has(t.sourceStart)) firstAt.set(t.sourceStart,t);
      lastAt.set(t.sourceEnd,t);
    }
    for(const {pair:group,direct} of enclosed){
      const first=firstAt.get(group.start),last=lastAt.get(group.end);
      if(!first||!last)continue;
      // Keep the exact original double-ended nomination intact. A nested
      // outer box also contributes to local grammar scope, not to Time's
      // separately certified two-sided functional-pair population.
      if(direct){first.parenthesis=group;last.closingParenthesis=group;}
      // Inside-out closing order: overwrite with the outermost at each
      // endpoint. A strict box cannot share its left and right endpoints
      // with two proper ancestors: those ancestors would have to cross.
      // One orientation therefore retains EVERY distinct source interval.
      if(first.openingScope?.end!==group.end)first.openingScope=group;
      if(last.closingParenthesis?.start!==group.start)last.closingScope=group;
    }
  }
  const unitContext={tokens,options};
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    const quotient=compactUnitQuotient(t,options);if(quotient)t.originalUnitQuotient=quotient;
    if(t.kind===LexKind.NumberRange){
      if(t.low!==undefined&&t.high!==undefined&&Number.isFinite(t.low)&&Number.isFinite(t.high)&&t.low<=t.high)
        t.originalNumber={precision:"range",numberKind:"other",upperPositive:t.high>0,positive:t.low>0,integral:Number.isInteger(t.low)&&Number.isInteger(t.high)?"yes":"no",low:t.low,range:{low:t.low,high:t.high}};
    }else{
      const n=doseNumberValue(t)??DOSE_FRACTION_WORDS.get(normalizeTokenLower(t))??FREQUENCY_NUMBER_WORDS_DATA[normalizeTokenLower(t)];
      if(n!==undefined&&Number.isFinite(n))
        t.originalNumber={precision:"point",upperPositive:n>0,positive:n>0,integral:Number.isInteger(n)?"yes":"no",low:n,numberKind:n>0&&Number.isInteger(n)?"whole":n>0&&n<1?"fraction":"other",value:n};
    }
    const u=directDoseUnitAt(unitContext,i);
    if(u){
      const unit=u.unit,presentation=isDoseFormPresentationUnit(unit),dimension=measuredUnitDimension(unit),start=t.sourceStart,visitClassifier=isOriginalVisitClassifier(tokens[u.end-1]);
      t.originalDoseUnit={unit,formRoute:u.formRoute,dimension,visitClassifier,presentation,start,end:tokens[u.end-1].sourceEnd};
      if(dottedDoseUnitAt(tokens,u.end-1)===unit)
        t.dottedDoseUnit={unit,dimension,visitClassifier,presentation,start,end:tokens[u.end].sourceEnd};
    }
  }
  annotateLiteralDates(tokens,input,locale,options);
  return annotatePositionalQuantities(tokens,input,inputOptions);
}

/** First token whose selected source boundary is at or beyond the
 * offset. Equal offsets keep the first original ordinal. */
export function tokenBoundaryAtOrAfter(tokens: readonly LexToken[], boundary: "sourceStart" | "sourceEnd",
  offset: number, start = 0): number {
  let end = tokens.length;
  while (start < end) {
    const mid = start + Math.floor((end - start) / 2);
    if (tokens[mid][boundary] < offset) start = mid + 1;
    else end = mid;
  }
  return start;
}
