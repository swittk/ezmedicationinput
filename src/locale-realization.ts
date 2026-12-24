import source from "./locale-realization.json";
import { localizedConfig, localizedValue, normalizeLocaleTag } from "./localization";

export interface LocaleRealizationProfile {
  tokenSeparator: string;
  quantitySeparator: string;
  durationPrefix: string;
  resultFormationPrefix: string;
  materialPrefix: string;
  measuredSubstanceTemplate: string;
  amountMaterialDestinationTemplate: string;
}

const DEFAULT_PROFILE: LocaleRealizationProfile = {
  tokenSeparator: source.default?.tokenSeparator ?? " ",
  quantitySeparator: source.default?.quantitySeparator ?? " ",
  durationPrefix: source.default.durationPrefix,
  resultFormationPrefix: source.default.resultFormationPrefix,
  materialPrefix: source.default.materialPrefix,
  measuredSubstanceTemplate: source.default.measuredSubstanceTemplate,
  amountMaterialDestinationTemplate: source.default?.amountMaterialDestinationTemplate ??
    "{label} {amount} {material}{destination}"
};

const PROFILES = source.locales as Record<string, Partial<LocaleRealizationProfile>>;
/** Use only translations of the complete selected reason. A missing
 * label leaves the authored wording available for that locale. */
export function localAsNeededLabels(
  reason?: Readonly<Record<string, string>>, stockText?: string, authored?: string
): Record<string, string> {
  if (!reason) return { ...source.localAsNeeded };
  const labels: Record<string, string> = {};
  const patterns: Record<string, string> = source.localAsNeededFor;
  for (const locale of Object.keys(patterns)) {
    const wording = reason[locale];
    if (!wording) continue;
    labels[locale] = patterns[locale].replace("{reason}", wording);
    // Stock English is the definition text. Offer it only when
    // the complete authored finding matches a translated label.
    if (!reason.en && stockText && wording === authored && patterns.en) {
      const english = stockText.replace(/^[A-Z](?=[a-z])/, initial => initial.toLowerCase());
      labels.en = patterns.en.replace("{reason}", english);
    }
  }
  return labels;
}

/** Complete labels retain the overt recurrence of a selected Event. */
export function recurringEventLabels(event: string): Record<string, string> | undefined {
  const labels = (source.recurringEvents as Record<string, Record<string, string>>)[event];
  return labels && { ...labels };
}

const TIME_ARGUMENTS = source.timeArguments as Record<string, Record<string, string>>;
const CADENCE_ARGUMENTS = source.cadenceArguments as Record<string, Record<string, string>>;
const MEDICATION_DOSE_SLOT_NOMINALS = source.medicationDoseSlotNominals as Record<string, Record<string, string>>;

export function localeRealizationProfile(locale: string | undefined): LocaleRealizationProfile {
  const configured = localizedConfig(PROFILES, locale);
  return { ...DEFAULT_PROFILE, ...(configured ?? {}) };
}

export function joinLocalizedTokens(locale: string | undefined, parts: Array<string | undefined>): string {
  const separator = localeRealizationProfile(locale).tokenSeparator;
  return parts.filter((part): part is string => Boolean(part?.length)).join(separator);
}

/** A repetition count has no implied calendar period. */
export function occurrenceCountLabels(count: number, kind?: "bounded" | "additional" | "maximum"): Record<string, string> {
  const labels: Record<string, string> = {};
  const patterns: Record<string, Record<string, string>> = source.occurrenceCount;
  const templates = kind ? patterns[count === 1 ? kind + "One" : kind] : patterns[count] ?? patterns.other;
  for (const locale of Object.keys(templates))
    labels[locale] = renderLocaleTemplate(templates[locale], { count: String(count) });
  return labels;
}

/** A registered interval complement owns both of its boundaries. */
export function clockIntervalLabels(start: string, end: string): Record<string, string> {
  const labels: Record<string, string> = {};
  const templates: Record<string, string> = source.clockInterval;
  for (const locale of Object.keys(templates))
    labels[locale] = renderLocaleTemplate(templates[locale], { start, end });
  return labels;
}

/** Surface, ordering and wording describe a single selected modifier, never a
 * route for administration. English keys come from the original noun lexicon. */
const productQualifiers=source.productAttributes as Record<string,Record<string,string>>;
const productAttributeOrder=source.productAttributeOrder as Record<string,"before"|"after">;
export function productAttributeWording(lemma:string):["before"|"after",string][]{
 const labels:Record<string,string>={en:lemma,...productQualifiers[lemma]};
 return Object.keys(labels).map(locale=>[productAttributeOrder[locale],labels[locale]]);
}
export function attributedActivityLabels(head:Readonly<Record<string,string>>|undefined,lemma:string,focus?:Readonly<Record<string,string>>){
 const out:Record<string,string>={},labels:Record<string,string>={en:lemma,...(focus??productQualifiers[lemma])};
 for(const locale in labels){
  const noun=localizedValue(head,locale);if(!noun)continue;
  const words=focus||productAttributeOrder[locale]==="after"?[noun,labels[locale]]:[labels[locale],noun];
  out[locale]=joinLocalizedTokens(locale,words);
 }
 return out;
}
/** An embedded local event is not a scheduled administrative visit. */
export function positionedActivityLabels(noun:Readonly<Record<string,string>>|undefined,clock?:string,event?:string){
 const labels:Record<string,string>={},templates:Record<string,string>=source.positionedActivity;
 for(const locale of Object.keys(templates)){
   const head=localizedValue(noun,locale),time=(clock?.length===8 && clock.endsWith(":00")?clock.slice(0,5):clock)??(event&&registeredTimeArgument(event,locale));
   if(head&&time)labels[locale]=renderLocaleTemplate(templates[locale],{event:head,time});
 }
 return Object.keys(labels).length?labels:undefined;
}
/** A lexical clock qualifies this dose head without changing the head's code. */
export function clockDoseSlotLabels(clock: string): Record<string, string> {
  const labels: Record<string, string> = {};
  const templates: Record<string, string> = source.clockDoseSlot;
  for (const locale of Object.keys(templates))
    labels[locale] = renderLocaleTemplate(templates[locale], { clock });
  return labels;
}

/** Labels for an already selected complete medication dose-slot nominal. */
export function medicationDoseSlotNominalLabels(event: string): Readonly<Record<string, string>> | undefined {
  return MEDICATION_DOSE_SLOT_NOMINALS[event];
}

/** Compare the complete normalized label of an already selected standard cadence. */
export function matchesCadenceArgument(code: string, text: string): boolean {
  const labels = CADENCE_ARGUMENTS[code];
  for (const locale in labels) {
    if (labels[locale].toLowerCase() === text) return true;
  }
  return false;
}

/** Copy registered labels for a complete lexical recurrence. */
export function cadenceArgumentLabels(code: string): Record<string, string> | undefined {
  const labels = CADENCE_ARGUMENTS[code];
  return labels && { ...labels };
}

/** Only a label in the requested language attests translation. */
export function registeredCadenceArgument(code: string, locale: string | undefined): string | undefined {
  return localizedValue(CADENCE_ARGUMENTS[code.toUpperCase()], locale);
}

/** Wording for a complete cadence whose standard coding the caller has selected. */
export function localizedCadenceArgument(
  value: string, locale: string | undefined, wording?: string
): string | undefined {
  const code = value.toUpperCase();
  const text = wording?.trim().toLowerCase();
  if (text && !matchesCadenceArgument(code, text)) return wording;
  return registeredCadenceArgument(code, locale) ?? registeredCadenceArgument(code, "en");
}

/** Every label denotes the complete selected position in the course. */
export function treatmentPeriodLabels(key: string, ordinal: number): Record<string, string> {
  const labels: Record<string, string> = {};
  const patterns = TIME_ARGUMENTS[key];
  for (const locale of Object.keys(patterns)) labels[locale] = patterns[locale].replace("{index}", String(ordinal));
  return labels;
}

/** A display fallback does not attest a translation in the requested locale. */
export function registeredTimeArgument(value: string, locale: string | undefined): string | undefined {
  return localizedValue(TIME_ARGUMENTS[value], locale);
}

export function localizedTimeArgument(value: string, locale: string | undefined): string | undefined {
  return registeredTimeArgument(value, locale) ?? localizedValue(TIME_ARGUMENTS[value], "en");
}

export function localizedRecordValue(
  record: Record<string, string> | undefined,
  locale: string | undefined
): string | undefined {
  const key = normalizeLocaleTag(locale);
  if (!key || !record) return undefined;
  return record[key] ?? record[key.split("-")[0]];
}

export function renderLocaleTemplate(
  template: string,
  values: Record<string, string | undefined>
): string {
  let rendered = template;
  for (const key of Object.keys(values)) {
    rendered = rendered.split(`{${key}}`).join(values[key] ?? "");
  }
  return rendered.replace(/\s+/gu, " ").replace(/\s+([,.;:])/gu, "$1").trim();
}
