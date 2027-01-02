import { baseLanguageTag } from "./localization";

export interface MedicationLocaleDetector {
  locale: string;
  test(text: string): boolean;
  priority?: number;
  joinsAdjacentSourceTokens?: boolean;
  /** Preserve authored wording as this detected language's translation. */
  preserveSourceI18n?: boolean;
}

const DETECTORS: MedicationLocaleDetector[] = [];
const DETECTOR_INDEX = new Map<string, { position: number; priority: number }>();

export let hasCustomLocaleDetector = false;
export function registerMedicationLocaleDetector(detector: MedicationLocaleDetector): void {
  installDetector(detector);
  hasCustomLocaleDetector = true;
}

/** Built-in providers install here so they do not count as custom detectors. */
export function installDetector(detector: MedicationLocaleDetector): void {
  const locale = baseLanguageTag(detector.locale) ?? detector.locale.toLowerCase();
  const normalized: MedicationLocaleDetector = Object.assign({}, detector);
  normalized.locale = locale;
  const previous = DETECTOR_INDEX.get(locale),
    priority = normalized.priority ?? 0;
  if (previous) {
    DETECTORS[previous.position] = normalized;
    // Keep the registered ordering value when a fresh descriptor replaces
    // this locale's provider.
    // Equal priority preserves stable tie order without another full sort.
    if (previous.priority === priority) return;
  } else DETECTORS.push(normalized);
  DETECTORS.sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0));
  for (let i = 0; i < DETECTORS.length; i++) {
    const value = DETECTORS[i],
      entry = DETECTOR_INDEX.get(value.locale);
    if (entry) {
      entry.position = i;
      entry.priority = value.priority ?? 0;
    } else DETECTOR_INDEX.set(value.locale, { position: i, priority: value.priority ?? 0 });
  }
}

export function shouldJoinAdjacentSourceTokens(left: string, right: string): boolean {
  return DETECTORS.some(
    (detector) => detector.joinsAdjacentSourceTokens === true && detector.test(left) && detector.test(right)
  );
}

function matchingMedicationLocaleDetector(text: string): MedicationLocaleDetector | undefined {
  for (const detector of DETECTORS) if (detector.test(text)) return detector;
  return undefined;
}
export function inferMedicationLocale(text: string, fallback = "en"): string {
  return matchingMedicationLocaleDetector(text)?.locale ?? baseLanguageTag(fallback) ?? fallback.toLowerCase();
}

/** The language directions were written in. A requested locale chooses the
 * wording shown; it names the source only when that language cannot be
 * recognized from the text itself. */
export function medicationSourceLocale(text: string, requested?: string): string {
  const detected = matchingMedicationLocaleDetector(text)?.locale;
  if (detected) return detected;
  const locale = baseLanguageTag(requested);
  return locale && !DETECTOR_INDEX.has(locale) ? locale : "en";
}

/** Registered source providers retain authored wording. Undetected default
 * terminology keeps its existing lexical display. */
export function withMedicationSourceI18n(
  sourceText: string, i18n: Record<string, string> | undefined
): Record<string, string> | undefined {
  const detector = matchingMedicationLocaleDetector(sourceText);
  return !detector || detector.preserveSourceI18n === false ? i18n : { ...(i18n ?? {}), [detector.locale]: sourceText };
}
