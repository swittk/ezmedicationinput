import {declaredLocaleLexer,type DeclaredMedicationLexicon} from "./declared-locale";
import {EventTiming,FhirPeriodUnit,type ParseOptions} from "../types";
import { changeProvider } from "../native-callbacks";
import { compileMedicationDateLexicon, type RelativeCivilDateLexicon, type MedicationDateLexicon, type MedicationDateLexicalFeatures } from "../date-interpretation";
import { baseLanguageTag, localizedConfig } from "../localization";
import { inferMedicationLocale } from "../locale-detection";
import { listMedicationInstructionActions } from "../instruction-action-terminology";
import { listMedicationInstructionConcepts } from "../instruction-concept-terminology";
import { getRelationLocaleSuggestionLexemes } from "../relation-terminology";
import { LexToken } from "./token-types";
import lexicalSource from "../hpsg/lexical-classes.json";
import { setMedicationScriptBoundaries,intlMedicationWordSegmenter,type MedicationSurfaceSegmenter } from "./surface-segmenter";
import {THAI_PHRASES} from "#stock/thai";
import { applyEnglishLocaleLexicon, englishScriptBoundary } from "./locales/en";
import {
  applyThaiLocaleLexicon,
  listThaiMedicationLocaleLexemes
} from "./locales/th";

export interface MedicationLocaleLexeme {
  surface: string;
  canonical: string;
}

/** Original words licensed by a language pack; numbered calendar, position and
 * interval relations are shared. Missing terminology grants no surface form. */
/** Local nouns referring to one complete program, its repetitions, and whether the first one is included. */
export interface RelativeCourseGovernor {readonly words:readonly string[];readonly kind:"initial"|"following"}
export interface TreatmentCycleLexicon {
 /** An ordinary day ordinal requires an overt cycle frame. A named head
  * already supplies that domain; starting day is not a list of visits. */
 readonly dayHeads?:readonly {words:readonly string[];self:boolean;onset?:boolean}[];
 readonly perDomain?:readonly (readonly string[])[];
 readonly strictExcess?:readonly (readonly string[])[];
 readonly domainFrames?:readonly {words:readonly string[];concept?:string}[];
 readonly quantifiedFrames?:readonly (readonly string[])[];
 readonly intervalDayNouns?:readonly (readonly string[])[];
 readonly reviewQualifiers?:readonly (readonly string[])[];
 readonly countNouns?:readonly (readonly string[])[];
 readonly programInstruction?:readonly (readonly string[])[];
 readonly intervalHeads?:readonly (readonly string[])[];
 readonly selfReference?:readonly (readonly string[])[];
 readonly inclusiveCountTails?:readonly (readonly string[])[];
 readonly countIntroducers?:readonly (readonly string[])[];
}
export interface MonthlyCalendarLexicon {
  readonly ordinalWords?: Readonly<Record<string,number>>;
  readonly ordinalArticles?: readonly (readonly string[])[];
  readonly dayHeads?: readonly (readonly string[])[];
  readonly monthFrames?: readonly (readonly string[])[];
  readonly postOrdinalMarker?: readonly (readonly string[])[];
  /** An already selected unit (day/week) can take an ordinal directly, e.g. Thai ที่. */
  readonly unitOrdinalMarker?: readonly (readonly string[])[];
  readonly postLast?: readonly (readonly string[])[];
}
/** A multiplicative interval head ("alternate") or its cardinal modifier
 * ("every other") selects an original temporal unit/civil weekday. */
export interface PeriodMultiplierTerm {readonly words:readonly string[];readonly scope:"governed"|"standalone";readonly multiplier:number;
 /** An idiomatic closed recurrent position, as opposed to an open unit selector. */
 readonly position?:{readonly when:EventTiming;readonly unit:FhirPeriodUnit}}
export interface MedicationLexerLocalePack {
  relativeCivilDates?:RelativeCivilDateLexicon;
  readonly nonclinicalClosings?:readonly string[];
  treatmentCycle?:TreatmentCycleLexicon;
  readonly relativeCourseGovernors?:readonly RelativeCourseGovernor[];
  readonly periodMultipliers?:readonly PeriodMultiplierTerm[];
  /** Original distributive-period words which may remain separate tokens in mixed-language text. */
  readonly distributivePeriodForms?:readonly (readonly string[])[];
  monthlyCalendar?: MonthlyCalendarLexicon;
  /** A registered script can delimit adjacent words without an ICU segmenter. */
  scriptBoundary?: RegExp;
  locale: string;
  /** Options carry the caller's unit vocabulary. A suffix probe supplies
   * only the bounded clock operand, with offsets into the full input. */
  apply(tokens: readonly LexToken[], input: string, options?: ParseOptions, clockSuffixProbe?: boolean): LexToken[];
  /** Provider-owned canonical token completion retained by vocabulary replacements. */
  completeTokens?(tokens: readonly LexToken[], input: string, options?: ParseOptions, clockSuffixProbe?: boolean): LexToken[];
  listLexemes?(): MedicationLocaleLexeme[];
  /** Raw suffix inventory for this provider's bounded surface lookahead.
   * Its apply/completeTokens owner supplies clockSuffixLength on selected tokens.
   * Omit to inherit; an explicit undefined restores an empty inventory. */
  clockSuffixSequences?: readonly (readonly string[])[];
  /** Canonical support heads that can join an adjacent medication method. */
  joinedMethodAuxiliaries?: readonly string[];
  /** Word boundaries require this pack before advice can select lexical heads. */
  requiresWordSegmentation?: boolean;
  defaultCalendars?: string[];
  dateOrder?:import("../types").MedicationDateOrder;
  /** Declarative lexical slots for the existing structural date grammar.
   * Omitting both date fields retains prior capabilities; explicit undefined clears them. */
  dateLexicon?: MedicationDateLexicon;
  /** Prepared once by registration, never compiled on a parse path. */
  dateLexicalFeatures?: MedicationDateLexicalFeatures;
}

const LOCALE_PACKS = new Map<string, MedicationLexerLocalePack>();
const JOINED_METHOD_LOCALES = new Map<string, Set<string>>();
let localePackRevision = 0;

const declaredLocales=new Map<string,{readonly segment?:MedicationSurfaceSegmenter["segment"]}>();
/** When present, this locale's whole input uses the registered standard
 * tokenizer, not a mutable procedural script segmenter or foreign detector. */
export const declaredSurfaceTokenizer=(locale:string|undefined)=>locale?declaredLocales.get(baseLanguageTag(locale)??locale.toLowerCase()):undefined;
/** A verified pack cannot be silently replaced with a procedural pre-parser
 * under the same public locale. Explicit re-registration of declarations is
 * the supported replacement. Existing independent legacy locales retain their API. */
export function registerMedicationLexerLocalePack(pack: MedicationLexerLocalePack): void {
  if(declaredLocales.has(baseLanguageTag(pack.locale)??pack.locale.toLowerCase()))
    throw TypeError("This locale uses declared medication language registration");
  installLexer(pack,false);
}
export function registerDeclaredMedicationLexer(locale:string,declaration:DeclaredMedicationLexicon):void {
  if("apply" in declaration||"completeTokens" in declaration)
    throw TypeError("A declared medication lexicon cannot install a procedural token callback");
  const key=baseLanguageTag(locale)??locale.toLowerCase();
  const pack=declaredLocaleLexer(key,declaration);
  const segment=declaration.tokenization==="intl-words"?intlMedicationWordSegmenter(key):undefined;
  if(declaration.tokenization==="intl-words"&&!segment)throw Error("Intl word segmentation is not available for "+key);
  installLexer(pack,true);declaredLocales.set(key,{segment});
}
function installLexer(pack:MedicationLexerLocalePack,replacing:boolean):void {
  changeProvider();
  const locale = baseLanguageTag(pack.locale) ?? pack.locale.toLowerCase();
  const installed = LOCALE_PACKS.get(locale),previous = replacing?undefined:installed;
  const joinedMethodAuxiliaries = "joinedMethodAuxiliaries" in pack
    ? pack.joinedMethodAuxiliaries : previous?.joinedMethodAuxiliaries;
  // A saved pack can restore absent date fields explicitly; only omission inherits.
  const retainDates = !("dateLexicon" in pack) && !("dateLexicalFeatures" in pack);
  const scriptBoundary = "scriptBoundary" in pack ? pack.scriptBoundary : previous?.scriptBoundary;
  LOCALE_PACKS.set(locale, { ...pack, locale, scriptBoundary,
    relativeCivilDates:"relativeCivilDates" in pack?pack.relativeCivilDates:previous?.relativeCivilDates,
    nonclinicalClosings:"nonclinicalClosings" in pack?pack.nonclinicalClosings:previous?.nonclinicalClosings,
    relativeCourseGovernors:"relativeCourseGovernors" in pack?pack.relativeCourseGovernors:previous?.relativeCourseGovernors,
    treatmentCycle:"treatmentCycle" in pack?pack.treatmentCycle:previous?.treatmentCycle,
    distributivePeriodForms:"distributivePeriodForms" in pack?pack.distributivePeriodForms:previous?.distributivePeriodForms,
    periodMultipliers:"periodMultipliers" in pack?pack.periodMultipliers:previous?.periodMultipliers,
    monthlyCalendar:"monthlyCalendar" in pack?pack.monthlyCalendar:previous?.monthlyCalendar,
    completeTokens: pack.completeTokens ?? previous?.completeTokens,
    clockSuffixSequences: "clockSuffixSequences" in pack ? pack.clockSuffixSequences : previous?.clockSuffixSequences,
    joinedMethodAuxiliaries,
    requiresWordSegmentation: pack.requiresWordSegmentation ?? previous?.requiresWordSegmentation,
    defaultCalendars: pack.defaultCalendars ?? previous?.defaultCalendars,
    dateOrder:pack.dateOrder ?? previous?.dateOrder,
    dateLexicon: pack.dateLexicon ?? (retainDates ? previous?.dateLexicon : undefined),
    dateLexicalFeatures: pack.dateLexicon
      ? compileMedicationDateLexicon(pack.dateLexicon)
      : pack.dateLexicalFeatures ?? (retainDates ? previous?.dateLexicalFeatures : undefined)
  });
  if (scriptBoundary !== installed?.scriptBoundary) setMedicationScriptBoundaries(LOCALE_PACKS.values());
  if (joinedMethodAuxiliaries !== installed?.joinedMethodAuxiliaries) {
    JOINED_METHOD_LOCALES.clear();
    for (const [registeredLocale, registeredPack] of LOCALE_PACKS) {
      for (const lead of registeredPack.joinedMethodAuxiliaries ?? []) {
        let locales = JOINED_METHOD_LOCALES.get(lead);
        if (!locales) {
          locales = new Set();
          JOINED_METHOD_LOCALES.set(lead, locales);
        }
        locales.add(registeredLocale);
      }
    }
  }
  localePackRevision += 1;
}

export function getJoinedMedicationMethodLocales(lead: string): ReadonlySet<string> | undefined {
  return JOINED_METHOD_LOCALES.get(lead);
}

export function medicationLexerLocalePackRevision(): number {
  return localePackRevision;
}

export function getMedicationLexerLocalePack(locale: string): MedicationLexerLocalePack | undefined {
  return LOCALE_PACKS.get(baseLanguageTag(locale) ?? locale.toLowerCase());
}

function cloneAndReindex(tokens: readonly LexToken[]): LexToken[] {
  return tokens.map((token, index) => ({ ...token, index }));
}

export function applyLocaleLexicon(
  tokens: readonly LexToken[],
  input: string,
  locale?: string,
  options?: ParseOptions,
  clockSuffixProbe = false
): LexToken[] {
  const resolvedLocale = baseLanguageTag(locale) ?? inferMedicationLocale(input, "en");
  const pack = getMedicationLexerLocalePack(resolvedLocale) ?? getMedicationLexerLocalePack("en");
  if (!pack) return cloneAndReindex(tokens);
  const applied = pack.apply(tokens, input, options, clockSuffixProbe);
  return pack.completeTokens && pack.completeTokens !== pack.apply
    ? pack.completeTokens(applied, input, options, clockSuffixProbe) : applied;
}

/** Parser-owned locale lexemes for bounded autocomplete/discovery surfaces. */
export function listMedicationLocaleLexemes(locale: string): MedicationLocaleLexeme[] {
  const result: MedicationLocaleLexeme[] = [];
  const seen = new Set<string>();
  const add = (surface: string | undefined, canonical: string | undefined) => {
    const clean = surface?.trim();
    if (!clean || !canonical) return;
    const key = `${clean}\u0000${canonical}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ surface: clean, canonical });
  };

  for (const lexeme of getRelationLocaleSuggestionLexemes(locale)) {
    if (!/\s/u.test(lexeme.surface)) add(lexeme.surface, lexeme.canonical);
  }
  for (const definition of listMedicationInstructionActions()) {
    for (const surface of localizedConfig(definition.localeAliases, locale) ?? []) add(surface, definition.code);
  }
  for (const definition of listMedicationInstructionConcepts()) {
    for (const surface of localizedConfig(definition.localeAliases, locale) ?? []) add(surface, definition.code);
  }
  for (const lexeme of getMedicationLexerLocalePack(locale)?.listLexemes?.() ?? []) {
    add(lexeme.surface, lexeme.canonical);
  }
  return result;
}

// Stock clinical notes and editable unresolved source may mix these two
// terminologies. Both packs license the same original terms; external packs
// retain their own declared vocabulary.
const originalDistributiveForms=THAI_PHRASES.filter(r=>r.distributivePeriod).map(r=>r.parts);
const originalUnitOrdinalMarkers=lexicalSource.ordinalWeekStageHeaders.ordinalFillers.map(s=>[s]);
const stockClosings=["thanks","thank you","please","many thanks","ขอบคุณ","ขอบคุณครับ","ขอบคุณค่ะ"] as const;
const stockCycle:TreatmentCycleLexicon={perDomain:[["per"],["in","each"],["ต่อ"],["ใน","แต่ละ"]],strictExcess:[["more","than"],["longer","than"],["เกิน"]],dayHeads:[
 ...[["cycle","day"],["cycle","days"],["on","cycle","day"],["on","cycle","days"],["วัน","ที่","ของ","รอบ"]].map(words=>({words,self:true})),
 ...[["on","day"],["on","days"],["วัน","ที่"],["ใช้","ใน","วัน","ที่"]].map(words=>({words,self:false})),
 ...[["starting","on","day"],["เริ่ม","วัน","ที่"]].map(words=>({words,self:false,onset:true}))],
 domainFrames:[...[["of","each","cycle"],["of","the","cycle"],["ของ","รอบ"]].map(words=>({words})),
 ...[["of","the","menstrual","cycle"],["of","each","menstrual","cycle"],["ของ","รอบเดือน"]].map(words=>({words,concept:"menstrual-cycle"}))],
 quantifiedFrames:[["of","every"],["of","each"]],intervalDayNouns:[["-day","cycle"],["day","cycle"],["days","cycle"]],
 reviewQualifiers:[["unresolved","cycle","timing"],["ยัง","ระบุ","เวลา","ใน","รอบ","ไม่","ได้"]],
 countNouns:[["cycle"],["cycles"],["รอบ"]],
 programInstruction:[["perform","this","schedule"],["perform","this","regimen"],["ใช้","แผนการ","ใช้","ยา","นี้"]],
 intervalHeads:[["cycle","interval:"],["cycle","interval"],["ระยะ","รอบ","การ","ใช้","ยา",":"]],
 countIntroducers:[["รวม"],["จำนวน"]],selfReference:[["this","schedule"],["this","regimen"],["this","course"],["แผนการ","ใช้","ยา","นี้"]],
 inclusiveCountTails:[["total"],["total",",","including","the","first","cycle"],["นับ","รวม","รอบ","แรก"]]};
const stockRelativeDates:RelativeCivilDateLexicon = {referenceNouns:["date","day","วันที่"],deicticDays:[
  {surface:"today",daysAfterOrder:0},{surface:"วันนี้",daysAfterOrder:0},
  {surface:"tomorrow",daysAfterOrder:1},{surface:"พรุ่งนี้",daysAfterOrder:1}
]};
registerMedicationLexerLocalePack({
  locale: "en",relativeCivilDates:stockRelativeDates,nonclinicalClosings:stockClosings,treatmentCycle:stockCycle,distributivePeriodForms:originalDistributiveForms,periodMultipliers:[
    ...lexicalSource.alternateIntervalQuantities.map(w=>({words:[w],scope:"governed" as const,multiplier:2})),
    ...lexicalSource.alternateIntervalLeads.map(w=>({words:[w],scope:"standalone" as const,multiplier:2}))
  ], monthlyCalendar:{unitOrdinalMarker:originalUnitOrdinalMarkers,
    ordinalWords:{...lexicalSource.intervalOrdinalWords,...lexicalSource.monthlyWeekdayOrdinals}, ordinalArticles:[["the"]],dayHeads:[["day"],["days"]],
    monthFrames:[["of","each","month"],["of","every","month"],["each","month"],["every","month"]]
  }, scriptBoundary: englishScriptBoundary, apply: applyEnglishLocaleLexicon, completeTokens: applyEnglishLocaleLexicon
});

registerMedicationLexerLocalePack({
  locale: "th",relativeCourseGovernors:[{words:["ต่อ","อีก"],kind:"following"}],relativeCivilDates:stockRelativeDates,nonclinicalClosings:stockClosings,treatmentCycle:stockCycle,distributivePeriodForms:originalDistributiveForms,periodMultipliers:lexicalSource.alternateEventCadences
    .filter(r=>lexicalSource.everyIntervalTokens.indexOf(r.parts[0])<0).map(r=>({words:r.parts,scope:"standalone",
      multiplier:r.period,position:{when:EventTiming[r.when as keyof typeof EventTiming],unit:r.periodUnit as FhirPeriodUnit}})),monthlyCalendar:{unitOrdinalMarker:originalUnitOrdinalMarkers,
    dayHeads:[["วัน","ที่"],["วันที่"]],monthFrames:[["ของ","ทุกเดือน"],["ทุกเดือน"],["ของ","แต่ละ","เดือน"]],
    postOrdinalMarker:[["ครั้ง","ที่"]],postLast:[["สุดท้าย"]]
  },
  clockSuffixSequences: lexicalSource.clockSuffixSequences,
  joinedMethodAuxiliaries: ["use"],
  requiresWordSegmentation: true,
  defaultCalendars: ["buddhist", "gregory"],
  apply: applyThaiLocaleLexicon,
  listLexemes: () => listThaiMedicationLocaleLexemes("th")
});
