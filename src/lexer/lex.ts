import type { ParseOptions } from "../types";
import { DAY_OF_WEEK_TOKENS } from "../maps";
import lexicalVocabulary from "../hpsg/lexical-classes.json";
import { compactFrequencyParts, doseComparatorNumberAt, DURATION_LEAD_TOKENS, INSTRUCTION_DURATION_UNITS,
  RELATIVE_INTERVAL_TRAILING_RELATIONS, MEAL_RELATION_BY_TOKEN, CLOCK_LEAD_TOKENS, isClockListSeparator,
  parseClockToken, attachedNumberUnitAt, COMPOUND_DOSE_UNITS, DOSE_NUMBER_WORDS,
  INSTRUCTION_NOMINAL_ARTICLES, RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS } from "../hpsg/lexical-classes";
import { directDoseUnitAfter, doseNumberValue, normalizeClinicalDoseUnit } from "../hpsg/quantity-lexicon";
import { LexKind, LexToken, SurfaceToken, SurfaceTokenKind } from "./token-types";
import { scanSurfaceTokens } from "./surface";
import { applyLocaleLexicon } from "./locale";
import { inferMedicationLocale } from "../locale-detection";
import { eventTimingExpressionAt } from "../event-timing-expression";

const PER_SLASH_UNITS = new Set(lexicalVocabulary.compactLexicalFeatures.perSlashUnits);
const TYPOGRAPHIC_APOSTROPHES = /[‘’ʼ]/gu;
// An optional partitive/article can precede the longest declared compound unit.
const ADJACENT_DOSE_UNIT_TOKEN_LIMIT = 2 + COMPOUND_DOSE_UNITS.reduce((longest, unit) =>
  Math.max(longest, 2, ...(unit.tailSequences ?? []).map(tail => tail.length + 1)), 1);

const COMPACT_DISCRETE_UNITS_PATTERN = new RegExp(lexicalVocabulary.compactLexicalFeatures.discreteUnits, "i");
const PER_SLASH_QUANTITY = new RegExp("^([0-9]+(?:\\.[0-9]+)?)/(" + lexicalVocabulary.compactLexicalFeatures.perSlashUnits.join("|") + ")$", "i");
const ORDINAL_SUFFIX_SOURCE = lexicalVocabulary.compactLexicalFeatures.ordinalSuffixes.join("|");
const ORDINAL_TOKEN = new RegExp("^[0-9]+(?:" + ORDINAL_SUFFIX_SOURCE + ")$", "i");
const ORDINAL_SUFFIX = new RegExp("^(?:" + ORDINAL_SUFFIX_SOURCE + ")$", "i");
const COMPACT_DISCRETE_UNIT_SUFFIX_PATTERN = /^[A-Za-z-]+$/;

function classifyLexKind(value: string): {
  kind: LexKind;
  value?: number;
  low?: number;
  high?: number;
} {
  const lower = value.toLowerCase();

  if (/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(lower)) {
    return { kind: LexKind.Number, value: parseFloat(value) };
  }

  const rangeMatch = lower.match(/^((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))[-–—]((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))$/);
  if (rangeMatch) {
    return {
      kind: LexKind.NumberRange,
      low: parseFloat(rangeMatch[1]),
      high: parseFloat(rangeMatch[2])
    };
  }

  if (ORDINAL_TOKEN.test(lower)) {
    return { kind: LexKind.Ordinal };
  }

  if (/^@?\d{1,2}([:.]\d{2})?$/.test(lower)) {
    return { kind: LexKind.TimeLike };
  }

  if (lower === "," || lower === ";" || lower === "." || lower === "!" || lower === "?") {
    return { kind: LexKind.Separator };
  }

  if (lower === "@" || lower === "&" || lower === "+") {
    return { kind: LexKind.Punctuation };
  }

  return { kind: LexKind.Word };
}

function isNumericText(value: string): boolean {
  return /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  input: string
): LexToken[] | undefined {
  const leftMatch = left.lower.match(/^([a-z]*)([0-9]+(?:\.[0-9]+)?)$/i);
  const rightMatch = right.lower.match(/^([0-9]+(?:\.[0-9]+)?)([a-z]*)$/i);
  if (!leftMatch || !rightMatch) {
    return undefined;
  }

  const numerator = parseFloat(leftMatch[2]);
  const denominator = parseFloat(rightMatch[1]);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return undefined;
  }

  const tokens: LexToken[] = [];
  const prefix = leftMatch[1];
  const suffix = rightMatch[2];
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
    const pattern = new RegExp(escapeRegExp(lowerPart), "i");
    const relative = sourceLower.slice(searchOffset).search(pattern);
    if (relative === -1) {
      output.push(buildToken(part, [surface], input, undefined, undefined, true));
      continue;
    }

    const partStart = surface.start + searchOffset + relative;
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

/** Reuse the selected provider on the one adjacent lexical atom. Source offsets
 * are local to this bounded input; only its recognized lexical facts are read. */
function boundedLocaleToken(token: LexToken, input: string, locale: string): LexToken | undefined {
  const source = input.slice(token.sourceStart, token.sourceEnd);
  return applyLocaleLexicon([{ ...token, sourceStart: 0, sourceEnd: source.length,
    sourceText: source }], source, locale)[0];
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
  if (!parseClockToken(token)) return undefined;
  // A declared dose unit owns a range after a list separator. A direct
  // clock head still owns its clock before a following medication amount.
  return hasClockListContext(preceding, input, locale, undefined,
    !rangeUnit || !normalizeClinicalDoseUnit(rangeUnit, options)) ? token : undefined;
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
    const compact = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)([-–—])(.+)$/u.exec(start.original);
    if (compact) {
      const right = { ...start, original: compact[3], lower: compact[3].toLowerCase(),
        start: start.start + compact[1].length + compact[2].length };
      const left = { ...start, original: compact[1], lower: compact[1].toLowerCase(),
        end: start.start + compact[1].length };
      const clock = clockOperandBeforeNumericFold(left, preceding, input, locale, right, surfaces[index + 1], options);
      if (clock) {
        const tokens = [clock, buildToken(compact[2], [start], input, left.end, right.start, true)];
        pushSplitParts(tokens, right, splitNumericRangeEndpoint(right.original), input);
        return { tokens, nextIndex: index + 1 };
      }
      const tokens = numericRangeTokens(compact[1], compact[2], right, [start], input);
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

/** Quantity evidence is local to the numeric slash operand, before any forced clock kind. */
function hasAdjacentDoseUnit(
  surfaces: SurfaceToken[], index: number, input: string, locale: string, options?: ParseOptions
): boolean {
  const first = surfaces[index];
  if (!isSurfaceText(first)) return false;
  if (normalizeClinicalDoseUnit(first.original, options)) return true;
  const tokens: LexToken[] = [];
  const limit = Math.min(surfaces.length, index + ADJACENT_DOSE_UNIT_TOKEN_LIMIT);
  for (let cursor = index; cursor < limit; cursor++) {
    const surface = surfaces[cursor];
    if (!isSurfaceText(surface)) break;
    tokens.push(buildToken(surface.original, [surface], input));
  }
  if (directDoseUnitAfter({ tokens, options }, 0)) return true;
  const source = input.slice(first.start, tokens[tokens.length - 1].sourceEnd);
  for (const token of tokens) {
    token.sourceStart -= first.start;
    token.sourceEnd -= first.start;
  }
  return Boolean(directDoseUnitAfter({ tokens: applyLocaleLexicon(tokens, source, locale), options }, 0));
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

/** Read the existing two-token clock without consuming its adjacent meridiem. */
function clockWithFollowingMeridiem(
  token: LexToken | undefined, surface: SurfaceToken | undefined, input: string, locale: string
): ReturnType<typeof parseClockToken> {
  if (!token || !isSurfaceText(surface)) return undefined;
  // An intermediate meridiem can touch the slash that leads to the next clock.
  const divider = surface.original.indexOf("/");
  if (divider === 0) return undefined;
  const meridiem = divider < 0 ? buildToken(surface.original, [surface], input) :
    buildToken(surface.original.slice(0, divider), [surface], input, surface.start, surface.start + divider, true);
  const clock = parseClockToken(token, meridiem) ??
    parseClockToken(token, boundedLocaleToken(meridiem, input, locale));
  return clock?.tokens.length === 2 ? clock : undefined;
}

function tryNumericSlashToken(
  surfaces: SurfaceToken[],
  index: number,
  input: string,
  preceding: readonly LexToken[],
  locale: string,
  options?: ParseOptions
): { tokens: LexToken[]; nextIndex: number } | undefined {
  const left = surfaces[index];
  const slash = surfaces[index + 1];
  const right = surfaces[index + 2];

  if (isSurfaceText(left) && left.original.includes("/")) {
    const parts = left.original.split("/");
    if (parts.length === 2 && parts[1] && /[-–—]/u.test(parts[1])) {
      const range = compactMixedRangeParts(left, parts[0], parts[1], preceding, surfaces, index, input, locale, options);
      if (range) return range;
    }
    const tokens: LexToken[] = [];
    let start = left.start;
    let explicitClockCount = 0;
    let onlyExplicitClocks = true;
    let leadingMeridiem = false;
    // A surface boundary may fall on either side of the slash. The preceding
    // clock and the next complete clock still license the same local list.
    if (!parts[0]) {
      const separator = buildToken("/", [left], input, start, start + 1, true);
      if (!hasClockListContext(preceding, input, locale, separator)) return undefined;
      tokens.push(separator);
      start++;
    }
    if (!parts[parts.length - 1]) {
      const following = surfaces[index + 1];
      if (!isSurfaceText(following)) return undefined;
      if (parts.length === 2 && parts[0]) {
        const numerator = { ...left, original: parts[0], lower: parts[0].toLowerCase(), end: left.end - 1 };
        const divider = { ...left, original: "/", lower: "/", start: left.end - 1 };
        if (!clockOperandBeforeNumericFold(numerator, preceding, input, locale)) {
          const fraction = buildFractionTokens(numerator, divider, following, input);
          if (fraction) return { tokens: fraction, nextIndex: index + 2 };
        }
      }
      const first = following.original.split("/")[0];
      const token = buildToken(first, [following], input, following.start, following.start + first.length, true);
      // A following quantity licenses the same dose separator as a spaced slash.
      // Inspect its ordinary compact expansion without consuming that operand.
      const range = tryNumericRangeToken(surfaces, index + 1, input, [], locale, options);
      const amountTokens: LexToken[] = range?.tokens ?? [];
      if (!range) pushTextToken(amountTokens, following, input);
      const amount = amountTokens[0];
      const quantity = (amount?.kind === LexKind.Number || amount?.kind === LexKind.NumberRange) &&
        (Boolean(directDoseUnitAfter({ tokens: amountTokens, options }, 1)) ||
          hasAdjacentDoseUnit(surfaces, index + 2, input, locale, options));
      const rawClock = quantity ? undefined : parseClockToken(token);
      const clockToken = quantity ? undefined : rawClock ? token : boundedLocaleToken(token, input, locale);
      let clock = rawClock ?? parseClockToken(clockToken);
      if (!quantity && !clock)
        clock = clockWithFollowingMeridiem(clockToken, surfaces[index + 2], input, locale);
      if (!quantity && !clock) return undefined;
      if (clock) explicitClockCount++;
      else onlyExplicitClocks = false;
    }
    for (let operand = parts[0] ? 0 : 1; operand < parts.length; operand++) {
      const part = parts[operand];
      if (!part && operand === parts.length - 1) break;
      const token = buildToken(part, [left], input, start, start + part.length, true);
      // Provider output is local to this operand. Read its clock facts only;
      // emitted tokens retain their exact positions in the original source.
      const amountTokens: LexToken[] = [];
      if (operand === parts.length - 1) pushTextToken(amountTokens, {
        ...left, original: part, lower: part.toLowerCase(), start, end: start + part.length
      }, input);
      const amount = amountTokens[0];
      const quantity = (amount?.kind === LexKind.Number || amount?.kind === LexKind.NumberRange) &&
        (Boolean(directDoseUnitAfter({ tokens: amountTokens, options }, 1)) ||
          hasAdjacentDoseUnit(surfaces, index + 1, input, locale, options));
      const rawClock = quantity ? undefined : parseClockToken(token);
      const clockToken = quantity ? undefined : rawClock ? token : boundedLocaleToken(token, input, locale);
      let clock = rawClock ?? parseClockToken(clockToken);
      let adjacentMeridiem = false;
      if (!quantity && !clock) {
        // A slash may touch the meridiem of the preceding clock or the hour
        // of the following one. Read those existing neighbors without folding
        // either pair or taking a measured dose's unit.
        const precedingClock = operand === 0
          ? parseClockToken(preceding[preceding.length - 1], clockToken) : undefined;
        if (precedingClock?.tokens.length === 2) {
          clock = precedingClock;
          adjacentMeridiem = leadingMeridiem = true;
        } else if (operand === parts.length - 1) {
          const followingClock = clockWithFollowingMeridiem(clockToken, slash, input, locale);
          if (followingClock) {
            clock = followingClock;
            adjacentMeridiem = true;
          }
        }
      }
      if (!quantity && !clock) return undefined;
      if (clock) explicitClockCount++;
      else onlyExplicitClocks = false;
      tokens.push(...(quantity ? amountTokens : [adjacentMeridiem ? token : { ...token, kind: LexKind.TimeLike }]));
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
        !(leadingMeridiem && hasClockListContext(preceding, input, locale, undefined, true, preceding.length - 1)))
      return undefined;
    return { tokens, nextIndex: index + 1 };
  }

  if (isSurfaceText(left) && slash?.original.startsWith("/")) {
    const clock = clockOperandBeforeNumericFold(left, preceding, input, locale);
    if (clock) return { tokens: [{ ...clock, kind: LexKind.TimeLike }], nextIndex: index + 1 };
  }

  if (isSurfaceText(left) && isSurfaceText(slash) && slash.original.startsWith("/") && slash.original.length > 1) {
    const separator = { ...slash, original: "/", lower: "/", end: slash.start + 1 };
    const denominator = { ...slash, original: slash.original.slice(1), lower: slash.lower.slice(1), start: slash.start + 1 };
    const tokens = buildFractionTokens(left, separator, denominator, input);
    if (tokens) return { tokens, nextIndex: index + 2 };
  }
  if (!isSurfaceText(left) || !slash || slash.original !== "/" || !isSurfaceText(right)) {
    return undefined;
  }

  const tokens = buildFractionTokens(left, slash, right, input);
  if (!tokens) {
    return undefined;
  }

  return {
    tokens,
    nextIndex: index + 3
  };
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

function pushTextToken(output: LexToken[], surface: SurfaceToken, input: string): void {
  // A slash attached to its right daughter is the same separator as a spaced
  // slash. Reuse ordinary compact-token expansion for the remaining term.
  if (surface.original.startsWith("/") && surface.original.length > 1 &&
      lexicalVocabulary.hardSegmentBoundaryTokens.indexOf(surface.lower) < 0) {
    output.push(buildToken("/", [surface], input, surface.start, surface.start + 1, true));
    pushTextToken(output, { ...surface, original: surface.original.slice(1),
      lower: surface.lower.slice(1), start: surface.start + 1 }, input);
    return;
  }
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

  pushSplitParts(output, surface, splitCompactToken(surface.original), input);
}

const DOTTED_DOSE_UNIT_ABBREVIATIONS: Readonly<Record<string, string>> =
  lexicalVocabulary.dottedDoseUnitAbbreviations;

/** Lexical unit punctuation only; the calling constituent licenses continuation. */
export function dottedDoseUnitAt(tokens: readonly LexToken[], index: number): string | undefined {
  const token = tokens[index], dot = tokens[index + 1], quantity = tokens[index - 1];
  if (!token || dot?.lower !== "." || token.sourceEnd !== dot.sourceStart || !quantity) return undefined;
  const canonical = DOTTED_DOSE_UNIT_ABBREVIATIONS[token.dottedCanonical ?? token.lower];
  if (!canonical) return undefined;
  if (quantity.kind === LexKind.Number || quantity.kind === LexKind.NumberRange) return canonical;
  const qualified = doseComparatorNumberAt(tokens, index - 1, index, quantity.canonical ?? quantity.lower);
  return qualified?.numericIndex === index - 1 && !qualified.rawUnit ? canonical : undefined;
}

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

/** Complete local numeric constituents and dotted unit continuations.
 * A unit abbreviation may continue into a licensed duration or Time phrase,
 * but its period remains a sentence boundary before independent advice. Locale
 * normalization has supplied the canonical unit/relation/numeric daughters. */
function completeNumericLexemes(tokens: LexToken[], input: string, options?: ParseOptions): LexToken[] {
  if (!/[./]/u.test(input)) return tokens;
  let output = 0;
  for (let cursor = 0; cursor < tokens.length; cursor += 1) {
    let token = tokens[cursor];
    if (token.fractionNumeral && token.value !== undefined && output > 0) {
      const whole = tokens[output - 1];
      if (numeralsSeparatedBySpace(whole, token.sourceStart, input)) {
        const word = whole.canonical ?? whole.lower;
        const qualified = whole.kind === LexKind.Word
          ? doseComparatorNumberAt(tokens, output - 1, output, word) : undefined;
        const rangeUpper = whole.kind === LexKind.NumberRange ? whole.high : undefined;
        const cardinal = whole.kind === LexKind.Number ? whole.value : rangeUpper ??
          qualified?.value ?? (!INSTRUCTION_NOMINAL_ARTICLES.has(word) ? DOSE_NUMBER_WORDS.get(word) : undefined);
        if (cardinal !== undefined && Number.isInteger(cardinal) && cardinal > 0 &&
            !qualified?.rawUnit && (rangeUpper === undefined
              ? mixedDoseUnitFollows(tokens, cursor + 1, tokens[output - 2], input, options)
              : directDoseUnitAfter({ tokens, options }, cursor + 1))) {
          const original = input.slice(whole.sourceStart, token.sourceEnd);
          const value = cardinal + token.value;
          tokens[output - 1] = { ...whole, original, lower: original.toLowerCase(),
            canonical: rangeUpper === undefined ? (qualified?.comparator ?? "") + value : `${whole.low}-${value}`,
            kind: rangeUpper === undefined && !qualified ? LexKind.Number : whole.kind,
            value: rangeUpper === undefined && !qualified ? value : undefined,
            high: rangeUpper === undefined ? whole.high : value,
            sourceEnd: token.sourceEnd, sourceText: original,
            surfaceIndices: [...new Set(whole.surfaceIndices.concat(token.surfaceIndices))], derived: true };
          continue;
        }
      }
    }
    const dot = tokens[cursor + 1];
    if (dot?.lower === "." && token.sourceEnd === dot.sourceStart) {
      const canonical = dottedDoseUnitAt(tokens, cursor);
      const lead = tokens[cursor + 2];
      const durationLead = lead && DURATION_LEAD_TOKENS.has(lead.canonical ?? lead.lower);
      const durationIndex = durationLead ? cursor + 3 : cursor + 2;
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
      if (canonical && (timeContinuation ||
          duration && (duration.kind === LexKind.Number || duration.kind === LexKind.NumberRange) &&
          durationUnit && INSTRUCTION_DURATION_UNITS.has(durationUnit.canonical ?? durationUnit.lower) &&
          !(relativeKey && RELATIVE_INTERVAL_TRAILING_RELATIONS.has(relativeKey)) &&
          (durationLead || eventRelation !== "before" && eventRelation !== "after"))) {
        const original = input.slice(token.sourceStart, dot.sourceEnd);
        token = { ...token, original, lower: original.toLowerCase(), canonical,
          sourceEnd: dot.sourceEnd, sourceText: original,
          surfaceIndices: token.surfaceIndices.concat(dot.surfaceIndices), derived: true };
        cursor += 1;
      }
    }
    token.index = output;
    tokens[output++] = token;
  }
  tokens.length = output;
  return tokens;
}

/** Detected source language takes precedence; the selected locale fills undetected input. */
export function lexInput(input: string, options?: ParseOptions): LexToken[] {
  const locale = inferMedicationLocale(input, options?.locale ?? "en");
  const surfaces = scanSurfaceTokens(input);
  const output: LexToken[] = [];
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
      output.push(...numericRange.tokens);
      index = numericRange.nextIndex;
      continue;
    }

    const slashUnit = trySlashUnitExpansion(surfaces, index, input);
    if (slashUnit) {
      output.push(...slashUnit.tokens);
      index = slashUnit.nextIndex;
      continue;
    }

    const fraction = tryNumericSlashToken(surfaces, index, input, output, locale, options);
    if (fraction) {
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
      if ([",", ";", ".", "!", "?"].indexOf(current.original) >= 0) {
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

  return completeNumericLexemes(applyLocaleLexicon(output, input, locale), input, options);
}
