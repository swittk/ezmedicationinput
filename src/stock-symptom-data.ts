import source from "./symptom-terminology.json";
import type { SymptomDefinition } from "./types";
import { normalizeLoosePhraseKey as normalizeSymptomKey } from "./utils/text";

interface SymptomSource {
  names: string[];
  definition: SymptomDefinition;
}

export interface SymptomDictionaryEntry {
  canonical: string;
  definition: SymptomDefinition;
  terms: string[];
}

const DEFAULT_SYMPTOM_SOURCE = source.symptoms as SymptomSource[];

/** The prespecified vocabulary owns duplicate suppression and the spelling of
 * each lookup key. Retain only the exceptions to the original term string. */
const replacements: Array<[number, string]> = [];
let ordinal = 0;
const entries: SymptomDictionaryEntry[] = DEFAULT_SYMPTOM_SOURCE.map((symptom) => {
  const canonicalTerm =
    symptom.definition.text ?? symptom.definition.coding?.display ?? symptom.names[0];
  const terms: string[] = [];
  const seen = new Set<string>();
  const pushTerm = (value: string | undefined): void => {
    if (!value) return;
    const key = normalizeSymptomKey(value);
    if (!key || seen.has(key)) return;
    seen.add(key);
    terms.push(value);
    if (value !== key) replacements.push([ordinal, key]);
    ordinal++;
  };

  for (const name of symptom.names) pushTerm(name);
  for (const alias of symptom.definition.aliases ?? []) pushTerm(alias);
  for (const locale in symptom.definition.i18n ?? {}) {
    if (Object.prototype.hasOwnProperty.call(symptom.definition.i18n, locale)) {
      pushTerm(symptom.definition.i18n?.[locale]);
    }
  }
  for (const locale in symptom.definition.conditionI18n ?? {}) {
    if (Object.prototype.hasOwnProperty.call(symptom.definition.conditionI18n, locale)) {
      pushTerm(symptom.definition.conditionI18n?.[locale]);
    }
  }

  return {
    canonical: normalizeSymptomKey(canonicalTerm ?? ""),
    definition: symptom.definition,
    terms
  };
});

export const stockSymptoms = { entries, replacements };
