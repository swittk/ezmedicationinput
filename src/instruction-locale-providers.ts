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
