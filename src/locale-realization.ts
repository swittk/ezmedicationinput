import source from "./locale-realization.json";
import { productMethodRealizations } from "./hpsg/lexical-classes.json";
import { localizedConfig, localizedValue, normalizeLocaleTag } from "./localization";
import { AdviceModality, type AdviceFrame } from "./types";

export interface LocaleRealizationProfile {
  tokenSeparator: string;
  quantitySeparator: string;
  durationPrefix: string;
  resultFormationPrefix: string;
  materialPrefix: string;
  amountMaterialDestinationTemplate: string;
}

const DEFAULT_PROFILE: LocaleRealizationProfile = {
  tokenSeparator: source.default?.tokenSeparator ?? " ",
  quantitySeparator: source.default?.quantitySeparator ?? " ",
  durationPrefix: source.default.durationPrefix,
  resultFormationPrefix: source.default.resultFormationPrefix,
  materialPrefix: source.default.materialPrefix,
  amountMaterialDestinationTemplate: source.default?.amountMaterialDestinationTemplate ??
    "{label} {amount} {material}{destination}"
};

const PROFILES = source.locales as Record<string, Partial<LocaleRealizationProfile>>;
const TIME_ARGUMENTS = source.timeArguments as Record<string, Record<string, string>>;
const MEDICATION_DOSE_SLOT_NOMINALS = source.medicationDoseSlotNominals as Record<string, Record<string, string>>;

/** Require the complete registered action and product across languages. */
export function completeProductMethod(source: string, label: string, locale: string): boolean {
  const methods: Record<string, Record<string, Record<string, string>>> = productMethodRealizations;
  for (const head in methods) for (const product in methods[head]) {
    const words = methods[head][product];
    if (localizedValue(words, locale) !== label) continue;
    for (const language in words) if (words[language].toLowerCase() === source.toLowerCase()) return true;
  }
  return false;
}

export function localeRealizationProfile(locale: string | undefined): LocaleRealizationProfile {
  const configured = localizedConfig(PROFILES, locale);
  return { ...DEFAULT_PROFILE, ...(configured ?? {}) };
}

export function joinLocalizedTokens(locale: string | undefined, parts: Array<string | undefined>): string {
  const separator = localizedConfig(PROFILES, locale)?.tokenSeparator ?? DEFAULT_PROFILE.tokenSeparator;
  let joined = "";
  for (const part of parts) if (part?.length) joined += joined ? separator + part : part;
  return joined;
}

/** Labels for an already selected complete medication dose-slot nominal. */
export function medicationDoseSlotNominalLabels(event: string): Readonly<Record<string, string>> | undefined {
  return MEDICATION_DOSE_SLOT_NOMINALS[event];
}

export function localizedTimeArgument(value: string, locale: string | undefined): string | undefined {
  return localizedValue(TIME_ARGUMENTS[value], locale) ?? localizedValue(TIME_ARGUMENTS[value], "en");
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

const TH_NEGATED_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "อาจไม่", [AdviceModality.Can]: "ไม่สามารถ",
  [AdviceModality.Might]: "อาจไม่", [AdviceModality.Could]: "อาจไม่",
  [AdviceModality.Should]: "ไม่ควร", [AdviceModality.Must]: "ห้าม", [AdviceModality.Need]: "ไม่ต้อง"
};
/** Shared stock wording; registered advice/action callbacks keep their own output. */
export function thaiNegatedModalityPrefix(frame: AdviceFrame): string {
  // Descriptive effects express possibility; a directed negation denies permission.
  return frame.modality === AdviceModality.May && frame.predicate.semanticClass !== "effect"
    ? "ห้าม" : (frame.modality && TH_NEGATED_MODALITY_PREFIX[frame.modality]) ?? "ห้าม";
}
