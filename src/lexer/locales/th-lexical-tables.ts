import { DAY_OF_WEEK_TOKENS, DEFAULT_BODY_SITE_SNOMED, DEFAULT_ROUTE_SYNONYMS, DEFAULT_UNIT_SYNONYMS, EVENT_TIMING_TOKENS, TIMING_ABBREVIATIONS } from "../../maps";
import { DEFAULT_SYMPTOM_DEFINITIONS } from "../../symptom-terminology";
import { listBodySiteRelationDefinitions, getRelationLocaleLexemeAliases, getRelationLocalePhrases, getRelationSplitPrefixes, relationHasGrammarFeature, resolveActionRelationSurface } from "../../relation-terminology";
import unitTerminologySource from "../../unit-terminology.json";
import instructionActionSource from "../../instruction-action-terminology.json";
import instructionConceptSource from "../../instruction-concept-terminology.json";
import adviceRulesSource from "../../advice-rules.json";
import meaningTerminologySource from "../meaning-terminology.json";
import lexicalSource from "../../hpsg/lexical-classes.json";
import { lookupThaiLocaleLexeme } from "./th-lexeme-lookup";

export interface LocalePhrase {
  parts: readonly string[];
  canonical: string;
  unitDenominator?: true;
  countedFrequency?: true;
  universalPeriod?: true;
  distributivePeriod?: true;
}

export interface UnitTerminologySource {
  terms?: Array<{ unit?: string; aliases?: string[]; parseAsDose?: boolean }>;
}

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
  "ทุกๆ": "every",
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
  "สามารถ": "can",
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
  "เริ่ม": "start",
  "จำเป็น": "needed",
  "ออกกำลังกาย": "exercise",
  "การออกกำลังกาย": "exercise",
  "วันเว้นวัน": "qod",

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
  "ครั้ง": "times",
  "จำนวน": "total",
  "เช้า": "morning",
  "เที่ยง": "noon",
  "เที่ยงคืน": "00:00",
  "ตอนเที่ยงคืน": "00:00",
  "กลางวัน": "noon",
  "บ่าย": "afternoon",
  "เย็น": "evening",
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
  "ชม": "hour",
  "ชม.": "hour",
  "วัน": "day",
  "สัปดาห์": "week",
  "เดือน": "month",
  "ปี": "year",

  // dose units
  "มิลลิลิตร": "ml",
  "มล": "ml",
  "มล.": "ml",
  "มิลลิกรัม": "mg",
  "มก": "mg",
  "มก.": "mg",
  "ไมโครกรัม": "mcg",
  "กรัม": "g",
  "เม็ด": "tab",
  "แคปซูล": "cap",
  "หยด": "drop",
  "พัฟ": "puff"
};

const THAI_LEXEME_ALIASES: Record<string, string> = { ...NON_RELATION_THAI_LEXEME_ALIASES };
for (const [surface, canonical] of getRelationLocaleLexemeAliases("th")) {
  if (!/\s/u.test(surface)) THAI_LEXEME_ALIASES[surface] = canonical;
  // The same registered Thai phrase can arrive joined or ICU-segmented.
  // Its complete identity must precede any contained shorter relation.
  else THAI_LEXEME_ALIASES[surface.replace(/\s+/gu, "")] ??= canonical;
}

// Thai evening hours are a six-hour lexical clock, not a six-hour cadence.
// Select its complete numeral+classifier spelling, including fused source
// and the optional half hour; do not normalize the numeral in isolation.
const eveningHours:LocalePhrase[]=[];
for(const word of Object.keys(NON_RELATION_THAI_LEXEME_ALIASES)){
  const canonical=NON_RELATION_THAI_LEXEME_ALIASES[word];
  const n=(lexicalSource.frequencyNumberWords as Readonly<Record<string,number>>)[canonical];
  if(!(n>=1&&n<=6))continue;
  const h=((18+n)%24<10?"0":"")+((18+n)%24);
  for(const number of [word,String(n),String.fromCharCode(0x0e50+n)]){
    const whole=number+"ทุ่ม";
    for(const [minute,suffix] of [["30","ครึ่ง"],["00",""]] as const){
      const value=h+":"+minute;
      if(suffix){eveningHours.push({parts:[number,"ทุ่ม",suffix],canonical:value},{parts:[whole,suffix],canonical:value});}
      else eveningHours.push({parts:[number,"ทุ่ม"],canonical:value});
      THAI_LEXEME_ALIASES[whole+suffix]=value;
    }
  }
}

export interface DeclarativeTerminologySource {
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

// Autocomplete reads only these two fixed fields. Keeping their original
// aliases releases unrelated raw action/concept records after initialization.
const DECLARATIVE_LOCALE_SUGGESTIONS = (function collectDeclarativeLocaleSuggestions(
  actions: DeclarativeTerminologySource["actions"],
  concepts: DeclarativeTerminologySource["concepts"]
): Array<{ code: string; localeAliases: Record<string, string[]> }> {
  const result: Array<{ code: string; localeAliases: Record<string, string[]> }> = [];
  function append(entries: DeclarativeTerminologySource["actions"]): void {
    for (const entry of entries ?? []) {
      // Autocomplete requires a declared code and localized aliases.
      if (entry.code && entry.localeAliases) result.push({ code: entry.code, localeAliases: entry.localeAliases });
    }
  }
  append(actions);
  append(concepts);
  return result;
})(
  (instructionActionSource as DeclarativeTerminologySource).actions,
  (instructionConceptSource as DeclarativeTerminologySource).concepts
);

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

function registerDeclarativeAdviceStyleAliases(source: AdviceStyleLexiconSource): void {
  const rules = source.rules ?? [];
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
registerDeclarativeAdviceStyleAliases(adviceRulesSource as AdviceStyleLexiconSource);

const THAI_DAY_GROUP_TERMS = Object.keys(meaningTerminologySource.dayGroups)
  .filter((term) => /[\u0E00-\u0E7F]/u.test(term));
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
// A material can close a word before an attached measurement without a coded concept.
registerKnownThaiTerms(["สบู่", "เกลือ"]);
// A word breaker can split a declared quantifier before a dose noun.
registerKnownThaiTerms(Object.keys(lexicalSource.doseTargetQuantifiers));
registerKnownThaiTerms(Object.keys(DEFAULT_BODY_SITE_SNOMED));
// The same original spatial lexemes are words even when an ICU break
// falls inside one. This supplies boundaries only, never a Site or Route.
for(const definition of listBodySiteRelationDefinitions())if(definition.locative){
  registerKnownThaiTerms(definition.aliases);
  const form=definition.realization.th;
  if(form?.strategy==="prefix")registerKnownThaiTerms([form.surface]);
}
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
  .filter(surface => EVENT_TIMING_TOKENS[lookupThaiLocaleLexeme(surface, THAI_LEXEME_ALIASES, DECLARATIVE_THAI_CANONICAL, DECLARATIVE_LOCALE_CANONICAL) ?? surface])
  .sort((left, right) => right.length - left.length);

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
  ...eveningHours,
  ...THAI_WEEKDAY_RECURRENCE_PHRASES,
  ...getRelationLocalePhrases("th"),
  { parts: ["มื้อ", "อาหาร"], canonical: "meal" },
  { parts: ["ข้าง", "ซ้าย"], canonical: "left" },
  { parts: ["ข้าง", "ขวา"], canonical: "right" },
  { parts: ["วัน", "นัด", "ครั้ง", "ถัด", "ไป"], canonical: "next-appointment" },
  { parts: ["นัด", "ครั้ง", "ถัด", "ไป"], canonical: "next-appointment" },
  { parts: ["วัน", "นัด", "ครั้ง", "หน้า"], canonical: "next-appointment" },
  { parts: ["นัด", "ครั้ง", "หน้า"], canonical: "next-appointment" },
  { parts: ["หลัง", "ตื่น", "นอน"], canonical: "wake" },
  { parts: ["ตื่น", "นอน"], canonical: "wake" },
  { parts: ["ยา", "พ่น"], canonical: "inhaler" },
  { parts: ["ยา", "เหน็บ", "ช่อง", "คลอด"], canonical: "pessary" },
  { parts: ["ยา", "เหน็บ", "ช่องคลอด"], canonical: "pessary" },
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
  { parts: ["วัน", "ละ", "ครั้ง"], canonical: "daily", countedFrequency: true },
  { parts: ["สัปดาห์", "ละ", "ครั้ง"], canonical: "weekly", countedFrequency: true },
  { parts: ["เดือน", "ละ", "ครั้ง"], canonical: "monthly", countedFrequency: true },
  { parts: ["ปี", "ละ", "ครั้ง"], canonical: "yearly", countedFrequency: true },
  { parts: ["ทำความ", "สะอาด"], canonical: "clean" },
  { parts: ["ทุก", "สัปดาห์"], canonical: "weekly" },
  { parts: ["ทุก", "เดือน"], canonical: "monthly" },
  { parts: ["ทุก", "ปี"], canonical: "yearly" },
  { parts: ["ทุก", "วัน"], canonical: "daily", universalPeriod: true },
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
  { parts: ["ชั่วโมง", "ละ"], canonical: "hourly", distributivePeriod: true },
  { parts: ["สัปดาห์", "ละ"], canonical: "weekly", distributivePeriod: true },
  { parts: ["เดือน", "ละ"], canonical: "monthly", distributivePeriod: true },
  { parts: ["ปี", "ละ"], canonical: "yearly", distributivePeriod: true },
  { parts: ["วัน", "ละ"], canonical: "daily", unitDenominator: true, distributivePeriod: true }
];

const DOSE_UNIT_CANONICALS = new Set(
  ((unitTerminologySource as UnitTerminologySource).terms ?? [])
    .filter((term) => term.parseAsDose !== false && term.unit)
    .map((term) => term.unit!.toLowerCase())
);

export {
  DOSE_UNIT_CANONICALS,
  THAI_PHRASES,
  THAI_LEXEME_ALIASES,
  DECLARATIVE_LOCALE_SUGGESTIONS,
  THAI_GRAMMAR_PREFIXES,
  DECLARATIVE_THAI_CANONICAL,
  DECLARATIVE_LOCALE_CANONICAL,
  DECLARATIVE_LOCALE_PHRASES,
  KNOWN_THAI_DOMAIN_TERMS,
  THAI_EVENT_NOMINAL_PREFIXES
};
