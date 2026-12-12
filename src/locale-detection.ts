import { changeProvider, readProvider } from "./native-callbacks";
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
const NATIVE_TESTS = new Map<string, MedicationLocaleDetector["test"]>();
const registeredCallbackLocales = new Set<string>();

export function hasRegisteredLocaleDetectors(): boolean { return registeredCallbackLocales.size !== 0; }
const DETECTOR_INDEX = new Map<string, { position: number; priority: number }>();

export function registerMedicationLocaleDetector(detector: MedicationLocaleDetector): void {
  changeProvider();
  const locale = baseLanguageTag(detector.locale) ?? detector.locale.toLowerCase();
  const normalized: MedicationLocaleDetector = Object.assign({}, detector);
  normalized.locale = locale;
  if (NATIVE_TESTS.get(locale) === normalized.test) registeredCallbackLocales.delete(locale);
  else registeredCallbackLocales.add(locale);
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
  if (registeredCallbackLocales.size) readProvider();
  return DETECTORS.some(
    (detector) => detector.joinsAdjacentSourceTokens === true && detector.test(left) && detector.test(right)
  );
}

function matchingMedicationLocaleDetector(text: string): MedicationLocaleDetector | undefined {
  if (registeredCallbackLocales.size) readProvider();
  for (const detector of DETECTORS) if (detector.test(text)) return detector;
  return undefined;
}
export function inferMedicationLocale(text: string, fallback = "en"): string {
  return matchingMedicationLocaleDetector(text)?.locale ?? baseLanguageTag(fallback) ?? fallback.toLowerCase();
}

/** Registered source providers retain authored wording. Undetected default
 * terminology keeps its existing lexical display. */
export function withMedicationSourceI18n(
  sourceText: string, i18n: Record<string, string> | undefined, registeredOnly = false
): Record<string, string> | undefined {
  if (registeredOnly && !registeredCallbackLocales.size) return i18n;
  const detector = matchingMedicationLocaleDetector(sourceText);
  if (!detector || detector.preserveSourceI18n === false ||
      registeredOnly && !registeredCallbackLocales.has(detector.locale)) return i18n;
  return { ...(i18n ?? {}), [detector.locale]: sourceText };
}

// Built-in Thai detector preserves historical auto-detection. Other languages can
// register detectors without changing parser/HPSG core.
const nativeThaiDetector: MedicationLocaleDetector = {
  locale: "th",
  priority: 100,
  joinsAdjacentSourceTokens: true,
  test: (text) => /[\u0E00-\u0E7F]/u.test(text),
};
NATIVE_TESTS.set(nativeThaiDetector.locale, nativeThaiDetector.test);
registerMedicationLocaleDetector(nativeThaiDetector);
