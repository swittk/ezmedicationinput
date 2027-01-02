import source from "./locale-realization.json";
import { productMethodRealizations } from "./hpsg/lexical-classes.json";
import { baseLanguageTag, localizedConfig, localizedValue, normalizeLocaleTag } from "./localization";
import { joinThaiConstituents } from "./utils/text";
import { AdviceModality, type AdviceFrame } from "./types";

export interface LocaleRealizationProfile {
  tokenSeparator: string;
  quantitySeparator: string;
  durationPrefix: string;
  resultFormationPrefix: string;
  materialPrefix: string;
  mealStatePrefix?: string;
  amountMaterialDestinationTemplate: string;
  /** Leads of a dilution vehicle and of the volume it is made up to. */
  vehiclePrefix?: string;
  finalVolumePrefix?: string;
  negatedModalityDefault?: string;
  negatedModalityPrefixes?: Partial<Record<AdviceModality, string>>;
}

export const withholdingAlternative = source.withholdingAlternative;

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
  for (const part of parts) if (part?.length)
    joined = separator ? joined ? joined + (/\s$/u.test(joined) || /^\s/u.test(part) ? "" : separator) + part : part
      : joinThaiConstituents(joined, part);
  return joined;
}

const VOLUME_UNITS: ReadonlySet<string> = new Set(["mL", "L", "tsp", "tbsp"]);

/** A measured volume follows its liquid in Thai ("น้ำ 200 มิลลิลิตร"). */
export function joinMeasuredNominal(
  locale: string | undefined, amount: string | undefined, nominal: string | undefined, unit: string | undefined
): string {
  return amount && nominal && VOLUME_UNITS.has(unit ?? "") && baseLanguageTag(locale) === "th"
    ? nominal + " " + amount : joinLocalizedTokens(locale, [amount, nominal]);
}

/** Labels for an already selected complete medication dose-slot nominal. */
export function medicationDoseSlotNominalLabels(event: string): Readonly<Record<string, string>> | undefined {
  return MEDICATION_DOSE_SLOT_NOMINALS[event];
}

type NominalLabels = ReadonlyMap<string, Readonly<Record<string, string>>>;

function nominalLabels(rows: ReadonlyArray<Record<string, string[]>>): NominalLabels {
  const labels = new Map<string, Record<string, string>>();
  for (const names of rows) {
    const first: Record<string, string> = {};
    for (const locale in names) first[locale] = names[locale][0];
    for (const locale in names) for (const name of names[locale]) labels.set(name.toLowerCase(), { ...first, [locale]: name });
  }
  return labels;
}

const DAY_NOMINALS = nominalLabels(source.dayNominals);
const NOMINAL_LABELS = nominalLabels(source.nominalLabels);
const VERB_LABELS = nominalLabels(source.verbLabels);

/** Uncoded verb wording is only valid in verb position. */
export function registeredVerbLabel(text: string, locale: string): string | undefined {
  return localizedValue(VERB_LABELS.get(text.trim().toLowerCase()), locale);
}

/** Words for a noun phrase the parser keeps whole. They translate its display
 * only: no concept, code or parse is selected from this table. */
export function registeredNominalLabel(text: string | undefined, locale: string): string | undefined {
  const key = text?.trim().toLowerCase() ?? "";
  const exact = DAY_NOMINALS.get(key) ?? NOMINAL_LABELS.get(key);
  if (exact) return localizedValue(exact, locale);
  const head = key.replace(/^(?:an?|the) /u, "");
  if (head === key) return undefined;
  const label = localizedValue(NOMINAL_LABELS.get(head), locale);
  return label === head ? text?.trim() : label;
}

/** All registered translations of this nominal select one opportunity. */
export function isNextDoseReference(text: string): boolean {
  const nominal = NOMINAL_LABELS.get(text.trim().toLowerCase());
  return !!nominal && nominal.th === NOMINAL_LABELS.get("next dose")?.th;
}

/** As above, for a nominal that names days ("on dialysis days"). */
export function registeredDayLabel(text: string | undefined, locale: string): string | undefined {
  return localizedValue(DAY_NOMINALS.get(text?.trim().toLowerCase() ?? ""), locale);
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

/** Shared stock wording; registered advice/action callbacks keep their own output. */
export function thaiNegatedModalityPrefix(frame: AdviceFrame): string {
  const th = PROFILES.th;
  const fallback = th?.negatedModalityDefault ?? "";
  // Descriptive effects express possibility; a directed negation denies permission.
  return frame.modality === AdviceModality.May && frame.predicate.semanticClass !== "effect"
    ? fallback : (frame.modality && th?.negatedModalityPrefixes?.[frame.modality]) ?? fallback;
}
