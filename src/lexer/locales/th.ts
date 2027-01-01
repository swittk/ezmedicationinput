import { parseClockAt } from "../../hpsg/lexical-classes";
import { mergeLexicalSourceSpan as mergeSourceSpan } from "../surface";
import { englishCompactClockLexeme, englishRelationPhraseAt } from "./en";
import { findMedicationDateListSpans } from "../../date-interpretation";
import type { ParseOptions } from "../../types";
import {
  BODY_SITE_LATERALITIES,
  DAY_OF_WEEK_TOKENS,
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_ROUTE_SYNONYMS,
  DEFAULT_UNIT_SYNONYMS,
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS
} from "../../maps";
import { SNOMED_CT_BILATERAL_QUALIFIER_CODE } from "../../snomed";
import { DEFAULT_SYMPTOM_DEFINITIONS } from "../../symptom-terminology";
import { baseLanguageTag, localizedConfig } from "../../localization";
import {
  getRelationLocaleLexemeAliases,
  getRelationLocalePhrases,
  getRelationLocaleSuggestionLexemes,
  getRelationSplitPrefixes,
  relationHasGrammarFeature,
  resolveActionRelationSurface
} from "../../relation-terminology";
import unitTerminologySource from "../../unit-terminology.json";
import { normalizeUnit } from "../../unit-lexicon";
import instructionActionSource from "../../instruction-action-terminology.json";
import { getMedicationInstructionAction } from "../../instruction-action-terminology";
import instructionConceptSource from "../../instruction-concept-terminology.json";
import adviceRulesSource from "../../advice-rules.json";
import meaningTerminologySource from "../meaning-terminology.json";
import lexicalSource from "../../hpsg/lexical-classes.json";
import { LexKind, LexToken } from "../token-types";
import { registerIntlMedicationSurfaceSegmenter } from "../surface-segmenter";
import { installDetector } from "../../locale-detection";
import { DOSE_FRACTION_WORDS, DOSE_NUMBER_WORDS, doseComparatorNumberAt,
  ACTION_SEQUENCE_MARKERS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA,
  ACTION_COORDINATION_CONNECTORS, CLOCK_LEAD_TOKENS, RANGE_CONNECTORS, INSTRUCTION_DURATION_UNITS } from "../../hpsg/lexical-classes";

const THAI_SCRIPT = /[\u0E00-\u0E7F]/u;

installDetector({
  locale: "th",
  priority: 100,
  joinsAdjacentSourceTokens: true,
  test: text => THAI_SCRIPT.test(text),
});

registerIntlMedicationSurfaceSegmenter("th", THAI_SCRIPT,
  /^[\u0E01-\u0E3A\u0E40-\u0E4E]$/);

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
const NON_RELATION_THAI_LEXEME_ALIASES: Readonly<Record<string, string>> = {
  // administration / workflow
  "เขย่า": "shake",
  "เท": "pour",
  "ผลิตภัณฑ์": "product",
  "ขวด": "bottle",
  "ใช้": "use",
  "รับประทาน": "take",
  "กิน": "take",
  "ทา": "apply",
  "หยอด": "instill",
  "พ่น": "spray",
  "สูด": "inhale",
  "ฉีด": "inject",
  "สอด": "insert",
  "ผสม": "mix",
  "ล้าง": "wash",
  "ถู": "rub",
  "ฝ่ามือ": "palm",
  "ช่องคลอด": "vagina",

  // grammar / relations
  // This surface is both a locative lead and a complete site reference.
  // Retain the lead key; the argument owner resolves its nominal use.
  "บริเวณ": "บริเวณ",
  "ทุก": "every",
  "และ": "and",
  "หรือ": "or",
  // Bare Thai temporal linker maps to the already declared Until relation;
  // relation semantics stay owned by the shared relation grammar.
  "จน": "until",
  "จนถึง": "until",
  "นัดครั้งหน้า": "next-appointment",
  "วันนัดครั้งหน้า": "next-appointment",
  "นัดครั้งถัดไป": "next-appointment",
  "วันนัดครั้งถัดไป": "next-appointment",
  "บางๆ": "thinly",
  "ห้าม": "avoid",
  "ควร": "should",
  "ต้อง": "must",
  "ให้": "do",
  "ปรึกษา": "consult",
  "แพทย์": "doctor",
  "ประมาณ": "about",
  "สูงสุด": "maximum",
  "ห้ามเกิน": "maximum",
  "อีก": "additional",
  "ปรับ": "adjust",
  "ตาม": "depending",
  "แปะ": "apply_patch",
  "ตื่น": "awake",
  "เฉพาะ": "only",
  "เท่านั้น": "only",
  "เริ่ม": "start",
  "จำเป็น": "needed",
  "ออกกำลังกาย": "exercise",
  "การออกกำลังกาย": "exercise",
  "วันเว้นวัน": "qod",
  "สัปดาห์ละครั้ง": "weekly",
  "เดือนละครั้ง": "monthly",

  // bounded medication quantities: retain the Thai surface/span while feeding
  // the same canonical number-word entries used by the typed dose and cadence
  // constructions for English
  "ครึ่ง": "half",
  "หนึ่ง": "one",
  "สอง": "two",
  "สาม": "three",
  "สี่": "four",
  "ห้า": "five",
  "หก": "six",
  "เจ็ด": "seven",
  "แปด": "eight",
  "เก้า": "nine",
  "สิบ": "ten",
  "สิบเอ็ด": "eleven",
  "สิบสอง": "twelve",

  // cadence / event timing
  "ลบ": "minus",
  "บวก": "plus",
  "ครั้ง": "times",
  "จำนวน": "total",
  "เช้า": "morning",
  "เที่ยง": "noon",
  "กลางวัน": "noon",
  "บ่าย": "afternoon",
  "เย็น": "evening",
  "ค่ำ": "evening",
  "กลางคืน": "night",
  "นอน": "sleep",
  "อาหาร": "meal",
  "อดอาหาร": "fasting",
  "ขณะท้องว่าง": "empty stomach",
  "ท้องว่าง": "empty stomach",
  "น้ำ": "water",
  "ฟอง": "foam",
  "วินาที": "second",
  "คืน": "night",
  "ทันที": "immediate",
  "นาที": "minute",
  "ชั่วโมง": "hour",
  "วัน": "day",
  "สัปดาห์": "week",
  "เดือน": "month",

  // dose units
  "มิลลิลิตร": "ml",
  "มล": "ml",
  "มล.": "ml",
  "มิลลิกรัม": "mg",
  "ไมโครกรัม": "mcg",
  "กรัม": "g",
  "เม็ด": "tab",
  "แคปซูล": "cap",
  "หยด": "drop",
  "พัฟ": "puff",
  "สเปรย์": "spray"
};

const THAI_LEXEME_ALIASES: Record<string, string> = { ...NON_RELATION_THAI_LEXEME_ALIASES };
for (const [surface, canonical] of getRelationLocaleLexemeAliases("th")) {
  if (!/\s/u.test(surface)) THAI_LEXEME_ALIASES[surface] = canonical;
  // The same registered Thai phrase can arrive joined or ICU-segmented.
  // Its complete identity must precede any contained shorter relation.
  else THAI_LEXEME_ALIASES[surface.replace(/\s+/gu, "")] ??= canonical;
}

interface DeclarativeTerminologySource {
  actions?: Array<{
    code?: string;
    aliases?: string[];
    localeAliases?: Record<string, string[]>;
    i18n?: Record<string, string>;
  }>;
  concepts?: Array<{
    code?: string;
    role?: string;
    aliases?: string[];
    verbalAliases?: string[];
    localeAliases?: Record<string, string[]>;
    i18n?: Record<string, string>;
  }>;
}

const THAI_GRAMMAR_PREFIXES = getRelationSplitPrefixes("th");
const DECLARATIVE_THAI_CANONICAL: Record<string, string> = {};
const DECLARATIVE_LOCALE_CANONICAL: Record<string, string> = {};
const DECLARATIVE_LOCALE_PHRASES: LocalePhrase[] = [];
function registerDeclarativeThaiAliases(
  entries: Array<{ code?: string; role?: string; aliases?: string[]; verbalAliases?: string[]; i18n?: Record<string, string> }> | undefined
): void {
  for (const entry of entries ?? []) {
    if (!entry.code) continue;
    const candidates = entry.aliases ?? [];
    for (const candidate of candidates) {
      const normalized = candidate.trim().toLowerCase();
      // A declared verbal form keeps its composable action and site tokens.
      // The argument owner still resolves the complete Activity source span.
      if ((entry.verbalAliases?.indexOf(normalized) ?? -1) >= 0) continue;
      // A Time alias composed from a registered relation and another alias
      // of the same concept keeps both lexical daughters. Direct concept
      // resolution still accepts the complete registered surface.
      if (entry.role === "time" && THAI_GRAMMAR_PREFIXES.some(prefix =>
          normalized.startsWith(prefix) && candidates.indexOf(normalized.slice(prefix.length)) >= 0 &&
          relationHasGrammarFeature(resolveActionRelationSurface(THAI_LEXEME_ALIASES[prefix]), "timeComplement"))) continue;
      if (
        normalized && /[\u0E00-\u0E7F]/.test(normalized) &&
        DECLARATIVE_THAI_CANONICAL[normalized] === undefined
      ) {
        DECLARATIVE_THAI_CANONICAL[normalized] = entry.code;
      }
    }
  }
}
registerDeclarativeThaiAliases((instructionActionSource as DeclarativeTerminologySource).actions);
registerDeclarativeThaiAliases((instructionConceptSource as DeclarativeTerminologySource).concepts);
function registerDeclarativeLocaleAliases(
  entries: Array<{ code?: string; localeAliases?: Record<string, string[]> }> | undefined
): void {
  for (const entry of entries ?? []) {
    if (!entry.code) continue;
    for (const locale of Object.keys(entry.localeAliases ?? {})) {
      for (const candidate of entry.localeAliases?.[locale] ?? []) {
        const normalized = candidate.trim().toLowerCase();
        if (!normalized) continue;
        if (/\s/u.test(normalized)) {
          const parts = normalized.split(/\s+/u).filter(Boolean);
          if (parts.length > 1 && !DECLARATIVE_LOCALE_PHRASES.some((phrase) =>
            phrase.canonical === entry.code && phrase.parts.join(" ") === parts.join(" ")
          )) {
            DECLARATIVE_LOCALE_PHRASES.push({ parts, canonical: entry.code });
          }
          continue;
        }
        if (DECLARATIVE_LOCALE_CANONICAL[normalized] === undefined) {
          DECLARATIVE_LOCALE_CANONICAL[normalized] = entry.code;
        }
      }
    }
  }
}
registerDeclarativeLocaleAliases((instructionActionSource as DeclarativeTerminologySource).actions);
registerDeclarativeLocaleAliases((instructionConceptSource as DeclarativeTerminologySource).concepts);
// Registered spaced anatomy owns its complete nominal before a word count
// can compete as an independent frequency constituent.
registerDeclarativeLocaleAliases(Object.keys(DEFAULT_BODY_SITE_SNOMED)
  .filter(surface => /[\u0E00-\u0E7F]/u.test(surface) && /\s/u.test(surface))
  .map(surface => ({ code: surface, localeAliases: { th: [surface] } })));

interface AdviceStyleLexiconSource {
  rules?: Array<{
    definition?: { thaiVerbSuffix?: string };
    matcher?: { normalizedTexts?: string[] };
  }>;
}

function registerDeclarativeAdviceStyleAliases(): void {
  const rules = (adviceRulesSource as AdviceStyleLexiconSource).rules ?? [];
  for (const rule of rules) {
    const suffix = rule.definition?.thaiVerbSuffix?.trim().toLowerCase();
    if (!suffix) continue;
    const canonical = rule.matcher?.normalizedTexts?.find((candidate) =>
      /^[a-z][a-z-]*$/i.test(candidate.trim())
    )?.trim().toLowerCase();
    if (!canonical) continue;
    DECLARATIVE_THAI_CANONICAL[suffix] = canonical;
  }
}
registerDeclarativeAdviceStyleAliases();

const UNIT_DENOMINATOR_LEXEMES = new Set(lexicalSource.occurrenceCapPeriodPhrases
  .filter(definition => definition.unitDenominator && definition.parts.length === 1)
  .map(definition => definition.parts[0]));

function canonicalLocaleLexeme(value: string): string | undefined {
  return THAI_LEXEME_ALIASES[value] ?? DECLARATIVE_THAI_CANONICAL[value] ?? DECLARATIVE_LOCALE_CANONICAL[value];
}

interface LocalePhrase {
  parts: readonly string[];
  canonical: string;
  unitDenominator?: true;
  explicitFrequency?: true;
}

interface UnitTerminologySource {
  terms?: Array<{ unit?: string; aliases?: string[]; parseAsDose?: boolean }>;
}

const DOSE_UNIT_CANONICALS = new Set(
  ((unitTerminologySource as UnitTerminologySource).terms ?? [])
    .filter((term) => term.parseAsDose !== false && term.unit)
    .map((term) => term.unit!.toLowerCase())
);

const THAI_DAY_GROUP_TERMS = Object.keys(meaningTerminologySource.dayGroups)
  .filter((term) => /[\u0E00-\u0E7F]/u.test(term));
const THAI_DAY_RANGE_CONNECTORS = meaningTerminologySource.dayRangeConnectors
  .filter((connector) => /[\u0E00-\u0E7F]/u.test(connector))
  .sort((left, right) => right.length - left.length);
const THAI_DAY_RANGE_PATTERN = new RegExp(
  `^(.+?)(?:${THAI_DAY_RANGE_CONNECTORS
    .map((connector) => connector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})(.+)$`,
  "u"
);


const KNOWN_THAI_DOMAIN_TERMS = new Set<string>();

function registerKnownThaiTerms(values: Iterable<string>): void {
  for (const value of values) {
    const normalized = value.trim().toLowerCase();
    if (normalized && /[\u0E00-\u0E7F]/.test(normalized) && !/\s/.test(normalized)) {
      KNOWN_THAI_DOMAIN_TERMS.add(normalized);
    }
  }
}

for (const daySurface of Object.keys(DAY_OF_WEEK_TOKENS)) {
  if (/[\u0E00-\u0E7F]/u.test(daySurface) && !daySurface.startsWith("วัน")) {
    const prefixed = `วัน${daySurface}`;
    if (DECLARATIVE_THAI_CANONICAL[prefixed] === undefined) {
      DECLARATIVE_THAI_CANONICAL[prefixed] = daySurface;
    }
  }
}

registerKnownThaiTerms(Object.keys(THAI_LEXEME_ALIASES));
const distributive = "ข้างละ";
const SITE_LOCATIVES = new Set(["บริเวณ", "ที่"]);
registerKnownThaiTerms([distributive]);
registerKnownThaiTerms(Object.keys(DEFAULT_BODY_SITE_SNOMED));
registerKnownThaiTerms(Object.keys(DEFAULT_SYMPTOM_DEFINITIONS));
registerKnownThaiTerms(Object.keys(DEFAULT_ROUTE_SYNONYMS));
registerKnownThaiTerms(Object.keys(DEFAULT_UNIT_SYNONYMS));
registerKnownThaiTerms(Object.keys(DAY_OF_WEEK_TOKENS));
registerKnownThaiTerms(Object.keys(EVENT_TIMING_TOKENS));
registerKnownThaiTerms(Object.keys(TIMING_ABBREVIATIONS));
registerKnownThaiTerms(THAI_DAY_GROUP_TERMS);
for (const term of (unitTerminologySource as UnitTerminologySource).terms ?? []) {
  registerKnownThaiTerms([term.unit ?? "", ...(term.aliases ?? [])]);
}
registerKnownThaiTerms(Object.keys(DECLARATIVE_THAI_CANONICAL));

const THAI_EVENT_NOMINAL_PREFIXES = Array.from(KNOWN_THAI_DOMAIN_TERMS)
  .filter(surface => EVENT_TIMING_TOKENS[canonicalLocaleLexeme(surface) ?? surface])
  .sort((left, right) => right.length - left.length);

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

const THAI_WEEKDAY_RECURRENCE_PHRASES: LocalePhrase[] = [];
{
  const seen = new Set<string>();
  for (const daySurface of Object.keys(DAY_OF_WEEK_TOKENS)) {
    if (!/[\u0E00-\u0E7F]/u.test(daySurface)) continue;
    const bare = daySurface.startsWith("วัน") ? daySurface.slice(3) : daySurface;
    if (!bare || seen.has(bare)) continue;
    seen.add(bare);
    const day = DAY_OF_WEEK_TOKENS[daySurface] ?? DAY_OF_WEEK_TOKENS[bare];
    if (!day) continue;
    THAI_WEEKDAY_RECURRENCE_PHRASES.push(
      { parts: ["ทุก", `วัน${bare}`], canonical: `weekly-${day}` },
      { parts: ["ทุก", "วัน", bare], canonical: `weekly-${day}` }
    );
  }
}

// Longest phrases first. ICU segments Thai compounds into linguistic words;
// this layer recomposes medication-specific multiword lexemes where the grammar
// benefits from a single canonical item.
const THAI_PHRASES: readonly LocalePhrase[] = [
  ...THAI_WEEKDAY_RECURRENCE_PHRASES,
  ...getRelationLocalePhrases("th"),
  { parts: ["ข้าง", "ซ้าย"], canonical: "left" },
  { parts: ["ข้าง", "ขวา"], canonical: "right" },
  { parts: ["ซ้าย"], canonical: "left" },
  { parts: ["ขวา"], canonical: "right" },
  { parts: ["วัน", "นัด", "ครั้ง", "ถัด", "ไป"], canonical: "next-appointment" },
  { parts: ["นัด", "ครั้ง", "ถัด", "ไป"], canonical: "next-appointment" },
  { parts: ["วัน", "นัด", "ครั้ง", "หน้า"], canonical: "next-appointment" },
  { parts: ["นัด", "ครั้ง", "หน้า"], canonical: "next-appointment" },
  { parts: ["หลัง", "ตื่น", "นอน"], canonical: "wake" },
  { parts: ["ตื่น", "นอน"], canonical: "wake" },
  { parts: ["ยา", "พ่น"], canonical: "inhaler" },
  { parts: ["ยา", "เหน็บ"], canonical: "suppository" },
  { parts: ["แผ่น", "แปะ"], canonical: "patch" },
  { parts: ["ใช้", "ครั้ง", "เดียว"], canonical: "once" },
  { parts: ["ครั้ง", "เดียว"], canonical: "once" },
  { parts: ["ครั้ง", "ละ"], canonical: "per-dose" },
  { parts: ["ไม่", "ควร"], canonical: "should-not" },
  { parts: ["กลาง", "วัน"], canonical: "noon" },
  { parts: ["ให้", "แห้ง"], canonical: "dry" },
  { parts: ["บริเวณ", "ภายนอก", "จุด", "ซ่อน", "เร้น"], canonical: "external-intimate-area" },
  { parts: ["ให้", "เกิด", "ฟอง"], canonical: "foam-result" },
  { parts: ["น้ำ", "สะอาด"], canonical: "clean-water" },
  { parts: ["เล็ก", "น้อย"], canonical: "small" },
  { parts: ["รับ", "ประทาน"], canonical: "take" },
  { parts: ["วัน", "ละ", "ครั้ง"], canonical: "daily", explicitFrequency: true },
  { parts: ["ทำความ", "สะอาด"], canonical: "clean" },
  { parts: ["ทุก", "สัปดาห์"], canonical: "weekly" },
  { parts: ["ทุก", "เดือน"], canonical: "monthly" },
  { parts: ["ทุก", "วัน"], canonical: "daily", unitDenominator: true },
  // Keep the distributive ละ with ต่อ + period, not as an orphan count token.
  { parts: ["ต่อ", "สัปดาห์", "ละ"], canonical: "weekly", unitDenominator: true },
  { parts: ["ต่อ", "เดือน", "ละ"], canonical: "monthly", unitDenominator: true },
  { parts: ["ต่อ", "วัน", "ละ"], canonical: "daily", unitDenominator: true },
  { parts: ["ต่อ", "ชั่วโมง", "ละ"], canonical: "hourly", unitDenominator: true },
  { parts: ["ต่อ", "สัปดาห์"], canonical: "weekly", unitDenominator: true },
  { parts: ["ต่อ", "เดือน"], canonical: "monthly", unitDenominator: true },
  { parts: ["ต่อ", "วัน"], canonical: "daily", unitDenominator: true },
  { parts: ["ต่อ", "ชั่วโมง"], canonical: "hourly", unitDenominator: true },
  { parts: ["สวน", "ล้าง"], canonical: "douche" },
  { parts: ["ชั่วโมง", "ละ"], canonical: "hourly", unitDenominator: true },
  { parts: ["สัปดาห์", "ละ"], canonical: "weekly", unitDenominator: true },
  { parts: ["เดือน", "ละ"], canonical: "monthly", unitDenominator: true },
  { parts: ["วัน", "ละ"], canonical: "daily", unitDenominator: true }
];


// Both vocabularies are complete module-owned snapshots. A phrase can only
// match its first Word token; retain the original declaration-first order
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

const THAI_UNTIL_RELATION_SUFFIXES = Object.keys(THAI_LEXEME_ALIASES)
  .filter(surface => resolveActionRelationSurface(THAI_LEXEME_ALIASES[surface]) === "until")
  .sort((left, right) => right.length - left.length);

/** Intermediate locale passes reuse unchanged readonly lexical objects.
 * Only final normalization emits independently owned tokens before reindexing;
 * avoiding repeated spreads is safe because no intermediate pass mutates them.
 */
function splitThaiGrammarPrefixTokens(tokens: readonly LexToken[]): readonly LexToken[] {
  let result: LexToken[] | undefined;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.kind !== LexKind.Word || isKnownThaiDomainTerm(token.lower)) {
      result?.push(token);
      continue;
    }
    let prefix = THAI_GRAMMAR_PREFIXES.find((candidate) =>
      token.lower.startsWith(candidate) && token.lower.length > candidate.length
    );
    if (!prefix) {
      // ICU may join the end of a registered nominal to the next Until
      // linker. Refine that pair only; other relation owners stay unchanged.
      const suffix = THAI_UNTIL_RELATION_SUFFIXES.find(candidate =>
        token.lower.endsWith(candidate) && token.lower.length > candidate.length &&
        isKnownThaiDomainTerm(token.lower.slice(0, -candidate.length)));
      if (suffix) prefix = token.lower.slice(0, -suffix.length);
    }
    if (!prefix) {
      result?.push(token);
      continue;
    }
    const remainder = token.lower.slice(prefix.length);
    const remainderCanonical = canonicalLocaleLexeme(remainder);
    if (!isKnownThaiDomainTerm(remainder) && !remainderCanonical) {
      result?.push(token);
      continue;
    }
    // Everything before the first split still belongs to the readonly input.
    result ??= tokens.slice(0, index);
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
  return result ?? tokens;
}

function thaiSlashStartBefore(tokens: readonly LexToken[], end: number): number | undefined {
  if (tokens[end - 2]?.original === "/") return end - 3;
  if (tokens[end - 1]?.original.startsWith("/") || tokens[end - 2]?.original.endsWith("/")) return end - 2;
  return undefined;
}

/** Fold only the newly emitted numeric daughters. A fraction waits for its
 * clinical unit, so date-shaped slash runs keep their source boundaries. */
function appendThaiQuantityToken(result: LexToken[], token: LexToken, input: string): void {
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
    const directStart = thaiSlashStartBefore(result, end - 1);
    let rangeIndex = (directStart ?? end - 2) - 1;
    const adjacent = result[rangeIndex];
    // The upper endpoint may include a cardinal immediately before its fraction.
    if ((directStart !== undefined && adjacent?.kind === LexKind.Number) ||
        (directStart === undefined && result[end - 2]?.fractionNumeral)) rangeIndex--;
    const range = result[rangeIndex];
    const rangeStart = range && RANGE_CONNECTORS.has(range.canonical ?? range.lower)
      ? thaiSlashStartBefore(result, rangeIndex) : undefined;
    if (directStart === undefined && rangeStart === undefined) return;
    const unit = normalizeUnit(token.canonical ?? token.lower) ?? canonicalLocaleLexeme(token.lower) ?? token.lower;
    if (directStart !== undefined && isClinicalNumericUnit(unit)) {
      const numeric = thaiNumericTokenAt(result, directStart, input);
      if (numeric) result.splice(directStart, end - 1 - directStart, numeric);
    }
    if (rangeStart !== undefined && result[rangeIndex + 1]?.kind === LexKind.Number &&
        DOSE_UNIT_CANONICALS.has(unit.toLowerCase())) {
      const numeric = thaiNumericTokenAt(result, rangeStart, input);
      if (numeric) result.splice(rangeStart, rangeIndex - rangeStart, numeric);
    }
    return;
  }
  const numeric = thaiNumericTokenAt(result, start, input);
  if (!numeric) return;
  result.length = start;
  result.push(numeric);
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

function attachedClockParts(tokens: readonly LexToken[], index: number, input: string): LexToken[] | undefined {
  const token = tokens[index];
  if (token.kind !== LexKind.Word || token.canonical || !/^[0-9๐-๙]/u.test(token.original)) return undefined;
  for (const suffix of lexicalSource.clockSuffixSequences) {
    if (!token.lower.endsWith(suffix[0])) continue;
    const boundary = token.sourceEnd - suffix[0].length;
    const unit = fragmentToken(token, input, boundary, token.sourceEnd);
    if (!clockSuffixMatches(tokens, index, unit, suffix)) continue;
    const time = fragmentToken(token, input, token.sourceStart, boundary);
    unit.clockSuffixLength = suffix.length;
    if (parseClockAt([time, unit, ...tokens.slice(index + 1, index + suffix.length)], 0))
      return [time, unit];
  }
  return undefined;
}

function splitThaiClockConnectors(tokens: readonly LexToken[], input: string): readonly LexToken[] {
  let result: LexToken[] | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], colon = tokens[i + 1];
    // A surface may already contain both clocks. Keep decimal quantities
    // intact and split only a licensed link between colon-delimited fields.
    if (token.kind === LexKind.Word && !token.productStrength && !token.canonical && token.original.includes(":")) {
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
    const dotted = token.kind === LexKind.Word && !token.productStrength && !token.canonical &&
      /^([^0-9๐-๙]+)([0-9๐-๙]{1,2}\.[0-9๐-๙]{2})$/u.exec(token.original);
    if (dotted && CLOCK_LEAD_TOKENS.has(canonicalLocaleLexeme(dotted[1]) ?? dotted[1])) {
      const boundary = token.sourceStart + dotted[1].length;
      result ??= tokens.slice(0, i);
      result.push(fragmentToken(token, input, token.sourceStart, boundary), fragmentToken(token, input, boundary, token.sourceEnd));
      continue;
    }
    const fields = colon?.original === ":" && colon.sourceStart === token.sourceEnd &&
      token.kind === LexKind.Word && !token.canonical && !token.productStrength &&
      /^([0-9๐-๙]*)([^0-9๐-๙]+)([0-9๐-๙]{1,2})$/u.exec(token.original);
    const link = fields && (canonicalLocaleLexeme(fields[2]) ?? fields[2]);
    // A relative governor can adjoin its own hour just like a point-time lead.
    const governor = fields && link && !fields[1] ? resolveActionRelationSurface(link) : undefined;
    if (fields && link && (RANGE_CONNECTORS.has(link) || ACTION_COORDINATION_CONNECTORS.has(link) ||
        governor === "before" || governor === "after" || !fields[1] && CLOCK_LEAD_TOKENS.has(link))) {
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
): { clock: LexToken; end: number; suffix?: LexToken } | undefined {
  const first = tokens[start];
  if (!/^[0-9๐-๙]/u.test(first.original) || first.productStrength) return;
  const at = first.sourceStart;
  const spoken = /^([0-9๐-๙]{1,2})\s*นาฬิกา\s*([0-9๐-๙]{1,2})\s*นาที/u.exec(input.slice(at));
  if (spoken) {
    const stop = at + spoken[0].length;
    let end = start;
    while (end < tokens.length && tokens[end].sourceEnd < stop) end++;
    if (tokens[end]?.sourceEnd === stop) {
      const clock = fragmentToken(first, input, at, stop);
      clock.canonical = (spoken[1] + ":" + ("0" + spoken[2]).slice(-2))
        .replace(/[๐-๙]/gu, digit => String(digit.charCodeAt(0) - 0x0e50));
      clock.kind = LexKind.TimeLike;
      clock.value = undefined;
      for (let i = start + 1; i <= end; i++)
        for (const surface of tokens[i].surfaceIndices)
          if (clock.surfaceIndices.indexOf(surface) < 0) clock.surfaceIndices.push(surface);
      return { clock, end: end + 1 };
    }
  }
  const matched = /^[0-9๐-๙]{1,2}(?::[0-9๐-๙]+(?::[0-9๐-๙]+)*(?:\.[0-9๐-๙]+)?|\.[0-9๐-๙]{2})(?![0-9๐-๙:]|\.[0-9๐-๙])/u.exec(input.slice(at));
  if (!matched || !first.derived && !/[๐-๙]/u.test(matched[0])) return;
  const stop = at + matched[0].length;
  let end = start;
  while (end < tokens.length && tokens[end].sourceEnd < stop) end++;
  for (let index = start + 1; index <= end && index < tokens.length; index++)
    if (tokens[index].productStrength || tokens[index].sourceStart !== tokens[index - 1].sourceEnd) return;
  const last = tokens[end];
  if (!last || last.sourceStart >= stop) return;
  let suffix: LexToken | undefined;
  const attached = last.sourceEnd > stop;
  if (attached || !matched[0].includes(":")) {
    const cursor = attached ? end : end + 1;
    const unit = attached ? fragmentToken(last, input, stop, last.sourceEnd) : tokens[cursor];
    // Segmentation can leave the coordinator on the minute field when the
    // next hour has its own governor. Keep it as a separate daughter.
    const connector = attached && matched[0].includes(":") && unit &&
      (canonicalLocaleLexeme(unit.lower) ?? unit.lower);
    const link = connector && (ACTION_COORDINATION_CONNECTORS.has(connector) || RANGE_CONNECTORS.has(connector));
    const previous = tokens[start - 1];
    const lead = previous && (previous.canonical ?? canonicalLocaleLexeme(previous.lower) ?? previous.lower);
    const ledPoint = !attached && lead !== undefined && CLOCK_LEAD_TOKENS.has(lead);
    if (!ledPoint && (!unit || !link && !lexicalSource.clockSuffixSequences.some(parts =>
        clockSuffixMatches(tokens, cursor, unit, parts)))) return;
    if (attached) suffix = unit;
  }
  const clock = fragmentToken(first, input, at, stop);
  clock.canonical = matched[0].replace(/[๐-๙]/gu, digit => String(digit.charCodeAt(0) - 0x0e50));
  clock.kind = LexKind.TimeLike;
  clock.value = undefined;
  // A colon-delimited numeral is one lexical item even if its time
  // value is invalid. Only parseClockAt licenses a clock reading. Dotted
  // decimals retain their quantity reading unless a full clock is licensed.
  if (!matched[0].includes(":") && !parseClockAt([clock], 0)) return;
  for (let index = start + 1; index <= end; index++) {
    for (const surface of tokens[index].surfaceIndices)
      if (clock.surfaceIndices.indexOf(surface) < 0) clock.surfaceIndices.push(surface);
  }
  return { clock, suffix, end: end + 1 };
}

function splitThaiQuantityTokens(tokens: readonly LexToken[], input: string, clockSuffixProbe: boolean): readonly LexToken[] {
  if (!tokens.length) return tokens;
  // Repeated suffix probes own only this operand. Keep the original
  // source and absolute offsets for constructing the selected tokens.
  const window = clockSuffixProbe ? input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd) : input;
  const hasDigitClock = window.includes("นาฬิกา") || window.includes(":") || window.includes(".") && /[0-9๐-๙]/u.test(window);
  if (hasDigitClock) tokens = splitThaiClockConnectors(tokens, input);
  let result: LexToken[] | undefined;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const selected = hasDigitClock && thaiDigitClockAt(tokens, index, input);
    if (selected) {
      result ??= tokens.slice(0, index);
      result.push(selected.clock);
      if (selected.suffix) result.push(selected.suffix);
      index = selected.end - 1;
      continue;
    }
    // A completed product strength already owns all numeric daughters.
    const numericParts = token.productStrength ? undefined
      : attachedClockParts(tokens, index, input) ?? splitThaiCompactNumericToken(tokens, index, input);
    if (numericParts) {
      result ??= tokens.slice(0, index);
      for (const part of numericParts) appendThaiQuantityToken(result, part, input);
      continue;
    }
    const prefix = token.kind !== LexKind.Word ? undefined : token.lower.startsWith("ละ") ? "ละ" :
      token.lower.startsWith("ครึ่ง") ? "ครึ่ง" : undefined;
    if (prefix && token.lower.length > prefix.length) {
      const unitSurface = token.lower.slice(prefix.length);
      const canonicalUnit = canonicalLocaleLexeme(unitSurface) ?? normalizeUnit(unitSurface);
      if (canonicalUnit && DOSE_UNIT_CANONICALS.has(canonicalUnit.toLowerCase())) {
        result ??= tokens.slice(0, index);
        const splitAt = token.sourceStart + prefix.length;
        appendThaiQuantityToken(result, fragmentToken(token, input, token.sourceStart, splitAt), input);
        const unit = fragmentToken(token, input, splitAt, token.sourceEnd);
        unit.canonical = canonicalUnit;
        appendThaiQuantityToken(result, unit, input);
        continue;
      }
    }
    if (!result) {
      // A later fold can reach back across a point or an edge slash.
      // Preserve the entire prefix before emitting the first such token.
      if (token.original !== "." && !token.original.startsWith("/") && !token.original.endsWith("/")) continue;
      result = tokens.slice(0, index);
    }
    appendThaiQuantityToken(result, token, input);
  }
  return result ?? tokens;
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

function knownDomainCompoundAt(
  tokens: readonly LexToken[],
  start: number,
  input: string
): { token: LexToken; length: number } | undefined {
  const first = tokens[start];
  if (!first || first.kind !== LexKind.Word || !/[\u0E00-\u0E7F]/.test(first.original)) {
    return undefined;
  }
  let bestEnd = -1;
  let bestIsSymptom = false;
  const maxEnd = Math.min(tokens.length - 1, start + 7);
  for (let end = start + 1; end <= maxEnd; end += 1) {
    const previous = tokens[end - 1];
    const current = tokens[end];
    if (
      !current ||
      current.kind !== LexKind.Word ||
      (previous.sourceEnd !== current.sourceStart &&
       !(current.original === "ๆ" &&
         /^\s*$/u.test(input.slice(previous.sourceEnd, current.sourceStart))))
    ) {
      break;
    }
    const sourceText = input.slice(first.sourceStart, current.sourceEnd)
      .replace(/\s+ๆ/gu, "ๆ");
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
  const sourceText = input.slice(first.sourceStart, tokens[bestEnd].sourceEnd)
    .replace(/\s+ๆ/gu, "ๆ").toLowerCase();
  return {
    token: mergeSourceSpan(
      tokens,
      start,
      bestEnd,
      input,
      canonicalLocaleLexeme(sourceText)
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
    if (!token || token.kind !== LexKind.Word || token.lower !== phrase.parts[offset]) {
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
  if (phrase.explicitFrequency) token.explicitFrequency = true;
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
  for (const entry of (instructionActionSource as DeclarativeTerminologySource).actions ?? []) {
    for (const surface of localizedConfig(entry.localeAliases, locale) ?? []) add(surface, entry.code);
  }
  for (const entry of (instructionConceptSource as DeclarativeTerminologySource).concepts ?? []) {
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
  return Boolean(canonical && (
    DOSE_UNIT_CANONICALS.has(canonical.toLowerCase()) ||
    canonical === "times" || canonical === "second" || canonical === "minute" ||
    canonical === "hour" || canonical === "day" || canonical === "week" || canonical === "month"
  ));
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
    ...tokens.slice(start + 1, start + 8)];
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
  const cuts = new Set<number>();
  for (const span of findMedicationDateListSpans(input, options)) {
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
      cuts.add(start + match[0].length);
    }
  }
  if (!cuts.size) return tokens.slice();

  const output: LexToken[] = [];
  for (const token of tokens) {
    const boundaries = [...cuts]
      .filter(cut => token.sourceStart < cut && cut < token.sourceEnd)
      .sort((left, right) => left - right);
    if (!boundaries.length) {
      output.push({ ...token });
      continue;
    }
    let start = token.sourceStart;
    for (const end of [...boundaries, token.sourceEnd]) {
      if (end > start) output.push(fragmentToken(token, input, start, end));
      start = end;
    }
  }
  for (let index = 0; index < output.length; index++) output[index].index = index;
  return output;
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
    if (isClinicalNumericUnit(next) || INSTRUCTION_DURATION_UNITS.has(next)) return false;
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
  // A compact elapsed range shares its unit. The following fraction
  // completes only the upper endpoint, retaining the written lower bound.
  const range = elapsed && whole.kind === LexKind.NumberRange;
  if (range && (whole.low === undefined || whole.low <= 0 || whole.high === undefined || whole.high < whole.low)) return false;
  const cardinal = range ? whole.high : whole.kind === LexKind.Number ? whole.value : qualified?.value ?? DOSE_NUMBER_WORDS.get(word);
  const part = DOSE_FRACTION_WORDS.get(fraction.canonical ?? fraction.lower);
  if (cardinal === undefined || !Number.isInteger(cardinal) || cardinal <= 0 ||
      qualified?.rawUnit || part === undefined) return false;

  const value = cardinal + part;
  tokens[end - 2] = range
    ? { ...whole, high: value, canonical: whole.low + "-" + value, derived: true }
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

const bilateralSuffixes = BODY_SITE_LATERALITIES.find(side =>
  side.code === SNOMED_CT_BILATERAL_QUALIFIER_CODE)!.localeSuffixes.th;

const MEAL_SLOT = "มื้อ";
const isDoseUnitToken = (token: LexToken): boolean =>
  DOSE_UNIT_CANONICALS.has((DEFAULT_UNIT_SYNONYMS[token.lower] ?? token.canonical ?? token.lower).toLowerCase());
const DAILY_TIMES = "เวลา";
const DAILY_TIMES_CANONICAL: Readonly<Record<string, string>> = { 2: "bid", 3: "tid", 4: "qid" };

/** "วันละ 3 เวลา" and "3 มื้อ" count doses in a day, like "วันละ 3 ครั้ง".
 * "วันที่ 3 เวลา 08:00" is a date and its clock. */
function joinThaiDailyTimes(tokens: LexToken[], input: string): void {
  for (let index = 1; index < tokens.length; index++) {
    const head = tokens[index], count = tokens[index - 1], next = tokens[index + 1], lead = tokens[index - 2];
    if (head.original !== MEAL_SLOT && head.original !== DAILY_TIMES) continue;
    const value = count.value ?? DOSE_NUMBER_WORDS.get(count.canonical ?? count.lower);
    if (value === undefined || !Number.isInteger(value) || value < 1 ||
        !/^\s*$/u.test(input.slice(count.sourceEnd, head.sourceStart))) continue;
    const daily = lead?.canonical === "daily";
    if (!daily && next && /^[0-9๐-๙]/u.test(next.original) && !(lead && isDoseUnitToken(lead))) continue;
    if (daily) tokens[index] = { ...head, canonical: "times" };
    // "รับประทานอาหารให้ครบ 3 มื้อ" counts the meals themselves.
    else if (DAILY_TIMES_CANONICAL[value] && !lead?.original.endsWith("ที่") && (head.original === DAILY_TIMES ||
        lead && (isDoseUnitToken(lead) || lead.canonical === "meal" && /^(?:before|after|with)$/u.test(tokens[index - 3]?.canonical ?? ""))))
      tokens.splice(--index, 2, mergeSourceSpan(tokens, index, index + 1, input, DAILY_TIMES_CANONICAL[value]));
  }
}

const MEAL_SLOT_DAYPARTS = new Set(["morning", "noon", "evening"]);
const MEAL_SLOT_RELATIONS = new Set(["before", "after", "with"]);

/** มื้อ counts meals: "อาหารมื้อเย็น" is dinner, "หลังมื้อเช้า" is after breakfast
 * and "ทุกมื้ออาหาร" is every meal. A dose slot ("ยามื้อเย็น") keeps its own head. */
function joinThaiMealSlots(tokens: LexToken[], input: string): void {
  const word = (index: number): string => tokens[index] ? tokens[index].canonical ?? tokens[index].lower : "";
  const touches = (index: number): boolean => index > 0 && !!tokens[index] && index < tokens.length &&
    /^\s*$/u.test(input.slice(tokens[index - 1].sourceEnd, tokens[index].sourceStart));
  const followsDose = (index: number): boolean => touches(index) && isDoseUnitToken(tokens[index - 1]);
  // The last meal named, while its dayparts are still being listed.
  let listing = false;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.original !== MEAL_SLOT) {
      if (word(index) === "meal") listing = true;
      else if (!MEAL_SLOT_DAYPARTS.has(word(index)) && !ACTION_COORDINATION_CONNECTORS.has(word(index)) &&
          !RANGE_CONNECTORS.has(word(index)) && token.original !== "," && token.original !== "/") listing = false;
      continue;
    }
    const every = touches(index) && tokens[index - 1].original === "ทุก" ? 1 : 0;
    const before = touches(index) ? word(index - 1) : "", after = touches(index + 1) ? word(index + 1) : "";
    if (touches(index) && tokens[index - 1].original === "ระหว่าง" && (after === "meal" || !MEAL_SLOT_DAYPARTS.has(after))) {
      // "ระหว่างมื้ออาหาร" is the time between meals, not a meal.
      const length = after === "meal" ? 2 : 1;
      tokens[index - 1] = { ...tokens[index - 1], canonical: "between" };
      tokens.splice(index, length, mergeSourceSpan(tokens, index, index + length - 1, input, "meals"));
      continue;
    }
    if (after === "meal") {
      index -= every;
      tokens.splice(index, 2 + every, mergeSourceSpan(tokens, index, index + 1 + every, input, "meal"));
    }
    else if (before === "meal") tokens.splice(--index, 2, mergeSourceSpan(tokens, index, index + 1, input, "meal"));
    else if (every && touches(index - 1) && word(index - 2) === "meal" && !MEAL_SLOT_DAYPARTS.has(after)) {
      index -= 2;
      tokens.splice(index, 3, mergeSourceSpan(tokens, index, index + 2, input, "meal"));
    } else if (every && !after && followsDose(index - 1)) {
      tokens.splice(--index, 2, mergeSourceSpan(tokens, index, index + 1, input, "meal"));
    } else if (MEAL_SLOT_RELATIONS.has(before) && MEAL_SLOT_DAYPARTS.has(after)) tokens[index] = { ...token, canonical: "meal" };
    else if (MEAL_SLOT_DAYPARTS.has(after) && (listing || followsDose(index))) {
      tokens.splice(index, 2, mergeSourceSpan(tokens, index, index + 1, input, after));
    } else continue;
    listing = true;
  }
}

export function applyThaiLocaleLexicon(tokens: readonly LexToken[], input: string, clockSuffixProbe = false): LexToken[] {
  // Only numeric dates with adjoining digits and / or - can need the
  // structural numeric-date token split. Ordinary Thai SIGs skip the date
  // list scanner; English textual dates contain no numeric token cuts here.
  const dateBounded = !clockSuffixProbe && /[0-9๐-๙][/-][0-9๐-๙]/u.test(input)
    ? splitTokensAtRecognizedThaiDateBoundaries(tokens, input, { locale: "th" })
    : tokens;
  const prepared = splitThaiGrammarPrefixTokens(splitThaiQuantityTokens(dateBounded, input, clockSuffixProbe));
  const normalized: LexToken[] = [];
  let cursor = 0;

  while (cursor < prepared.length) {
    const exclusion = excludedWeekdayAt(prepared, cursor, input);
    if (exclusion) {
      normalized.push(...exclusion.tokens);
      cursor += exclusion.length;
      continue;
    }
    const knownCompound = knownDomainCompoundAt(prepared, cursor, input);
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

    // "เฉพาะบริเวณเข่า" restricts the named anatomy, as "เฉพาะเข่า" does.
    if (prepared[cursor].lower === "เฉพาะ" && SITE_LOCATIVES.has(prepared[cursor + 1]?.lower) && prepared[cursor + 2]) {
      const site = knownDomainCompoundAt(prepared, cursor + 2, input)?.token ?? prepared[cursor + 2];
      if (DEFAULT_BODY_SITE_SNOMED[site.original]) {
        normalized.push(mergeSourceSpan(prepared, cursor, cursor + 1, input, "only"));
        cursor += 2;
        continue;
      }
    }
    const token = prepared[cursor];
    const phraseCandidates = token.kind === LexKind.Word
      ? LOCALE_PHRASES_BY_FIRST_WORD.get(token.lower) : undefined;
    let matchedPhrase: LocalePhrase | undefined;
    if (phraseCandidates) for (const phrase of phraseCandidates) {
      if (phraseMatches(prepared, cursor, phrase)) {
        matchedPhrase = phrase;
        break;
      }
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
    // Thai decimals and compact comparative numbers retain their original
    // source while sharing the existing numeric grammar with ASCII digits.
    const clock = token.canonical ? undefined : englishCompactClockLexeme(token.lower);
    const next = prepared[cursor + 1];
    const decimal = token.kind === LexKind.Number && token.lower.includes(".") &&
      !(next && isClinicalNumericUnit(canonicalLocaleLexeme(next.lower) ?? normalizeUnit(next.lower)));
    const canonical = token.canonical ?? canonicalLocaleLexeme(token.lower) ?? clock ??
      ((/^[~≈<>≥≤]/u.test(token.lower) || decimal) && /[๐-๙]/u.test(token.lower)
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

  if (!clockSuffixProbe && (input.includes(MEAL_SLOT) || input.includes(DAILY_TIMES))) joinThaiDailyTimes(normalized, input);
  if (!clockSuffixProbe && input.includes(MEAL_SLOT)) joinThaiMealSlots(normalized, input);

  let end = 0;
  let durationRangeStarts: number[] | undefined;
  for (let index = 0; index < normalized.length; index += 1) {
    const token = normalized[index], dot = normalized[index + 1];
    // The segmenter can split either half of a registered paired-site phrase.
    // Join it after compound recognition so a following count gets the site's unit.
    if (token.original === distributive && end && !clockSuffixProbe) {
      const previous = normalized[end - 1];
      const phrase = input.slice(previous.sourceStart, token.sourceEnd);
      if (DEFAULT_BODY_SITE_SNOMED[phrase]?.pairedDoseScopeI18n?.th === distributive) {
        normalized[end - 1] = mergeSourceSpan([previous, token], 0, 1, input);
        normalized[end - 1].index = end - 1;
        continue;
      }
    }
    if (token.lower === "ครึ่ง" && foldThaiPostunitFraction(normalized, end, token, dot, input,
        durationRangeStarts?.[durationRangeStarts.length - 1])) continue;
    if (token.lower === "ระหว่าง" && token.canonical === undefined && dot && thaiRangeNumber(dot))
      (durationRangeStarts ??= []).push(end);
    token.index = end;
    if (!clockSuffixProbe) {
      const start = token.sourceStart;
      if (input.startsWith(distributive, start)) {
        token.siteMarker = { kind: "distributive", sourceEnd: start + distributive.length };
      } else for (const suffix of bilateralSuffixes) {
        if (!input.startsWith(suffix, start)) continue;
        token.siteMarker = { kind: "bilateral", sourceEnd: start + suffix.length, nominalSuffix: suffix };
        break;
      }
    }
    // This provider owns raw suffix recognition; shared readers consume only its extent.
    for (const suffix of lexicalSource.clockSuffixSequences) {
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
    normalized[end++] = token;
  }
  normalized.length = end;
  // Complete the range after the existing post-unit fraction fold, which
  // may move the connector and change the lower amount.
  if (durationRangeStarts) for (const start of durationRangeStarts) completeThaiDurationRange(normalized, start);
  return normalized;
}
