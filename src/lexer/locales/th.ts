import type {LocalePhrase, DeclarativeTerminologySource} from "./th-lexical-tables";
import instructionActionSource from "../../instruction-action-terminology.json";
import {
  THAI_LEXEME_ALIASES,
  THAI_PHRASES,
  DECLARATIVE_LOCALE_SUGGESTIONS,
  THAI_GRAMMAR_PREFIXES,
  DECLARATIVE_THAI_CANONICAL,
  DECLARATIVE_LOCALE_CANONICAL,
  DECLARATIVE_LOCALE_PHRASES,
  KNOWN_THAI_DOMAIN_TERMS,
  THAI_EVENT_NOMINAL_PREFIXES,
  DOSE_UNIT_CANONICALS
} from "#stock/thai";
import { lookupThaiLocaleLexeme } from "./th-lexeme-lookup";
import { scanSurfaceTokens, mergeLexicalSourceSpan as mergeSourceSpan } from "../surface";
import { compactClockLink, englishCompactClockLexeme, englishRelationPhraseAt } from "./en";
import { scanMedicationDateListSpans } from "../../date-interpretation";
import type { ParseOptions } from "../../types";
import {getAdviceLocaleAdapter} from "../../advice-locale-adapter";
import {
  DAY_OF_WEEK_TOKENS,
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_UNIT_SYNONYMS,
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS
} from "../../maps";
import { DEFAULT_SYMPTOM_DEFINITIONS, symptomSurfaceState } from "../../symptom-terminology";
import { baseLanguageTag, localizedConfig } from "../../localization";
import {
  getRelationLocaleSuggestionLexemes,
  relationHasGrammarFeature,
  resolveActionRelationSurface
} from "../../relation-terminology";
import { normalizeUnit } from "../../unit-lexicon";
import { getMedicationInstructionAction, isMedicationWithholdingHeadCandidate } from "../../instruction-action-terminology";
import { getMedicationInstructionConcept,medicationInstructionConceptSurfaceState,resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import meaningTerminologySource from "../meaning-terminology.json";
import lexicalSource, {
  clockSuffixSequences as fixedLexicalClockSuffixSequences
} from "../../hpsg/lexical-classes.json";
import { LexKind, LexToken } from "../token-types";
import { intlMedicationWordSegmenter, registerMedicationSurfaceSegmenter, type MedicationSurfaceSegment } from "../surface-segmenter";
import { declaredDoseUnitAt, DOSE_COMPARATOR_PREFIXES, DOSE_FRACTION_WORDS, DOSE_NUMBER_WORDS, FREQUENCY_NUMBER_WORDS_DATA,
  doseComparatorNumberAt, parseClockAt,
  DIRECTIVES_BY_FIRST, ACTION_SEQUENCE_MARKERS, ACTION_COORDINATION_CONNECTORS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA,
  RANGE_CONNECTORS, INSTRUCTION_DURATION_UNITS, DAYPART_INTERVAL_TOKENS, EVENT_COURSE_START_LEADS, CLOCK_LEAD_TOKENS } from "../../hpsg/lexical-classes";


/**
 * Locale-aware lexical normalization belongs between surface segmentation and
 * the grammar. The grammar consumes canonical medication-language lexemes,
 * while `original`/source offsets always retain the clinician's exact text.
 *
 * This deliberately is not a general translator. Only words/phrases whose
 * medication semantics are stable enough to feed deterministic grammar rules
 * belong here. Unknown prose remains untouched and can still be preserved as
 * patient instructions.
 */
const UNIT_DENOMINATOR_LEXEMES = new Set(lexicalSource.occurrenceCapPeriodPhrases
  .filter(definition => definition.unitDenominator && definition.parts.length === 1)
  .map(definition => definition.parts[0]));

function canonicalLocaleLexeme(value: string): string | undefined {
  return lookupThaiLocaleLexeme(value, THAI_LEXEME_ALIASES, DECLARATIVE_THAI_CANONICAL, DECLARATIVE_LOCALE_CANONICAL);
}

const THAI_DAY_RANGE_CONNECTORS = meaningTerminologySource.dayRangeConnectors
  .filter((connector) => /[\u0E00-\u0E7F]/u.test(connector))
  .sort((left, right) => right.length - left.length);
const THAI_DAY_RANGE_PATTERN = new RegExp(
  `^(.+?)(?:${THAI_DAY_RANGE_CONNECTORS
    .map((connector) => connector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})(.+)$`,
  "u"
);


function isKnownThaiDomainTerm(value: string): boolean {
  const normalized = value.toLowerCase();
  if (KNOWN_THAI_DOMAIN_TERMS.has(normalized)) {
    return true;
  }
  const range = normalized.match(THAI_DAY_RANGE_PATTERN);
  return Boolean(
    range &&
    DAY_OF_WEEK_TOKENS[range[1]] &&
    DAY_OF_WEEK_TOKENS[range[2]]
  );
}

const CONDITIONAL_HOLD: LocalePhrase = { parts: ["งด", "การ", "ให้", "ยา"], canonical: "withhold-administration" };

// Both vocabularies are complete module-owned snapshots. A phrase can only
// match its first word or original numeral; retain the original declaration-first order
// within each bucket and leave complete matching to the same predicate.
const LOCALE_PHRASES_BY_FIRST_WORD = new Map<string, LocalePhrase[]>();
for (const phrases of [DECLARATIVE_LOCALE_PHRASES, THAI_PHRASES]) {
  for (const phrase of phrases) {
    const first = phrase.parts[0];
    const bucket = LOCALE_PHRASES_BY_FIRST_WORD.get(first);
    if (bucket) bucket.push(phrase);
    else LOCALE_PHRASES_BY_FIRST_WORD.set(first, [phrase]);
  }
}

// A declared calendar marker supplies its own word boundaries, even
// when the platform splits one part of the marker into smaller words.
const calendarMarkerParts = new Map<string, readonly string[]>();
for (const { parts } of lexicalSource.openEndedMarkers) {
  if (parts.length > 1) calendarMarkerParts.set(parts.join(""), parts);
}

function phraseSegments(parts: readonly string[]): MedicationSurfaceSegment[] {
  let index = 0;
  return parts.map(segment => {
    const start = index;
    index += segment.length;
    return { segment, index: start };
  });
}

const ATTACHED_THAI_NUMERAL = /^([ก-๏]+)([0-9๐-๙]+(?:\.[0-9๐-๙]+)?)$/u;

/** A complete known phrase or a unique cover of registered words can
 * supply the lexical cuts that a general word breaker omits. */
function lexicalThaiSegmenter(): (text: string, run?: string, offset?: number) => MedicationSurfaceSegment[] {
  const words = new Set(KNOWN_THAI_DOMAIN_TERMS);
  // An anatomical opening can start the object of a verb. This word
  // licenses a lexical boundary only, without assigning a site or code.
  words.add("รู");
  // Thai tablet-manipulation verbs can begin a compound Activity
  // without having an action code. These are word boundaries only.
  const manipulationWords = new Set(["หัก", "ทุบ"]);
  for (const word of manipulationWords) words.add(word);
  const phrases = new Map<string, readonly string[]>();
  // Use the same declared constituents as the downstream grammar.
  // A directive can mix a canonical code with a surface complement.
  for (const word of Object.keys(DECLARATIVE_LOCALE_CANONICAL)) {
    if (/^[ก-๙]+$/u.test(word)) words.add(word);
  }
  for (const word of lexicalSource.doseTargetSlotHeads) words.add(word);
  for (const word of lexicalSource.phaseTargetLinkers) words.add(word);
  for (const entry of lexicalSource.actionDirectivePrefixes) for (const word of entry.parts) words.add(word);
  for (const parts of lexicalSource.phaseAdjustmentLeadSequences) {
    for (const word of parts) words.add(word);
    if (parts.length > 1 && /^[ก-๙]+$/u.test(parts.join(""))) phrases.set(parts.join(""), parts);
  }
  for (const list of [DECLARATIVE_LOCALE_PHRASES, THAI_PHRASES]) for (const phrase of list) {
    const spelling = phrase.parts.join("");
    if (!phrases.has(spelling)) phrases.set(spelling, phrase.parts);
    for (const word of phrase.parts) words.add(word);
  }
  // When a medication verb also has a longer alias ending at the start
  // of a registered presentation, the complete product supplies the
  // boundary even without a platform word breaker.
  for (const phrase of THAI_PHRASES) {
    if (phrase.parts.length < 2 || !DOSE_UNIT_CANONICALS.has(phrase.canonical)) continue;
    const first = phrase.parts[0];
    for (const action of (instructionActionSource as DeclarativeTerminologySource).actions ?? []) {
      for (const alias of action.aliases ?? []) {
        if (!alias.endsWith(first) || alias.length === first.length) continue;
        const head = alias.slice(0, -first.length);
        if (canonicalLocaleLexeme(head) !== action.code) continue;
        const surface = head + phrase.parts.join("");
        if (!phrases.has(surface)) phrases.set(surface, [head, ...phrase.parts]);
      }
    }
  }
  // Declared multiword lexemes have one segmentation even when their joined
  // spelling is also a domain alias. Their individual words stay available.
  for (const spelling of phrases.keys()) words.delete(spelling);
  let maxLength = 0;
  for (const word of words) maxLength = Math.max(maxLength, word.length);
  function splitWords(text: string, run?: string, offset = 0): MedicationSurfaceSegment[] {
    const exact = calendarMarkerParts.get(text) ?? phrases.get(text);
    if (exact) return phraseSegments(exact);
    const whole = [{ segment: text, index: 0 }];
    if (words.has(text)) return whole;
    // Positive values are the successor of a unique cover, -1 is ambiguous,
    // zero is unreachable. No partial cover supplies medication facts.
    const next = new Int32Array(text.length + 1);
    next[text.length] = text.length + 1;
    for (let start = text.length - 1; start >= 0; start--) {
      // A registered suffix already has a lexical owner. Its internal
      // spellings do not create a competing cut before that suffix.
      if (start && text.length - start <= maxLength && words.has(text.slice(start))) {
        next[start] = text.length;
        continue;
      }
      const endLimit = Math.min(text.length, start + maxLength);
      for (let end = start + 1; end <= endLimit; end++) {
        if (!next[end] || !words.has(text.slice(start, end))) continue;
        if (next[start] || next[end] < 0) { next[start] = -1; break; }
        next[start] = end;
      }
    }
    if (next[0] <= 0) return whole;
    const result: MedicationSurfaceSegment[] = [];
    for (let at = 0; at < text.length; at = next[at])
      result.push({ segment: text.slice(at, next[at]), index: at });
    if (run === undefined) return result;
    const head = result[0].segment, first = canonicalLocaleLexeme(head);
    // A partition into arbitrary words does not license a cut through
    // a noun. Look for a governing lexical item, a list of event times,
    // or the rest of a phrase which began in the preceding segment.
    if (first && (getMedicationInstructionAction(first) || resolveActionRelationSurface(first) ||
        DOSE_UNIT_CANONICALS.has(first) || ACTION_COORDINATION_CONNECTORS.has(first) ||
        ACTION_SEQUENCE_MARKERS.has(first) || DIRECTIVES_BY_FIRST.get(first)?.some(entry => entry.parts.length === 1)) ||
        !first && LOCALE_PHRASES_BY_FIRST_WORD.get(head)?.some(phrase =>
          getMedicationInstructionAction(phrase.canonical) &&
          phrase.parts.every((word, i) => result[i]?.segment === word)) ||
        manipulationWords.has(head) && result.every((part, index) => !index ||
          getMedicationInstructionAction(canonicalLocaleLexeme(part.segment) ?? part.segment)
            ?.activityAliases?.some(alias => alias === part.segment)) ||
        lexicalSource.doseTargetSlotHeads.indexOf(head) >= 0 ||
        result.every(p => EVENT_TIMING_TOKENS[canonicalLocaleLexeme(p.segment) ?? p.segment] ||
          lexicalSource.phaseTargetLinkers.indexOf(p.segment) >= 0)) return result;
    for (const phrase of THAI_PHRASES) {
      const at = phrase.parts.length - result.length;
      if (at <= 0 || phrase.parts[at] !== head ||
          !result.every((p, i) => phrase.parts[at + i] === p.segment)) continue;
      const prefix = phrase.parts.slice(0, at).join("");
      if (offset >= prefix.length && run.slice(offset - prefix.length, offset) === prefix) return result;
    }
    return whole;
  }

  return (text, run, offset) => {
    // A grouped word can end in digits (หยอดตาซ้าย1). Resolve the
    // words alone, leaving the numeral on the final word until its
    // unit is known to the quantity reader.
    const attached = ATTACHED_THAI_NUMERAL.exec(text);
    if (!attached) return splitWords(text, run, offset);
    const parts = splitWords(attached[1], run ?? text, offset);
    parts[parts.length - 1].segment += attached[2];
    return parts;
  };
}

/** The platform can return a whole unrecognized compound or fragment
 * a single registered word. Resolve only complete lexical covers. Keep
 * all other platform boundaries and use absolute offsets within the run. */
export function thaiWordSegmenter(platform?: (text: string) => Iterable<MedicationSurfaceSegment>) {
  if (!platform) return lexicalThaiSegmenter();
  let lexical: ReturnType<typeof lexicalThaiSegmenter> | undefined;
  return (text: string): Iterable<MedicationSurfaceSegment> => {
    const marker = calendarMarkerParts.get(text);
    if (marker) return phraseSegments(marker);
    const original = platform(text);
    if (text.length < 2) return original;
    const parts: MedicationSurfaceSegment[] = [];
    let changed = false;
    let pending: MedicationSurfaceSegment | undefined;
    for (const part of original) {
      if (pending && lexical && pending.index + pending.segment.length === part.index) {
        const joined = lexical(pending.segment + part.segment);
        const marker = joined.length - 2;
        const last = joined[marker + 1];
        const crossed = last.index < pending.segment.length;
        // The platform may join a conditional marker to part of its
        // finding, optionally after a weekday.
        const conditional = crossed && (marker === 0 || marker === 1 &&
            DAY_OF_WEEK_TOKENS[canonicalLocaleLexeme(joined[0].segment) ?? joined[0].segment]) &&
          relationHasGrammarFeature(resolveActionRelationSurface(joined[marker].segment), "conditionalTail") &&
          KNOWN_THAI_DOMAIN_TERMS.has(last.segment);
        // ICU can leave the first letter of a count on the product
        // (ยาค|รั้ง|ละ1). Require the complete registered phrase at that cut.
        const start = pending.index + last.index;
        const afterProduct = crossed && marker === 0 && canonicalLocaleLexeme(joined[0].segment) === "product" &&
          LOCALE_PHRASES_BY_FIRST_WORD.get(last.segment)?.some(phrase =>
            phrase.parts.length > 1 && text.startsWith(phrase.parts.join(""), start));
        // Two unrecognized neighboring platform fragments do not outrank
        // an unambiguous, crossing cover by complete registered words.
        // Do not split a known word or accept a merely partial cover.
        const originalWords = crossed && joined.length > 1 &&
          !KNOWN_THAI_DOMAIN_TERMS.has(part.segment) &&
          joined.every(piece => KNOWN_THAI_DOMAIN_TERMS.has(piece.segment) ||
            canonicalLocaleLexeme(piece.segment) !== undefined);
        if (conditional || afterProduct || originalWords) {
          parts.pop();
          for (const piece of joined) parts.push({ segment: piece.segment, index: pending.index + piece.index });
          changed = true;
          pending = undefined;
          continue;
        }
      }
      pending = undefined;
      if (part.segment.length > 1 && !KNOWN_THAI_DOMAIN_TERMS.has(part.segment)) {
        const split = (lexical ??= lexicalThaiSegmenter())(part.segment, text, part.index);
        if (split.length > 1) {
          for (const piece of split) parts.push({ segment: piece.segment, index: part.index + piece.index });
          changed = true;
          continue;
        }
        pending = part;
      }
      parts.push(part);
    }
    if (parts.length > 1 && KNOWN_THAI_DOMAIN_TERMS.has(text) &&
        parts.every(part => !KNOWN_THAI_DOMAIN_TERMS.has(part.segment))) return [{ segment: text, index: 0 }];
    // Keep the platform's original Segments object on an unchanged run.
    return changed ? parts : original;
  };
}

registerMedicationSurfaceSegmenter({
  locale: "th", script: /[\u0E00-\u0E7F]/u, segment: thaiWordSegmenter(intlMedicationWordSegmenter("th"))
});

const THAI_UNTIL_RELATION_SUFFIXES = Object.keys(THAI_LEXEME_ALIASES)
  .filter(surface => resolveActionRelationSurface(THAI_LEXEME_ALIASES[surface]) === "until")
  .sort((left, right) => right.length - left.length);

/** A word breaker can place one boundary inside a declared Action
 * and the next inside its clock governor. Replace the intervening
 * unknown token only when both whole lexemes and a Clock are present. */
function temporalGovernorBoundary(tokens: readonly LexToken[], index: number, input: string): LexToken[] | undefined {
  const token = tokens[index], next = tokens[index + 1];
  if (!index || !next || next.kind !== LexKind.Word || next.sourceStart !== token.sourceEnd ||
      tokens[index - 1].sourceEnd !== token.sourceStart) return;
  for (const [lead] of lexicalSource.clockWindowFrames) {
    // ICU may keep the following numeral on the final governor fragment.
    // Keep only an original complete number; it is not an inferred Clock or dose.
    const suffix = /[0-9๐-๙]+$/u.exec(next.lower)?.[0] ?? "";
    const tail = suffix ? next.lower.slice(0, -suffix.length) : next.lower;
    if (!tail || !lead.endsWith(tail) || lead.length <= tail.length) continue;
    const end = next.sourceEnd - suffix.length, split = end - lead.length;
    if (split <= token.sourceStart || input.slice(split, end) !== lead) continue;
    const cue = tokens[index + 2];
    const start = index + 2 + (cue && CLOCK_LEAD_TOKENS.has(cue.canonical ?? canonicalLocaleLexeme(cue.lower) ?? cue.lower) ? 1 : 0);
    // A registered From can also open an event-relative course. A Clock
    // is required only by a governor whose sole reading is a clock frame.
    if (!EVENT_COURSE_START_LEADS.has(lead) && !parseClockAt(tokens, start)) continue;
    for (let i = index - 1; i >= 0 && tokens[i].kind === LexKind.Word &&
        tokens[i].sourceEnd === tokens[i + 1].sourceStart; i--) {
      const head = canonicalLocaleLexeme(input.slice(tokens[i].sourceStart, split));
      if (!head || !getMedicationInstructionAction(head)) continue;
      const left = fragmentToken(token, input, token.sourceStart, split);
      const right = fragmentToken(token, input, split, token.sourceEnd);
      const last = suffix ? fragmentToken(next,input,next.sourceStart,end) : next;
      const parts = [left, mergeSourceSpan([right, last], 0, 1, input, canonicalLocaleLexeme(lead))];
      if (suffix) parts.push(fragmentToken(next,input,end,next.sourceEnd,medicationNumberValue(suffix)));
      return parts;
    }
  }
}

/** A word breaker can cross the boundary between a distributive
 * period and its comparator. Restore the cut only for a complete
 * registered comparison followed by a cardinal. */
function distributiveComparison(tokens: readonly LexToken[], index: number, input: string) {
  const previous = tokens[index - 1], token = tokens[index];
  if (previous?.sourceEnd !== token.sourceStart) return;
  const period = LOCALE_PHRASES_BY_FIRST_WORD.get(previous.lower)?.find(p => p.distributivePeriod &&
    p.parts.length === 2 && token.lower.length > p.parts[1].length && token.lower.startsWith(p.parts[1]));
  if (!period) return;
  const split = token.sourceStart + period.parts[1].length;
  for (const [word, entries] of DOSE_COMPARATOR_PREFIXES) {
    if (!input.startsWith(word, split) || !entries.some(entry => entry.words.length === 1)) continue;
    const end = split + word.length;
    let last = index;
    while (tokens[last].sourceEnd < end && tokens[last + 1]?.sourceStart === tokens[last].sourceEnd) last++;
    const count = tokens[last + 1];
    if (tokens[last].sourceEnd !== end || !count || count.kind !== LexKind.Number &&
        !FREQUENCY_NUMBER_WORDS_DATA[canonicalLocaleLexeme(count.lower) ?? count.lower]) continue;
    const parts = tokens.slice(index, last + 1);
    parts[0] = fragmentToken(token, input, split, token.sourceEnd);
    return { particle: fragmentToken(token, input, token.sourceStart, split),
      operator: mergeSourceSpan(parts, 0, parts.length - 1, input), last };
  }
}

/** Intermediate locale passes reuse unchanged readonly lexical objects.
 * Only final normalization emits independently owned tokens before reindexing;
 * avoiding repeated spreads is safe because no intermediate pass mutates them.
 */
function splitThaiGrammarPrefixTokens(tokens: readonly LexToken[], input: string): LexToken[] {
  const result: LexToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== LexKind.Word || isKnownThaiDomainTerm(token.lower)) {
      result.push(token);
      continue;
    }
    const comparison = distributiveComparison(tokens, i, input);
    if (comparison) {
      result.push(comparison.particle, comparison.operator);
      i = comparison.last;
      continue;
    }
    const boundary = temporalGovernorBoundary(tokens, i, input);
    if (boundary) {
      result.push(...boundary);
      i++;
      continue;
    }
    let prefix = THAI_GRAMMAR_PREFIXES.find((candidate) =>
      token.lower.startsWith(candidate) && token.lower.length > candidate.length
    );
    // A word breaker can keep the medication filler attached to its verb.
    // Split only an otherwise unknown compound with a registered dose head.
    if (!prefix && token.lower.endsWith("ยา")) {
      const head = token.lower.slice(0, -2);
      const canonical = canonicalLocaleLexeme(head);
      if (canonical && getMedicationInstructionAction(canonical)?.definesDose) prefix = head;
    }
    if (!prefix) {
      // ICU may join the end of a registered nominal to the next Until
      // linker. Refine that pair only; other relation owners stay unchanged.
      const suffix = THAI_UNTIL_RELATION_SUFFIXES.find(candidate =>
        token.lower.endsWith(candidate) && token.lower.length > candidate.length &&
        isKnownThaiDomainTerm(token.lower.slice(0, -candidate.length)));
      if (suffix) prefix = token.lower.slice(0, -suffix.length);
    }
    if (!prefix) {
      result.push(token);
      continue;
    }
    const remainder = token.lower.slice(prefix.length);
    const remainderCanonical = canonicalLocaleLexeme(remainder);
    if (!isKnownThaiDomainTerm(remainder) && !remainderCanonical) {
      result.push(token);
      continue;
    }
    const splitAt = token.sourceStart + prefix.length;
    result.push({
      ...token,
      surfaceIndices: [...token.surfaceIndices],
      original: token.original.slice(0, prefix.length),
      lower: prefix,
      canonical: canonicalLocaleLexeme(prefix),
      sourceEnd: splitAt,
      sourceText: token.original.slice(0, prefix.length),
      derived: true
    });
    result.push({
      ...token,
      surfaceIndices: [...token.surfaceIndices],
      original: token.original.slice(prefix.length),
      lower: remainder,
      canonical: remainderCanonical,
      sourceStart: splitAt,
      sourceText: token.original.slice(prefix.length),
      derived: true
    });
  }
  return result;
}

function thaiSlashStartBefore(tokens: readonly LexToken[], end: number): number | undefined {
  if (tokens[end - 2]?.original === "/") return end - 3;
  if (tokens[end - 1]?.original.startsWith("/") || tokens[end - 2]?.original.endsWith("/")) return end - 2;
  return undefined;
}

// A Thai range word can share a token with either or both numbers.
// Keep the original head attached until the existing endpoint reader
// verifies it. A bare relation (จนถึง5) is not a numeric boundary.
const thaiRangeWords = Array.from(RANGE_CONNECTORS).filter(word => /^[ก-๏]+$/u.test(word));

function separateThaiRangeWord(tokens: LexToken[], index: number, input: string): number {
  const token = tokens[index];
  if (token?.kind !== LexKind.Word) return 0;
  for (const connector of thaiRangeWords) {
    const at = token.original.indexOf(connector);
    if (at < 0 || token.original === connector) continue;
    const start = token.sourceStart + at, end = start + connector.length;
    const left = at ? fragmentToken(token, input, token.sourceStart, start) : tokens[index - 1];
    const right = end < token.sourceEnd ? fragmentToken(token, input, end, token.sourceEnd) : tokens[index + 1];
    if (!left || right?.kind !== LexKind.Number) continue;
    if (left.kind !== LexKind.Number) {
      const attached = ATTACHED_THAI_NUMERAL.exec(left.original);
      if (!attached || !registeredThaiTerm(tokens, at ? index : index - 1, input, attached[1])) continue;
    }
    const pieces = [fragmentToken(token, input, start, end)];
    if (at) pieces.unshift(left);
    if (end < token.sourceEnd) pieces.push(right);
    tokens.splice(index, 1, ...pieces);
    return pieces.length - 1;
  }
  return 0;
}

/** Fold only the newly emitted numeric daughters. A fraction waits for its
 * clinical unit, so date-shaped slash runs keep their source boundaries. */
function appendThaiQuantityToken(result: LexToken[], token: LexToken, input: string): void {
  // A platform cut can land inside the digits between two genuine
  // clinical units ("เม็ด1|5 นาที"). Recover one complete numeral from
  // its physical source, never from two whitespace-separated numbers.
  const hi=result.length, last=result[hi-1], penultimate=result[hi-2];
  if(last?.kind===LexKind.Number&&penultimate?.kind===LexKind.Number&&penultimate.sourceEnd===last.sourceStart&&
     isClinicalNumericUnit(canonicalLocaleLexeme(token.lower)??normalizeUnit(token.lower))){
    let lo=hi-1;
    while(lo>0&&result[lo-1].kind===LexKind.Number&&result[lo-1].sourceEnd===result[lo].sourceStart)lo--;
    const first=result[lo],left=result[lo-1];
    if(left&&left.sourceEnd===first.sourceStart&&isClinicalNumericUnit(canonicalLocaleLexeme(left.lower)??normalizeUnit(left.lower))){
      const digits=input.slice(first.sourceStart,last.sourceEnd),value=/^[0-9๐-๙]+$/u.test(digits)?medicationNumberValue(digits):undefined;
      if(value!==undefined){
        const combined=fragmentToken(first,input,first.sourceStart,last.sourceEnd,value);
        const indices=new Set<number>();for(let j=lo;j<hi;j++)for(const ix of result[j].surfaceIndices)indices.add(ix);
        combined.surfaceIndices=Array.from(indices);result.splice(lo,hi-lo,combined);
      }
    }
  }
  result.push(token);
  const end = result.length;
  let start: number;
  if (result[end - 2]?.original === ".") {
    const point = result[end - 2];
    // ICU separates the point from a compact leading decimal. The existing
    // per-dose phrase licenses it; a period after an ordinary word does not.
    const leading = THAI_PHRASES.some(phrase => phrase.canonical === "per-dose" &&
      input.endsWith(phrase.parts.join(""), point.sourceStart));
    const value = leading && point.sourceEnd === token.sourceStart
      ? medicationNumberValue(input.slice(point.sourceStart, token.sourceEnd)) : undefined;
    if (value !== undefined) {
      const numeric = fragmentToken(point, input, point.sourceStart, token.sourceEnd, value);
      numeric.surfaceIndices = [...new Set([...point.surfaceIndices, ...token.surfaceIndices])];
      result.splice(end - 2, 2, numeric);
      return;
    }
    start = end - 3;
  }
  else if (result[end - 3]?.original === "." && DOSE_UNIT_CANONICALS.has(
      (DEFAULT_UNIT_SYNONYMS[token.lower] ?? token.canonical ?? canonicalLocaleLexeme(token.lower) ?? token.lower).toLowerCase())) {
    const head = result[end - 4], point = result[end - 3], digits = result[end - 2];
    const contiguous = head && head.sourceEnd === point.sourceStart && point.sourceEnd === digits.sourceStart;
    let action = contiguous
      ? getMedicationInstructionAction(head.canonical ?? canonicalLocaleLexeme(head.lower) ?? head.lower) : undefined;
    if (contiguous && !action) {
      const matchesHead = (phrase: LocalePhrase) => phraseMatches(result, end - 3 - phrase.parts.length, phrase);
      const phrase = DECLARATIVE_LOCALE_PHRASES.find(matchesHead) ?? THAI_PHRASES.find(matchesHead);
      if (phrase) action = getMedicationInstructionAction(phrase.canonical);
    }
    // A registered dose head and the following dose unit license this compact
    // leading decimal. A sentence period before independent advice stays separate.
    const value = action?.acceptsAmount && action.definesDose
      ? medicationNumberValue(input.slice(point.sourceStart, digits.sourceEnd)) : undefined;
    if (value === undefined) return;
    const numeric = fragmentToken(point, input, point.sourceStart, digits.sourceEnd, value);
    numeric.surfaceIndices = [...new Set([...point.surfaceIndices, ...digits.surfaceIndices])];
    result.splice(end - 3, 2, numeric);
    return;
  }
  else {
    const slash = thaiSlashStartBefore(result, end - 1);
    // A fused lower denominator + connector + upper number is not a final
    // fraction. Expose the range first; each endpoint then owns its slash.
    const directStart = slash !== undefined && result[end - 2]?.kind === LexKind.Word &&
      thaiRangeWords.some(word => result[end - 2].original.includes(word)) ? undefined : slash;
    let upper = directStart ?? end - 2;
    const fraction = directStart !== undefined || result[upper]?.fractionNumeral;
    // Only a preceding cardinal makes the final fraction part of a mixed
    // endpoint. An immediately preceding connector belongs to the range.
    let rangeIndex = fraction && result[upper - 1]?.kind === LexKind.Number ? upper - 2 : upper - 1;
    const range = result[rangeIndex];
    let hasRange = range && RANGE_CONNECTORS.has(range.canonical ?? range.lower);
    if (!fraction && !hasRange) {
      const word = result[upper];
      if (word?.kind === LexKind.Number) {
        if (range?.kind !== LexKind.Word || !thaiRangeWords.some(c => range.original.endsWith(c))) return;
      } else if (word?.kind !== LexKind.Word || !/[0-9๐-๙]$/u.test(word.original)) return;
    }
    const unit = normalizeUnit(token.canonical ?? token.lower) ?? canonicalLocaleLexeme(token.lower) ?? token.lower;
    if (!isClinicalNumericUnit(unit)) return;
    let unitIndex = end - 1;
    if (!hasRange) {
      const added = separateThaiRangeWord(result, upper, input) || separateThaiRangeWord(result, rangeIndex, input);
      if (added) {
        unitIndex += added;
        upper += added;
        rangeIndex = fraction && result[upper - 1]?.kind === LexKind.Number ? upper - 2 : upper - 1;
        hasRange = true;
      }
    }
    // Complete the right endpoint first so the connector's index stays valid.
    const doseUnit = DOSE_UNIT_CANONICALS.has(unit.toLowerCase());
    if (!hasRange || fraction) completeThaiNumericEndpoint(result, upper, unitIndex, input, doseUnit);
    if (hasRange && result[rangeIndex + 1]?.kind === LexKind.Number) {
      const lower = thaiSlashStartBefore(result, rangeIndex);
      if (lower === undefined || doseUnit)
        completeThaiNumericEndpoint(result, lower ?? rangeIndex - 1, rangeIndex, input, doseUnit);
    }
    return;
  }
  const numeric = thaiNumericTokenAt(result, start, input);
  if (!numeric) return;
  result.length = start;
  result.push(numeric);
}

/** A leading numeral can leave a whole run outside script segmentation.
 * Use the registered word boundaries only when the initial words name
 * a clinical unit or a registered countable Object/Container. This is a
 * token boundary, not a declaration that the number is a medication dose. */
function segmentedQuantityAt(token: LexToken, input: string, options?: ParseOptions): LexToken[] | undefined {
  if (token.kind !== LexKind.Word || !/^[0-9.]/u.test(token.original)) return undefined;
  const number = /^(?:[0-9]+\/[0-9]+|[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?=[\u0E00-\u0E7F])/u.exec(token.original);
  if (!number) return undefined;
  const value = medicationNumberValue(number[0]);
  if (value === undefined) return undefined;
  const suffix = token.original.slice(number[0].length);
  if (isClinicalNumericUnit(canonicalLocaleLexeme(suffix) ?? normalizeUnit(suffix))) return undefined;
  const words = scanSurfaceTokens(suffix);
  if (!words.length) return undefined;
  const start = token.sourceStart + number[0].length;
  const pieces: LexToken[] = [];
  for (const word of words) pieces.push(fragmentToken(token, input, start + word.start, start + word.end));
  if (!options?.unitMap || !declaredDoseUnitAt({ tokens: pieces, options }, 0, true)) {
    const head = knownDomainCompoundAt(pieces, 0, input, options)?.token ?? pieces[0];
    if (!isClinicalNumericUnit(canonicalLocaleLexeme(head.lower) ?? normalizeUnit(head.lower))) {
      const noun=resolveMedicationInstructionConcept(head.original,options);
      if(noun?.role!=="object"&&noun?.role!=="container"&&
         !(pieces.length>=2&&relationHasGrammarFeature(resolveActionRelationSurface(pieces[0].lower),"conditionalTail")))return undefined;
    }
  }
  const output = [fragmentToken(token, input, token.sourceStart, start, value)];
  for (let i = 0; i < pieces.length; i++) {
    const parts = splitThaiCompactNumericToken(pieces, i, input);
    if (parts) output.push(...parts);
    else output.push(pieces[i]);
  }
  return output;
}

// The same complete suffix is required whether or not its first
// word shares a surface token with the clock.
function clockSuffixMatches(
  tokens: readonly LexToken[], start: number, first: LexToken, suffix: readonly string[]
): boolean {
  if (start + suffix.length > tokens.length) return false;
  for (let offset = 0; offset < suffix.length; offset++) {
    const member = offset ? tokens[start + offset] : first;
    if (member.original.toLowerCase() !== suffix[offset] && (member.canonical ?? member.lower) !== suffix[offset])
      return false;
  }
  return true;
}

function governsClock(lead: string): boolean {
  const relation = resolveActionRelationSurface(lead);
  return CLOCK_LEAD_TOKENS.has(lead) || relation === "before" || relation === "after";
}

function attachedClockParts(tokens: readonly LexToken[], index: number, input: string): LexToken[] | undefined {
  const token = tokens[index];
  if (token.kind !== LexKind.Word || token.canonical) return;
  const digit = token.original.search(/[0-9๐-๙]/u);
  if (digit < 0) return;
  // A relative governor can be fused to a whole hour. The same
  // registered suffix is required whether attached or separated.
  const start = token.sourceStart + digit;
  const prefix = token.lower.slice(0, digit);
  if (prefix && !governsClock(canonicalLocaleLexeme(prefix) ?? prefix)) return;
  const lead = digit ? fragmentToken(token, input, token.sourceStart, start) : undefined;
  if (lead && /^[0-9๐-๙]{1,2}$/u.test(token.original.slice(digit)) && tokens[index + 1] &&
      fixedLexicalClockSuffixSequences.some(parts =>
      clockSuffixMatches(tokens, index + 1, tokens[index + 1], parts)))
    return [lead, fragmentToken(token, input, start, token.sourceEnd)];
  for (const suffix of fixedLexicalClockSuffixSequences) {
    if (!token.lower.endsWith(suffix[0])) continue;
    const boundary = token.sourceEnd - suffix[0].length;
    const unit = fragmentToken(token, input, boundary, token.sourceEnd);
    if (!clockSuffixMatches(tokens, index, unit, suffix)) continue;
    const time = fragmentToken(token, input, start, boundary);
    unit.clockSuffixLength = suffix.length;
    if (parseClockAt([time, unit, ...tokens.slice(index + 1, index + suffix.length)], 0))
      return lead ? [lead, time, unit] : [time, unit];
  }
  return undefined;
}

// The segmenter may put the connector on either clock, or retain the
// entire chain in one word. Expose the separator at its actual extent.
// The grammar still has to distinguish a Clock from a measured Amount.
function attachedClockConnector(
  tokens: readonly LexToken[], index: number, previous: readonly LexToken[] | undefined, input: string
): LexToken[] | undefined {
  const token = tokens[index];
  if (token.kind !== LexKind.Word || token.canonical || token.lower.length < 2) return;
  const before = previous ?? tokens, count = previous ? previous.length : index;
  if (before[count - 1]?.kind !== LexKind.Number && !/[0-9๐-๙]/u.test(token.original)) return;
  for (const connector of RANGE_CONNECTORS) {
    const at = token.lower.indexOf(connector);
    if (at < 0 || token.lower === connector) continue;
    const start = token.sourceStart + at, end = start + connector.length;
    const right = end < token.sourceEnd ? fragmentToken(token, input, end, token.sourceEnd) : undefined;
    if (!/^[0-9๐-๙]/u.test((right ?? tokens[index + 1])?.original ?? "")) continue;
    const tail = right ? attachedClockParts([right], 0, input) : undefined;
    if (right && !tail) continue;
    const prefix = at ? fragmentToken(token, input, token.sourceStart, start) : undefined;
    let head = prefix && attachedClockParts([prefix], 0, input);
    if (!head) {
      // A separate numeral can already have been emitted. Only an
      // independently licensed clock suffix can complete that numeral.
      const unit = prefix ?? before[count - 1];
      const number = before[count - (prefix ? 1 : 2)];
      if (!number || !unit || !fixedLexicalClockSuffixSequences.some(parts =>
          parts.length === 1 && clockSuffixMatches([unit], 0, unit, parts))) continue;
      const suffix = { ...unit, clockSuffixLength: 1 };
      if (parseClockAt([number, suffix], 0)?.tokens.length !== 2) continue;
      head = prefix ? [suffix] : [];
    }
    return [...head, fragmentToken(token, input, start, end), ...(tail ?? [])];
  }
  return;
}

// Numeric segmentation may leave a suffix joined to its connector
// immediately before a separately segmented medication amount.
function splitClockLinks(tokens: LexToken[], input: string): LexToken[] {
  let result: LexToken[] | undefined;
  for (let index = 0; index < tokens.length; index++) {
    const parts = attachedClockConnector(tokens, index, result, input);
    if (parts) (result ??= tokens.slice(0, index)).push(...parts);
    else if (result) result.push(tokens[index]);
  }
  return result ?? tokens;
}

// A connector between two clocks may be grouped with the hour on
// its right, or with the neighbouring fields of both clocks. Keep it
// independent so each field can be read up to its actual boundary.
function splitThaiClockConnectors(tokens: readonly LexToken[], input: string): readonly LexToken[] {
  let result: LexToken[] | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], colon = tokens[i + 1];
    // A surface may already contain both clocks. Keep decimal quantities
    // intact and split only a licensed link between colon-delimited fields.
    if (token.kind === LexKind.Word && !token.canonical && token.original.includes(":")) {
      const clock = /(?:^|[^0-9๐-๙:.])([0-9๐-๙]{1,2}:[0-9๐-๙]{2}(?::[0-9๐-๙]{2})?)([^0-9๐-๙:.\s]+)(?=[0-9๐-๙]{1,2}:[0-9๐-๙]{2}(?::[0-9๐-๙]{2})?(?![0-9๐-๙:.]))/gu;
      let start = token.sourceStart;
      for (let match; (match = clock.exec(token.original));) {
        const connector = canonicalLocaleLexeme(match[2]) ?? match[2];
        if (RANGE_CONNECTORS.has(connector) || ACTION_COORDINATION_CONNECTORS.has(connector)) {
          const stop = token.sourceStart + clock.lastIndex;
          result ??= tokens.slice(0, i);
          result.push(fragmentToken(token, input, start, stop - match[2].length),
            fragmentToken(token, input, stop - match[2].length, stop));
          start = stop;
        }
        clock.lastIndex--;
      }
      if (start !== token.sourceStart) {
        result!.push(fragmentToken(token, input, start, token.sourceEnd));
        continue;
      }
    }
    const fields = colon?.original === ":" && colon.sourceStart === token.sourceEnd &&
      token.kind === LexKind.Word && !token.canonical &&
      /^([0-9๐-๙]*)([^0-9๐-๙]+)([0-9๐-๙]{1,2})$/u.exec(token.original);
    const link = fields && (canonicalLocaleLexeme(fields[2]) ?? fields[2]);
    // A registered governor and a directly attached hour are separate
    // lexemes. Keep their original offsets for the ordinary clock reader.
    if (fields && link && (RANGE_CONNECTORS.has(link) || ACTION_COORDINATION_CONNECTORS.has(link) ||
        !fields[1] && governsClock(link))) {
      const start = token.sourceStart + fields[1].length, stop = start + fields[2].length;
      result ??= tokens.slice(0, i);
      if (fields[1]) result.push(fragmentToken(token, input, token.sourceStart, start));
      result.push(fragmentToken(token, input, start, stop), fragmentToken(token, input, stop, token.sourceEnd));
    } else if (result) result.push(token);
  }
  return result ?? tokens;
}

/** The surface scanner may separate Thai clock digits at a colon, or
 * leave the last digits attached to a suffix. Preserve the source and let
 * the shared clock reader validate the complete canonical token. */
function thaiDigitClockAt(
  tokens: readonly LexToken[], start: number, input: string
): { clock: LexToken; end: number; suffix?: LexToken; condition?: LexToken[] } | undefined {
  const first = tokens[start];
  if (!/^[0-9๐-๙]/u.test(first.original) || first.canonical || first.invalidFraction) return;
  const at = first.sourceStart;
  // Keep all colon-delimited fields in one token, including excess
  // digits or fields. Only the clock reader licenses a time value.
  const matched = /^[0-9๐-๙]{1,2}(?::[0-9๐-๙]+|\.[0-9๐-๙]{2})(?::[0-9๐-๙]+)*(?:\.[0-9๐-๙]+)?(?![0-9๐-๙:]|\.[0-9๐-๙])/u.exec(input.slice(at));
  if (!matched) return;
  const stop = at + matched[0].length;
  // Thai's clock and the following predicate may be one surface token
  // with ASCII digits, or several surface fragments with Thai digits.
  const tail = matched[0].includes(":") && /[ก-ฮ]/u.test(input[stop] ?? "");
  const ascii = !/[๐-๙]/u.test(matched[0]);
  const joinedAscii = ascii && tail && first.sourceEnd > stop;
  if (ascii && !joinedAscii) {
    const previous = tokens[start - 1];
    if (!previous || previous.sourceEnd !== at) return;
    // A word breaker can split the individual digits of an hour after
    // a clock lead. Join the contiguous colon fields before interpreting
    // the first digit as a separate amount.
    const hourEnd = at + matched[0].search(/[:.]/u);
    if (first.sourceEnd < hourEnd && input[hourEnd] === ":") {
      const lead = previous.canonical ?? canonicalLocaleLexeme(previous.lower) ?? previous.lower;
      if (!governsClock(lead)) return;
    } else if (!first.derived || !previous.derived || first.sourceEnd !== hourEnd ||
        !previous.surfaceIndices.some(i => first.surfaceIndices.indexOf(i) >= 0)) return;
  }
  let end = start;
  while (end < tokens.length && tokens[end].sourceEnd < stop) end++;
  for (let index = start + 1; index <= end && index < tokens.length; index++)
    if (tokens[index].canonical || tokens[index].invalidFraction || tokens[index].sourceStart !== tokens[index - 1].sourceEnd) return;
  const last = tokens[end];
  if (!last || last.sourceStart >= stop) return;
  let suffix: LexToken | undefined, condition: LexToken[] | undefined;
  const attached = last.sourceEnd > stop;
  if (attached || !matched[0].includes(":")) {
    const cursor = attached ? end : end + 1;
    const unit = attached ? fragmentToken(last, input, stop, last.sourceEnd) : tokens[cursor];
    const previous = tokens[start - 1];
    const lead = previous && (previous.canonical ?? canonicalLocaleLexeme(previous.lower) ?? previous.lower);
    const ledPoint = !attached && lead !== undefined && CLOCK_LEAD_TOKENS.has(lead);
    const connector = attached && matched[0].includes(":") && unit &&
      ACTION_COORDINATION_CONNECTORS.has(canonicalLocaleLexeme(unit.lower) ?? unit.lower);
    if (tail && attached && unit) {
      const words = scanSurfaceTokens(unit.original);
      if (words.length && relationHasGrammarFeature(resolveActionRelationSurface(words[0].lower), "conditionalTail")) {
        condition = [];
        for (const part of words) condition.push(fragmentToken(last, input, stop + part.start, stop + part.end));
      }
    }
    if (joinedAscii && !condition) return;
    if (!condition && !ledPoint && (!unit || !connector && !fixedLexicalClockSuffixSequences.some(parts =>
        clockSuffixMatches(tokens, cursor, unit, parts)))) return;
    if (attached && !condition) suffix = unit;
  }
  const clock = fragmentToken(first, input, at, stop);
  clock.canonical = matched[0].replace(/[๐-๙]/gu, digit => String(digit.charCodeAt(0) - 0x0e50));
  clock.kind = LexKind.TimeLike;
  clock.value = undefined;
  // A colon-delimited numeral is one lexical item even if its time
  // value is invalid. Only parseClockAt licenses a clock reading. Dotted
  // decimals retain their quantity reading unless a full clock is licensed.
  if ((condition || !matched[0].includes(":")) && !parseClockAt([clock], 0)) return;
  for (let index = start + 1; index <= end; index++) {
    for (const surface of tokens[index].surfaceIndices)
      if (clock.surfaceIndices.indexOf(surface) < 0) clock.surfaceIndices.push(surface);
  }
  return { clock, suffix, condition, end: end + 1 };
}

// A numeral can keep the whole clock and later words in one surface
// token. Segment the remaining runs with the registered word breaker.
function splitDaypartHours(tokens: readonly LexToken[], input: string): readonly LexToken[] {
  const result: LexToken[] = [];
  const pattern = /[0-9๐-๙]{1,2}(?:[.:][0-9๐-๙]{2}(?::[0-9๐-๙]{2})?)?โมง(?:เช้า|เย็น)?/gu;
  for (const token of tokens) {
    if (token.kind !== LexKind.Word || token.canonical || token.invalidFraction || token.original.indexOf("โมง") < 0) {
      result.push(token);
      continue;
    }
    let at = token.sourceStart;
    const segment = (end: number) => {
      if (at === end) return;
      for (const word of scanSurfaceTokens(input.slice(at, end)))
        result.push(fragmentToken(token, input, at + word.start, at + word.end));
    };
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(token.original))) {
      const start = token.sourceStart + match.index;
      if (start && /[0-9๐-๙:./]/u.test(input[start - 1])) continue;
      segment(start);
      at = start + match[0].length;
      result.push(fragmentToken(token, input, start, at));
    }
    if (at === token.sourceStart) result.push(token);
    else segment(token.sourceEnd);
  }
  return result;
}

// A daypart can qualify an hour, whether the word breaker attached
// the hour marker or split it. Leave a bare marker and ambiguous
// early-hour numbering open. The common clock grammar checks minutes.
function daypartClockAt(tokens: readonly LexToken[], start: number, input: string) {
  const first = tokens[start];
  if (first.invalidFraction || first.canonical || !/^[0-9๐-๙]/u.test(first.original)) return;
  const at = first.sourceStart;
  if (at && /[0-9๐-๙:./]/u.test(input[at - 1])) return;
  const match = /^([0-9๐-๙]{1,2})([:.][0-9๐-๙]{2}(?::[0-9๐-๙]{2})?)?[ \t]*โมง[ \t]*(เช้า|เย็น)/u.exec(input.slice(at));
  if (!match) return;
  const stop = at + match[0].length;
  if (/^[ \t]*(?:ครึ่ง|[0-9๐-๙]+[ \t]*นาที)/u.test(input.slice(stop))) return;
  let last = start;
  while (last + 1 < tokens.length && tokens[last].sourceEnd < stop) last++;
  if (tokens[last].sourceEnd !== stop) return;
  const hour = medicationNumberValue(match[1]);
  if (hour === undefined) return;
  const morning = match[3] === "เช้า";
  if (morning ? hour < 6 || hour > 11 : hour < 4 || hour > 6) return;
  const rest = match[2]?.replace(/[๐-๙]/gu, d => String(d.charCodeAt(0) - 0x0e50)) ?? "";
  const clock = mergeSourceSpan(tokens, start, last, input, hour + rest + (morning ? "am" : "pm"));
  clock.kind = LexKind.TimeLike;
  if (parseClockAt([clock], 0)) return { clock, last };
}

function splitThaiQuantityTokens(
  tokens: readonly LexToken[], input: string, options?: ParseOptions, clockSuffixProbe = false
): LexToken[] {
  if (!tokens.length) return [];
  // Bound only the presence checks. Token construction still uses absolute
  // source positions against the full instruction supplied by the caller.
  const window = clockSuffixProbe ? input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd) : input;
  const hasDaypartClock = /โมง[ \t]*(?:เช้า|เย็น)/u.test(window);
  if (hasDaypartClock) tokens = splitDaypartHours(tokens, input);
  const hasDigitClock = window.includes(":") || /[๐-๙]/u.test(window) && window.includes(".");
  if (hasDigitClock) tokens = splitThaiClockConnectors(tokens, input);
  const result: LexToken[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const hour = hasDaypartClock && daypartClockAt(tokens, index, input);
    if (hour) {
      result.push(hour.clock);
      index = hour.last;
      continue;
    }
    const selected = hasDigitClock && thaiDigitClockAt(tokens, index, input);
    if (selected) {
      result.push(selected.clock);
      if (selected.suffix) result.push(selected.suffix);
      else if (selected.condition) result.push(...selected.condition);
      index = selected.end - 1;
      continue;
    }
    const numericParts = attachedClockParts(tokens, index, input) ?? segmentedQuantityAt(token, input, options) ??
      splitThaiCompactNumericToken(tokens, index, input);
    if (numericParts) {
      for (const part of numericParts) appendThaiQuantityToken(result, part, input);
      continue;
    }
    const prefix = token.kind !== LexKind.Word ? undefined : token.lower.startsWith("ละ") ? "ละ" :
      token.lower.startsWith("ครึ่ง") ? "ครึ่ง" : undefined;
    if (!prefix || token.lower.length === prefix.length) {
      appendThaiQuantityToken(result, token, input);
      continue;
    }
    const unitSurface = token.lower.slice(prefix.length);
    const canonicalUnit = canonicalLocaleLexeme(unitSurface) ?? normalizeUnit(unitSurface);
    if (!canonicalUnit || !DOSE_UNIT_CANONICALS.has(canonicalUnit.toLowerCase())) {
      appendThaiQuantityToken(result, token, input);
      continue;
    }
    const splitAt = token.sourceStart + prefix.length;
    appendThaiQuantityToken(result, fragmentToken(token, input, token.sourceStart, splitAt), input);
    const unit = fragmentToken(token, input, splitAt, token.sourceEnd);
    unit.canonical = canonicalUnit;
    appendThaiQuantityToken(result, unit, input);
  }
  return result;
}

const THAI_EXCLUDED_WEEKDAY = new RegExp("^เว้น\\s*วัน\\s*(" +
  Object.keys(DAY_OF_WEEK_TOKENS).filter(key => /^[\u0E00-\u0E7F]/u.test(key))
    .sort((a, b) => b.length - a.length).map(key => key.replace(/\./gu, "\\.")).join("|") + ")", "u");

/** ICU may split inside the short exclusion cue. The registered weekday
 * licenses these two lexical constituents; source boundaries remain exact. */
function excludedWeekdayAt(tokens: readonly LexToken[], start: number, input: string):
  { tokens: LexToken[]; length: number } | undefined {
  const first = tokens[start];
  if (!input.startsWith("เว้น", first.sourceStart)) return undefined;
  const match = THAI_EXCLUDED_WEEKDAY.exec(input.slice(first.sourceStart));
  if (!match) return undefined;
  const end = first.sourceStart + match[0].length;
  let last = start;
  while (last + 1 < tokens.length && tokens[last].sourceEnd < end) last++;
  if (tokens[last].sourceEnd !== end) return undefined;
  const span = mergeSourceSpan(tokens, start, last, input);
  const cueEnd = first.sourceStart + "เว้น".length;
  const dayStart = cueEnd + input.slice(cueEnd, end).search(/\S/u);
  const cue = { ...fragmentToken(span, input, first.sourceStart, cueEnd), canonical: "except" };
  const day = { ...fragmentToken(span, input, dayStart, end), canonical: DAY_OF_WEEK_TOKENS[match[1]] };
  return { tokens: [cue, day], length: last - start + 1 };
}

const THAI_COMPOUND_TOKEN_LIMIT = 8;

// The iteration mark can be separated from its word by whitespace,
// including when a numeral is still attached to the mark.
function joinsThaiCompound(previous: LexToken, current: LexToken, input: string, word = current.original): boolean {
  return previous.sourceEnd === current.sourceStart ||
    word === "ๆ" && /^\s*$/u.test(input.slice(previous.sourceEnd, current.sourceStart));
}

function thaiCompoundSpelling(input: string, start: number, end: number): string {
  return input.slice(start, end).replace(/\s+ๆ/gu, "ๆ");
}

function knownDomainCompoundAt(
  tokens: readonly LexToken[],
  start: number,
  input: string,
  options?: ParseOptions
): { token: LexToken; length: number } | undefined {
  const first = tokens[start];
  if (!first || first.kind !== LexKind.Word || !/[\u0E00-\u0E7F]/.test(first.original)) {
    return undefined;
  }
  let bestEnd = -1;
  let bestIsSymptom = false;
  const maxEnd = Math.min(tokens.length - 1, start + THAI_COMPOUND_TOKEN_LIMIT - 1);
  for (let end = start + 1; end <= maxEnd; end += 1) {
    const previous = tokens[end - 1];
    const current = tokens[end];
    if (!current || current.kind !== LexKind.Word || !joinsThaiCompound(previous, current, input)) break;
    const sourceText = thaiCompoundSpelling(input, first.sourceStart, current.sourceEnd);
    if (isKnownThaiDomainTerm(sourceText)) {
      bestEnd = end;
      bestIsSymptom = Boolean(DEFAULT_SYMPTOM_DEFINITIONS[sourceText.toLowerCase()]);
    } else if (bestIsSymptom) {
      // A shorter stock symptom must not swallow the beginning of a longer
      // registered anatomy. Keep the symptom and complete site as daughters.
      for (let split = start + 1; split <= bestEnd; split++) {
        const head = input.slice(first.sourceStart, tokens[split - 1].sourceEnd).toLowerCase();
        const site = input.slice(tokens[split].sourceStart, current.sourceEnd).toLowerCase();
        if (!DEFAULT_SYMPTOM_DEFINITIONS[head] || !DEFAULT_BODY_SITE_SNOMED[site]?.coding?.code) continue;
        return {
          token: mergeSourceSpan(tokens, start, split - 1, input, canonicalLocaleLexeme(head)),
          length: split - start
        };
      }
    }
  }
  if (bestEnd < 0) {
    return undefined;
  }
  const sourceText = thaiCompoundSpelling(input, first.sourceStart, tokens[bestEnd].sourceEnd).toLowerCase();
  const canonical = canonicalLocaleLexeme(sourceText);
  // A complete registered product noun owns its medication prefix. A
  // longer verb alias cannot consume that prefix and expose the noun's
  // administration-like suffix as another positive imperative.
  if (canonical && getMedicationInstructionAction(canonical) &&
      canonicalLocaleLexeme(tokens[bestEnd].lower) === "product") {
    let signed = isMedicationWithholdingHeadCandidate(getMedicationInstructionAction(canonical), false);
    for (let from = start - 1; !signed && from >= 0 && bestEnd - from < THAI_COMPOUND_TOKEN_LIMIT; from--) {
      if (!joinsThaiCompound(tokens[from], tokens[from + 1], input)) break;
      const alias = thaiCompoundSpelling(input, tokens[from].sourceStart, tokens[bestEnd].sourceEnd);
      signed = isMedicationWithholdingHeadCandidate(getMedicationInstructionAction(canonicalLocaleLexeme(alias) ?? alias), false);
    }
    const nominalStart = tokens[bestEnd];
    const shortHead=thaiCompoundSpelling(input,first.sourceStart,tokens[bestEnd-1].sourceEnd);
    const sameHead=canonicalLocaleLexeme(shortHead)===canonical;
    // A pharmaceutical form can itself start with the medication noun.
    // Consult the same registered spellings (including caller overrides)
    // while the actual source remains a prefix. The dictionary bounds the
    // lookahead; this does not admit an Action, product or any quantity.
    if(sameHead)for(let at=bestEnd+1;at<tokens.length;at++){
      if(tokens[at].kind!==LexKind.Word||!joinsThaiCompound(tokens[at-1],tokens[at],input))break;
      const spelling=thaiCompoundSpelling(input,nominalStart.sourceStart,tokens[at].sourceEnd);
      const status=medicationInstructionConceptSurfaceState(spelling,options);
      if(!status)break;
      if(status===2&&resolveMedicationInstructionConcept(spelling,options)?.measuredProductForm)
        return {token:mergeSourceSpan(tokens,start,bestEnd-1,input,canonical),length:bestEnd-start};
    }
    const references=sameHead?getAdviceLocaleAdapter("th").medicationConditions?.medicationTargetReferences:undefined;
    for (let at = bestEnd + 1; (signed || references) && at < Math.min(tokens.length, bestEnd + THAI_COMPOUND_TOKEN_LIMIT); at++) {
      if (tokens[at].kind !== LexKind.Word || !joinsThaiCompound(tokens[at - 1], tokens[at], input)) break;
      const next = thaiCompoundSpelling(input, nominalStart.sourceStart, tokens[at].sourceEnd);
      // A true shorter spelling of the same Action and a complete
      // registered medication referent both keep their original extent.
      // This is a lexical cut, not evidence for a new Action or medication.
      if(references?.has(next))return {token:mergeSourceSpan(tokens,start,bestEnd-1,input,canonical),length:bestEnd-start};
      if(!signed)continue;
      const meaning = DECLARATIVE_THAI_CANONICAL[next];
      if (meaning && getMedicationInstructionConcept(meaning)) return undefined;
      if (at === bestEnd + 1 && LOCALE_PHRASES_BY_FIRST_WORD.get(nominalStart.lower)?.some(phrase =>
        (DOSE_UNIT_CANONICALS.has(phrase.canonical) || getMedicationInstructionConcept(phrase.canonical)) &&
        phraseMatches(tokens, bestEnd, phrase))) return undefined;
    }
  }
  if (bestEnd === start + 1 && canonical && canonicalLocaleLexeme(first.lower) === canonical &&
      getMedicationInstructionAction(canonical) && LOCALE_PHRASES_BY_FIRST_WORD.get(tokens[bestEnd].lower)?.some(
        phrase => DOSE_UNIT_CANONICALS.has(phrase.canonical) && phraseMatches(tokens, bestEnd, phrase))) {
    // Leave the shorter verb for this iteration. The next token starts
    // the complete registered product, including its action-like suffix.
    return undefined;
  }
  return {
    token: mergeSourceSpan(
      tokens,
      start,
      bestEnd,
      input,
      canonical
    ),
    length: bestEnd - start + 1
  };
}

/** ICU can join an event nominal to the beginning of a following weekday.
 * Refine only that complete pair of registered constituents; whole terms and
 * already selected lexical identities keep their existing precedence. */
function temporalNominalBeforeWeekdayAt(
  tokens: readonly LexToken[], start: number, input: string
): { tokens: LexToken[]; length: number } | undefined {
  const first = tokens[start];
  if (!first || first.kind !== LexKind.Word || first.canonical ||
      isKnownThaiDomainTerm(first.lower)) return undefined;
  const head = THAI_EVENT_NOMINAL_PREFIXES.find(surface =>
    first.lower.startsWith(surface) && first.lower.length > surface.length);
  if (!head) return undefined;
  const splitAt = first.sourceStart + head.length;
  const maxEnd = Math.min(tokens.length - 1, start + 7);
  for (let end = start; end <= maxEnd; end++) {
    const token = tokens[end];
    if (token.kind !== LexKind.Word || token.canonical ||
        end > start && tokens[end - 1].sourceEnd !== token.sourceStart) break;
    const weekday = input.slice(splitAt, token.sourceEnd).toLowerCase();
    const canonical = canonicalLocaleLexeme(weekday) ?? weekday;
    if (!DAY_OF_WEEK_TOKENS[canonical]) continue;
    const span = mergeSourceSpan(tokens, start, end, input);
    return {
      tokens: [
        { ...fragmentToken(first, input, first.sourceStart, splitAt), canonical: canonicalLocaleLexeme(head) ?? head },
        { ...fragmentToken(span, input, splitAt, token.sourceEnd), canonical }
      ],
      length: end - start + 1
    };
  }
  return undefined;
}

function phraseMatches(tokens: readonly LexToken[], start: number, phrase: LocalePhrase): boolean {
  if (start + phrase.parts.length > tokens.length) {
    return false;
  }
  for (let offset = 0; offset < phrase.parts.length; offset += 1) {
    const token = tokens[start + offset];
    if (!token || token.kind !== LexKind.Word && token.kind !== LexKind.Number || token.lower !== phrase.parts[offset]) {
      return false;
    }
  }
  return true;
}

function mergePhrase(
  tokens: readonly LexToken[],
  start: number,
  phrase: LocalePhrase,
  input: string
): LexToken {
  const token = mergeSourceSpan(
    tokens,
    start,
    start + phrase.parts.length - 1,
    input,
    phrase.canonical
  );
  if (phrase.unitDenominator) token.unitDenominator = true;
  if (phrase.countedFrequency) token.countedFrequency = true;
  if (phrase.universalPeriod) token.universalPeriod = true;
  if (phrase.distributivePeriod) token.distributivePeriod = true;
  return token;
}

export interface MedicationLocaleLexeme {
  surface: string;
  canonical: string;
}

/** Parser-owned locale lexemes for bounded autocomplete/discovery surfaces. */
export function listThaiMedicationLocaleLexemes(locale: string): MedicationLocaleLexeme[] {
  const result: MedicationLocaleLexeme[] = [];
  const seen = new Set<string>();
  const add = (surface: string, canonical: string | undefined) => {
    const clean = surface.trim();
    if (!clean || !canonical || seen.has(clean)) return;
    seen.add(clean);
    result.push({ surface: clean, canonical });
  };
  for (const lexeme of getRelationLocaleSuggestionLexemes(locale)) {
    if (!/\s/u.test(lexeme.surface)) add(lexeme.surface, lexeme.canonical);
  }
  for (const entry of DECLARATIVE_LOCALE_SUGGESTIONS) {
    for (const surface of localizedConfig(entry.localeAliases, locale) ?? []) add(surface, entry.code);
  }
  if (baseLanguageTag(locale) !== "th") return result;
  for (const surface in THAI_LEXEME_ALIASES) {
    if (Object.prototype.hasOwnProperty.call(THAI_LEXEME_ALIASES, surface)) {
      add(surface, THAI_LEXEME_ALIASES[surface]);
    }
  }
  for (const surface in DECLARATIVE_THAI_CANONICAL) {
    if (Object.prototype.hasOwnProperty.call(DECLARATIVE_THAI_CANONICAL, surface)) {
      add(surface, DECLARATIVE_THAI_CANONICAL[surface]);
    }
  }
  for (const phrase of THAI_PHRASES) {
    add(phrase.parts.join(""), phrase.canonical);
  }
  return result;
}

// Keep ISO first: the shorter numeric alternative would otherwise match the
// `26-11-01` suffix of `2026-11-01` and leave the leading `20` attached.
const NUMERIC_DATE_LEXEME = /\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?/gu;

function medicationNumberValue(original: string): number | undefined {
  let normalized = "";
  let digitCount = 0;
  let numerator: number | undefined;
  for (const char of original) {
    if (char >= "0" && char <= "9") {
      normalized += char;
      digitCount += 1;
      continue;
    }
    if (char >= "๐" && char <= "๙") {
      normalized += String(char.charCodeAt(0) - "๐".charCodeAt(0));
      digitCount += 1;
      continue;
    }
    if (char === ".") {
      normalized += char;
      continue;
    }
    if (char === "/" && numerator === undefined &&
        /^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(normalized)) {
      numerator = Number(normalized);
      normalized = "";
      digitCount = 0;
      continue;
    }
    return undefined;
  }
  if (!digitCount || !/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(normalized)) return undefined;
  const denominator = Number(normalized);
  const value = numerator === undefined ? denominator : numerator / denominator;
  return Number.isFinite(value) ? value : undefined;
}

function isClinicalNumericUnit(canonical: string | undefined): boolean {
  // A counted daypart (e.g. 7คืน) supplies a numeric boundary just like
  // an elapsed unit. The timing rules decide how the count is used.
  return Boolean(canonical && (
    DOSE_UNIT_CANONICALS.has(canonical.toLowerCase()) || canonical === "times" ||
    INSTRUCTION_DURATION_UNITS.has(canonical) || DAYPART_INTERVAL_TOKENS.has(canonical)
  ));
}

// At the written unit the existing fraction reader can expose a proper
// fraction even when ICU delivered the numerator, slash and denominator
// separately. Keep any preceding whole number for the shared dose reader.
function completeThaiNumericEndpoint(
  tokens: LexToken[], start: number, end: number, input: string, doseUnit: boolean
): void {
  if (splitAttachedThaiNumeral(tokens, start, input, !doseUnit)) {
    start++;
    end++;
  }
  if (end - start > 1) {
    const numeric = thaiNumericTokenAt(tokens, start, input);
    if (numeric) tokens.splice(start, end - start, numeric);
  }
  if (doseUnit && tokens[start]?.fractionNumeral) splitAttachedThaiNumeral(tokens, start - 1, input);
}

// ICU may leave the numeral on the last word of a registered lexeme
// (รอ5 นาที, รับ|ประทาน1 เม็ด). Require both lexical neighbors so a
// product name ending in digits cannot supply a dose by itself.
function splitAttachedThaiNumeral(tokens: LexToken[], index: number, input: string, temporal = false): boolean {
  const token = tokens[index];
  if (token?.kind !== LexKind.Word) return false;
  const parts = ATTACHED_THAI_NUMERAL.exec(token.original);
  if (!parts || !(temporal && EVENT_COURSE_START_LEADS.has(parts[1])) && !registeredThaiTerm(tokens, index, input, parts[1])) return false;
  const cut = token.sourceStart + parts[1].length;
  tokens.splice(index, 1, fragmentToken(token, input, token.sourceStart, cut),
    fragmentToken(token, input, cut, token.sourceEnd));
  return true;
}

function registeredThaiTerm(
  tokens: readonly LexToken[], start: number, input: string, head: string
): boolean {
  if (KNOWN_THAI_DOMAIN_TERMS.has(head) ||
      DOSE_COMPARATOR_PREFIXES.get(head)?.some(entry => entry.words.length === 1)) return true;
  const end = tokens[start].sourceStart + head.length;
  for (let i = start - 1; i >= 0 && start - i < THAI_COMPOUND_TOKEN_LIMIT; i--) {
    const previous = tokens[i], current = tokens[i + 1];
    const word = i + 1 === start ? head : current.original;
    if (previous.kind !== LexKind.Word || !joinsThaiCompound(previous, current, input, word)) break;
    const term = thaiCompoundSpelling(input, previous.sourceStart, end);
    if (KNOWN_THAI_DOMAIN_TERMS.has(term) ||
        LOCALE_PHRASES_BY_FIRST_WORD.get(previous.lower)?.some(phrase =>
          phrase.parts.length === start - i + 1 && phrase.parts.join("") === term)) return true;
  }
  return false;
}

function hasClinicalCompactNumericNeighbor(tokens: readonly LexToken[], start: number, input: string): boolean {
  const token = tokens[start];
  const nonNumericParts = token.original
    .split(/[0-9๐-๙]+(?:\.[0-9๐-๙]+)?/u)
    .filter(Boolean);
  if (nonNumericParts.some(part => isClinicalNumericUnit(canonicalLocaleLexeme(part) ?? normalizeUnit(part)))) return true;
  const suffix = nonNumericParts[nonNumericParts.length - 1];
  if (!suffix || !token.original.endsWith(suffix) ||
      tokens[start + 1]?.sourceStart !== token.sourceEnd) return false;
  // ICU can leave the beginning of a complete registered unit attached to
  // the amount. Reuse the bounded compound lookup on that exact suffix;
  // an incomplete unit fragment never licenses numeric splitting by itself.
  const unitTokens = [fragmentToken(token, input, token.sourceEnd - suffix.length, token.sourceEnd),
    ...tokens.slice(start + 1, start + THAI_COMPOUND_TOKEN_LIMIT)];
  const compound = knownDomainCompoundAt(unitTokens, 0, input)?.token;
  return Boolean(compound && isClinicalNumericUnit(canonicalLocaleLexeme(compound.lower) ?? normalizeUnit(compound.lower)));
}

function fragmentToken(token: LexToken, input: string, start: number, end: number, value?: number): LexToken {
  const original = input.slice(start, end);
  const numericValue = value ?? medicationNumberValue(original);
  return {
    ...token,
    original,
    lower: original.toLowerCase(),
    canonical: undefined,
    kind: numericValue !== undefined ? LexKind.Number : LexKind.Word,
    value: numericValue,
    fractionNumeral: numericValue !== undefined && numericValue > 0 && numericValue < 1 &&
      /^[0-9๐-๙]+\/[0-9๐-๙]+$/u.test(original) ? true : undefined,
    low: undefined,
    high: undefined,
    sourceStart: start,
    sourceEnd: end,
    sourceText: original,
    surfaceIndices: [...token.surfaceIndices],
    derived: true
  };
}

function thaiNumericTokenAt(
  tokens: readonly LexToken[],
  index: number,
  input: string
): LexToken | undefined {
  const whole = tokens[index], separator = tokens[index + 1];
  // A registered lexical clock head has already selected this token's role.
  if (!whole || !separator || whole.kind === LexKind.TimeLike) return undefined;
  const trailingSlash = whole.original.endsWith("/");
  const leadingSlash = separator.original.startsWith("/") && separator.original.length > 1;
  const fraction = trailingSlash || leadingSlash ? separator : tokens[index + 2];
  if (!fraction) return undefined;
  const original = input.slice(whole.sourceStart, fraction.sourceEnd);
  // The caller's clinical-unit gate licenses fractions in either digit script.
  let value: number | undefined;
  let comparator: string | undefined;
  if (separator.original === ".") {
    if (whole.sourceEnd !== separator.sourceStart || separator.sourceEnd !== fraction.sourceStart)
      return undefined;
    value = medicationNumberValue(original);
  } else if (separator.original === "/" || trailingSlash || leadingSlash) {
    const numeratorText = trailingSlash ? whole.original.slice(0, -1) : whole.original;
    const denominatorText = leadingSlash ? fraction.original.slice(1) : fraction.original;
    if (!/^\s*$/u.test(input.slice(whole.sourceEnd, separator.sourceStart)) ||
        (!trailingSlash && !leadingSlash &&
          !/^\s*$/u.test(input.slice(separator.sourceEnd, fraction.sourceStart))) ||
        numeratorText.includes("/") || denominatorText.includes("/")) return undefined;
    comparator = numeratorText.match(/^(?:[<>]=?|[~≈≥≤])/u)?.[0];
    const numerator = medicationNumberValue(comparator ? numeratorText.slice(comparator.length) : numeratorText);
    const denominator = medicationNumberValue(denominatorText);
    if (numerator === undefined || denominator === undefined || denominator === 0) return undefined;
    value = numerator / denominator;
  }
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const token = fragmentToken(whole, input, whole.sourceStart, fraction.sourceEnd, value);
  if (comparator) {
    // Keep the qualifier in the numeric head consumed by the shared quantity
    // grammar; the original Thai phrase and all source spans remain intact.
    token.kind = LexKind.Word;
    token.value = undefined;
    token.canonical = comparator + value;
  } else if (separator.original !== "." && value > 0 && value < 1) {
    token.fractionNumeral = true;
  }
  token.surfaceIndices = [];
  for (const part of [whole, separator, fraction]) {
    for (const surfaceIndex of part.surfaceIndices) {
      if (token.surfaceIndices.indexOf(surfaceIndex) === -1) token.surfaceIndices.push(surfaceIndex);
    }
  }
  return token;
}

/**
 * ICU can keep a digit and its adjacent Thai word in one segment
 * (`วันละ๒ครั้ง`, `2เม็ด`). Split only the numeric run, preserving the exact
 * source offsets, so ordinary locale phrases and typed quantity rules can
 * consume the resulting daughters.
 */
function splitThaiCompactNumericToken(
  tokens: readonly LexToken[],
  start: number,
  input: string
): LexToken[] | undefined {
  const token = tokens[start];
  if (
    token.kind !== LexKind.Word ||
    !/[\u0E00-\u0E7F]/u.test(token.original) ||
    !/[0-9๐-๙]/u.test(token.original) ||
    (medicationNumberValue(token.original) === undefined &&
     !hasClinicalCompactNumericNeighbor(tokens, start, input) &&
     !/^[0-9๐-๙]+(?:\.[0-9๐-๙]+)?[-–—][0-9๐-๙]+(?:\.[0-9๐-๙]+)?$/u.test(token.original))
  ) {
    return undefined;
  }
  const output: LexToken[] = [];
  let cursor = 0;
  // Comparative prefixes and leading decimal points belong to the same
  // numeric daughter; splitting them can multiply a dose by ten.
  const numericRun = /(?:[~≈<>≥≤]=?)?(?:[0-9๐-๙]+\/[0-9๐-๙]+|[0-9๐-๙]+(?:\.[0-9๐-๙]+)?|\.[0-9๐-๙]+)/gu;
  for (
    let match = numericRun.exec(token.original);
    match;
    match = numericRun.exec(token.original)
  ) {
    const relativeStart = match.index;
    if (relativeStart > cursor) {
      output.push(fragmentToken(
        token,
        input,
        token.sourceStart + cursor,
        token.sourceStart + relativeStart
      ));
    }
    const relativeEnd = relativeStart + match[0].length;
    output.push(fragmentToken(
      token,
      input,
      token.sourceStart + relativeStart,
      token.sourceStart + relativeEnd
    ));
    cursor = relativeEnd;
  }
  if (cursor < token.original.length) {
    output.push(fragmentToken(
      token,
      input,
      token.sourceStart + cursor,
      token.sourceEnd
    ));
  }
  return output;
}

/**
 * Split only at numeric calendar-date boundaries already recognized from raw text.
 * This is intentionally not a general Thai-letter/digit splitter.
 */
function splitTokensAtRecognizedThaiDateBoundaries(
  tokens: readonly LexToken[],
  input: string,
  options?: ParseOptions
): LexToken[] {
  const cuts = new Set<number>(), ends = new Map<number,number>();
  for (const span of scanMedicationDateListSpans(input,options,false,undefined,true)) {
    // An unresolved span is still structurally date-shaped. Splitting its
    // lexical boundary does not resolve it or assign calendar semantics.
    NUMERIC_DATE_LEXEME.lastIndex = 0;
    for (
      let match = NUMERIC_DATE_LEXEME.exec(span.sourceText);
      match;
      match = NUMERIC_DATE_LEXEME.exec(span.sourceText)
    ) {
      const start = span.start + match.index;
      cuts.add(start);
      const end=start+match[0].length;
      cuts.add(end); ends.set(start,end);
    }
  }
  if (!cuts.size) return tokens.slice();

  // Numeric cuts are shared by all tokens in this source. Advance by
  // start so overlapping token readings can still use the same cuts.
  const ordered = [...cuts].sort((left, right) => left - right);
  const output: LexToken[] = [];
  let first = 0;
  for (const token of tokens) {
    while (first < ordered.length && ordered[first] <= token.sourceStart) first++;
    if (first === ordered.length || ordered[first] >= token.sourceEnd) {
      output.push({ ...token });
      continue;
    }
    let start = token.sourceStart;
    for (let index = first; index < ordered.length && ordered[index] < token.sourceEnd; index++) {
      output.push(fragmentToken(token, input, start, ordered[index]));
      start = ordered[index];
    }
    output.push(fragmentToken(token, input, start, token.sourceEnd));
  }
  // ICU may split *inside* a day or month, e.g. [2][5][/][10][/][2569].
  // Preserve the original date-shaped literal before ordinary fraction
  // morphology sees [5][/][10]. Neither acceptance nor a year/calendar is
  // decided here; the configured original date resolver still owns both.
  const result:LexToken[]=[];
  for(let index=0;index<output.length;index++){
    const first=output[index],end=ends.get(first.sourceStart);let last=index;
    if(end!==undefined){
      while(output[last].sourceEnd<end && output[last+1]?.sourceStart===output[last].sourceEnd) last++;
    }
    const complete=last>index && output[last].sourceEnd===end;
    const token=complete?mergeSourceSpan(output,index,last,input):first;
    if(complete)index=last;
    token.index=result.length;result.push(token);
  }
  return result;
}

/** Thai permits a fraction after a measured unit. A following unit can
 * instead select that fraction ("ครึ่งวัน"), and a joined opaque word keeps
 * its full source without donating a fractional dose. */
function foldThaiPostunitFraction(
  tokens: LexToken[], end: number, fraction: LexToken, following: LexToken | undefined, input: string,
  pairedStart?: number
): boolean {
  if (end < 2) return false;
  const whole = tokens[end - 2], unit = tokens[end - 1];
  const surface = unit.canonical ?? unit.lower;
  const elapsed = INSTRUCTION_DURATION_UNITS.has(surface);
  const unitCanonical = elapsed ? surface : normalizeUnit(surface);
  if (!unitCanonical || !elapsed && !DOSE_UNIT_CANONICALS.has(unitCanonical.toLowerCase()) ||
      !/^\s*$/u.test(input.slice(unit.sourceEnd, fraction.sourceStart))) return false;
  if (following) {
    const next = following.canonical ?? following.lower;
    if (isClinicalNumericUnit(next)) return false;
    if (fraction.sourceEnd === following.sourceStart && following.kind !== LexKind.Separator &&
        !(elapsed && pairedStart === end - 3 && thaiDurationBridge(following)) &&
        !FREQUENCY_ADVERB_UNITS_DATA.has(next) && !TIMING_ABBREVIATIONS[next] && !EVENT_TIMING_TOKENS[next] &&
        !EVERY_INTERVAL_TOKENS_DATA.has(next) && !RANGE_CONNECTORS.has(next) && !ACTION_SEQUENCE_MARKERS.has(next)) {
      const relation = resolveActionRelationSurface(next);
      if (!relationHasGrammarFeature(relation, "timeComplement") &&
          !relationHasGrammarFeature(relation, "durationLead") &&
          !relationHasGrammarFeature(relation, "conditionalTail")) return false;
    }
  }
  const word = whole.canonical ?? whole.lower;
  const qualified = whole.kind === LexKind.Word
    ? doseComparatorNumberAt(tokens, end - 2, end - 1, word) : undefined;
  // A half after the shared unit qualifies the last written number.
  const range = whole.kind === LexKind.NumberRange;
  const cardinal = range ? whole.high : whole.kind === LexKind.Number ? whole.value
    : qualified?.value ?? DOSE_NUMBER_WORDS.get(word);
  const part = DOSE_FRACTION_WORDS.get(fraction.canonical ?? fraction.lower);
  if (cardinal === undefined || !Number.isInteger(cardinal) || cardinal <= 0 ||
      qualified?.rawUnit || part === undefined) return false;

  const value = cardinal + part;
  tokens[end - 2] = range
    ? { ...whole, high: value, canonical: String(whole.low) + "-" + value, derived: true }
    : { ...whole, kind: qualified ? LexKind.Word : LexKind.Number,
      canonical: (qualified?.comparator ?? "") + value, value: qualified ? undefined : value, derived: true };
  const original = input.slice(unit.sourceStart, fraction.sourceEnd);
  tokens[end - 1] = { ...unit, canonical: unitCanonical, original, lower: original.toLowerCase(), sourceEnd: fraction.sourceEnd,
    sourceText: original, surfaceIndices: [...new Set(unit.surfaceIndices.concat(fraction.surfaceIndices))], derived: true };
  return true;
}

function thaiRangeNumber(token: LexToken): boolean {
  if (token.kind === LexKind.Number) return token.value !== undefined && token.value > 0;
  const word = token.canonical ?? token.lower;
  return (DOSE_NUMBER_WORDS.get(word) ?? DOSE_FRACTION_WORDS.get(word) ?? 0) > 0;
}

/** A numeric duration licenses the range sense of the ambiguous Thai relation. */
function thaiDurationBridge(connector: LexToken): boolean {
  const bridge = connector.canonical ?? connector.lower;
  return bridge === "and" || bridge === "with" && connector.lower === "กับ" || RANGE_CONNECTORS.has(bridge);
}

function completeThaiDurationRange(tokens: LexToken[], start: number): void {
  const lowerComplement = tokens[start + 2];
  if (!lowerComplement) return;
  const repeatedUnit = INSTRUCTION_DURATION_UNITS.has(lowerComplement.canonical ?? lowerComplement.lower);
  const connectorIndex = start + (repeatedUnit ? 3 : 2);
  const connector = tokens[connectorIndex];
  const upper = tokens[connectorIndex + 1];
  const unit = tokens[connectorIndex + 2];
  if (!connector || !upper || !unit) return;
  if (!thaiDurationBridge(connector) || !thaiRangeNumber(upper) ||
      !INSTRUCTION_DURATION_UNITS.has(unit.canonical ?? unit.lower)) return;
  tokens[start].canonical = "between";
  connector.canonical = "and";
}

export function applyThaiLocaleLexicon(
  tokens: readonly LexToken[], input: string, options?: ParseOptions, clockSuffixProbe = false
): LexToken[] {
  // Only numeric dates with adjoining digits and / or - can need the
  // structural numeric-date token split. Ordinary Thai SIGs skip the date
  // list scanner; English textual dates contain no numeric token cuts here.
  const dateBounded = !clockSuffixProbe && /[0-9๐-๙][/-][0-9๐-๙]/u.test(input)
    ? splitTokensAtRecognizedThaiDateBoundaries(tokens, input, { locale: "th" })
    : tokens;
  const quantities = splitThaiQuantityTokens(dateBounded, input, options, clockSuffixProbe);
  const prepared = splitThaiGrammarPrefixTokens(splitClockLinks(quantities, input), input);
  const normalized: LexToken[] = [];
  let cursor = 0;

  while (cursor < prepared.length) {
    const exclusion = excludedWeekdayAt(prepared, cursor, input);
    if (exclusion) {
      normalized.push(...exclusion.tokens);
      cursor += exclusion.length;
      continue;
    }
    const knownCompound = knownDomainCompoundAt(prepared, cursor, input, options);
    if (knownCompound) {
      // A registered compound dose unit can become complete only at this
      // handoff; let the same quantity owner close its preceding fraction.
      appendThaiQuantityToken(normalized, knownCompound.token, input);
      cursor += knownCompound.length;
      continue;
    }
    const temporalWeekday = temporalNominalBeforeWeekdayAt(prepared, cursor, input);
    if (temporalWeekday) {
      normalized.push(...temporalWeekday.tokens);
      cursor += temporalWeekday.length;
      continue;
    }

    const token = prepared[cursor];
    const phraseCandidates = token.kind === LexKind.Word || token.kind === LexKind.Number
      ? LOCALE_PHRASES_BY_FIRST_WORD.get(token.lower) : undefined;
    let matchedPhrase: LocalePhrase | undefined;
    if (phraseCandidates) for (const phrase of phraseCandidates) {
      if (phraseMatches(prepared, cursor, phrase)) {
        matchedPhrase = phrase;
        break;
      }
    }
    // Only the condition licenses a single Hold head. Before a product,
    // preserve the negative operator and its administration complement.
    if (!matchedPhrase && token.lower === CONDITIONAL_HOLD.parts[0] && phraseMatches(prepared, cursor, CONDITIONAL_HOLD)) {
      const next = prepared[cursor + CONDITIONAL_HOLD.parts.length];
      if (next && relationHasGrammarFeature(resolveActionRelationSurface(next.lower), "conditionalTail"))
        matchedPhrase = CONDITIONAL_HOLD;
    }
    if (matchedPhrase) {
      normalized.push(mergePhrase(prepared, cursor, matchedPhrase, input));
      cursor += matchedPhrase.parts.length;
      continue;
    }

    // Mixed-language input shares the registered English phrase owner, just
    // like compact clocks, within this provider's existing token pass.
    const englishRelation = englishRelationPhraseAt(prepared, cursor, input);
    if (englishRelation) {
      normalized.push(englishRelation.token);
      cursor += englishRelation.length;
      continue;
    }
    const pair = compactClockLink(prepared, cursor, input, options);
    if (pair) {
      normalized.push(...pair);
      cursor += 1;
      continue;
    }
    // Thai digits in a compact comparative number retain their original
    // source while sharing the existing numeric grammar with ASCII digits.
    const clock = token.canonical ? undefined : englishCompactClockLexeme(token.lower, prepared[cursor + 1]);
    const canonical = token.canonical ?? canonicalLocaleLexeme(token.lower) ?? clock ??
      (/^[~≈<>≥≤]/u.test(token.lower) && /[๐-๙]/u.test(token.lower)
        ? token.lower.replace(/[๐-๙]/gu, digit => String(digit.charCodeAt(0) - 0x0e50))
        : undefined);
    const normalizedToken = Object.assign({}, token);
    if (canonical) {
      normalizedToken.canonical = canonical;
      if (clock) normalizedToken.kind = LexKind.TimeLike;
    }
    normalized.push(normalizedToken);
    cursor += 1;
  }

  let end = 0;
  let durationRangeStarts: number[] | undefined;
  for (let index = 0; index < normalized.length; index += 1) {
    const token = normalized[index], dot = normalized[index + 1];
    if (token.lower === "ครึ่ง" && foldThaiPostunitFraction(normalized, end, token, dot, input,
        durationRangeStarts?.[durationRangeStarts.length - 1])) continue;
    if (token.lower === "ระหว่าง" && token.canonical === undefined && dot && thaiRangeNumber(dot))
      (durationRangeStarts ??= []).push(end);
    token.index = end;
    if (token.lower === "ข้างขวา" || token.lower === "ข้างซ้าย") token.siteSuffixLength = 1;
    else if (token.lower === "ข้าง" && (dot?.lower === "ขวา" || dot?.lower === "ซ้าย")) token.siteSuffixLength = 2;
    for (const suffix of fixedLexicalClockSuffixSequences) {
      if (clockSuffixMatches(normalized, index, token, suffix)) {
        token.clockSuffixLength = suffix.length;
        break;
      }
    }
    if (token.canonical && UNIT_DENOMINATOR_LEXEMES.has(token.lower)) token.unitDenominator = true;
    if (/[\u0E00-\u0E7F]/u.test(token.original)) token.compactEventCoordination = true;
    if (dot?.original === "." && token.sourceEnd === dot.sourceStart) {
      const dotted = canonicalLocaleLexeme(token.lower + ".");
      if (dotted) token.dottedCanonical = dotted;
    }
    // Before a registered symptom "เวลา" states when to use the dose. A
    // clock, bedtime or other time phrase keeps its own reading.
    // A stock state lead ("มีอาการ") may sit between "เวลา" and the symptom.
    if (token.lower === "เวลา" && dot) {
      const afterLead = dot.lower === "มี" && normalized[index + 2]?.lower === "อาการ" ? normalized[index + 3] : undefined;
      if (symptomSurfaceState(dot.lower) === 2 || afterLead && symptomSurfaceState(afterLead.lower) === 2)
        token.canonical = "when";
    }
    // Colloquial "ข้าว" is the meal directly after a meal relation only.
    if (token.lower === "ข้าว" && /^(?:ก่อน|หลัง|พร้อม)$/.test(normalized[end - 1]?.lower ?? ""))
      token.canonical = canonicalLocaleLexeme("อาหาร");
    normalized[end++] = token;
  }
  normalized.length = end;
  // Complete the range after the existing post-unit fraction fold, which
  // may move the connector and change the lower amount.
  if (durationRangeStarts) for (const start of durationRangeStarts) completeThaiDurationRange(normalized, start);
  return normalized;
}
