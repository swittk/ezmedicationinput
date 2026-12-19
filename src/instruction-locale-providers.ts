import type { InstructionActionLocaleAdapter } from "./instruction-action-locale-adapter";
import { baseLanguageTag } from "./localization";
import { changeProvider } from "./native-callbacks";

// The locale-provider registry is shared by producers, which stamp canonical
// translations, and realization, which renders them. It imports no realizer.

const ADAPTERS = new Map<string, InstructionActionLocaleAdapter>();

export function registerInstructionActionLocaleAdapter(adapter: InstructionActionLocaleAdapter): void {
  changeProvider();
  const locale = baseLanguageTag(adapter.locale) ?? adapter.locale.toLowerCase();
  // Wording replacements retain omitted optional language capabilities.
  ADAPTERS.set(locale, { ...ADAPTERS.get(locale), ...adapter, locale });
}

export function registeredInstructionActionLocaleAdapters(): IterableIterator<InstructionActionLocaleAdapter> {
  return ADAPTERS.values();
}

export function getInstructionActionLocaleAdapter(locale: string): InstructionActionLocaleAdapter {
  // Standard calls already carry a normalized language key. Avoid regex/tag
  // normalization when the registered locale is an exact match; region and
  // mixed-case fallback semantics remain unchanged for other callers.
  const exact=ADAPTERS.get(locale);
  if(exact)return exact;
  const key=baseLanguageTag(locale)??locale.toLowerCase();
  return ADAPTERS.get(key)??ADAPTERS.get("en")!;
}

const NATIVE_ADAPTERS = new Map<string, InstructionActionLocaleAdapter>();
/** Retain built-in wording for comparison when a pack supplies overrides. */
export function registerNativeInstructionActionLocaleAdapter(adapter: InstructionActionLocaleAdapter): void {
  const locale = baseLanguageTag(adapter.locale) ?? adapter.locale.toLowerCase();
  NATIVE_ADAPTERS.set(locale, { ...NATIVE_ADAPTERS.get(locale), ...adapter, locale });
  registerInstructionActionLocaleAdapter(adapter);
}

export function getNativeInstructionActionLocaleAdapter(locale: string): InstructionActionLocaleAdapter | undefined {
  return NATIVE_ADAPTERS.get(locale);
}

export function nativeInstructionActionLocales(): IterableIterator<string> {
  return NATIVE_ADAPTERS.keys();
}

/** Stock renderers separate an observation name from its live comparison.
 * A provider's own renderer retains control of its complete comparison. */
export function usesNativeMeasurementComparison(adapter: InstructionActionLocaleAdapter): boolean {
  const renderer = adapter.renderConditionMeasurement;
  if (!renderer) return true;
  for (const native of NATIVE_ADAPTERS.values()) if (native.renderConditionMeasurement === renderer) return true;
  return false;
}

/** Only the built-in bilateral renderer owns the registered plural forms. */
export function hasNativeEnglishLaterality(render: InstructionActionLocaleAdapter["bodySiteLaterality"]): boolean {
  return !!render && render === NATIVE_ADAPTERS.get("en")?.bodySiteLaterality;
}

export function hasRegisteredConditionWording(locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  const stock = NATIVE_ADAPTERS.get(adapter.locale);
  return !stock || adapter.joinConditionLead !== stock.joinConditionLead ||
    adapter.parseConditionPersistence !== stock.parseConditionPersistence ||
    adapter.renderConditionBody !== stock.renderConditionBody;
}

/** Only the effective action renderer can supply its own composite wording.
 * Recognition hooks and providers for other languages leave it unchanged. */
export function hasRegisteredInstructionActionWording(locale: string, negated: boolean): boolean {
  const actual = getInstructionActionLocaleAdapter(locale);
  const stock = NATIVE_ADAPTERS.get(actual.locale) ?? NATIVE_ADAPTERS.get("en")!;
  return actual.render !== stock.render || actual.selectLexicalRealization !== stock.selectLexicalRealization ||
    (negated ? actual.renderNegated !== stock.renderNegated : actual.applyPositiveModality !== stock.applyPositiveModality);
}

/** A source preference can observe the complete authored Action before
 * the selected renderer runs. Compare the actual hook without calling it. */
export function hasRegisteredInstructionActionSourcePreference(locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  return adapter.prefersAuthoredAction !== NATIVE_ADAPTERS.get(adapter.locale)?.prefersAuthoredAction;
}
