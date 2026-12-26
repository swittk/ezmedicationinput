import {
  FhirExtension,
  FhirPrimitiveElement,
  FhirR6PrimitiveElement,
  FhirR6Extension
} from "./types";
import { quantityAnnotationExtensions } from "./fhir-quantity-operator";
import { normalizeLocaleTag } from "./localization";

export const FHIR_TRANSLATION_EXTENSION_URL =
  "http://hl7.org/fhir/StructureDefinition/translation";
export const FHIR_LANGUAGE_EXTENSION_URL =
  "http://hl7.org/fhir/StructureDefinition/language";

const TRANSLATION_LANG_EXTENSION_URL = "lang";
const TRANSLATION_CONTENT_EXTENSION_URL = "content";

const normalizeLocaleKey = normalizeLocaleTag;

export function cloneI18nRecord(
  i18n: Record<string, string> | undefined
): Record<string, string> | undefined {
  return i18n ? { ...i18n } : undefined;
}

export function mergeI18nRecords(
  ...records: Array<Record<string, string> | undefined>
): Record<string, string> | undefined {
  const merged: Record<string, string> = {};
  for (const record of records) {
    if (!record) {
      continue;
    }
    for (const locale in record) {
      const normalizedLocale = normalizeLocaleKey(locale);
      const content = record[locale]?.trim();
      if (!normalizedLocale || !content) {
        continue;
      }
      merged[normalizedLocale] = content;
    }
  }
  return Object.keys(merged).length ? merged : undefined;
}

export function cloneExtensions(
  extensions: FhirR6Extension[] | undefined
): FhirExtension[] | undefined {
  return extensions?.length
    ? quantityAnnotationExtensions(extensions, "r5") as FhirExtension[] : undefined;
}

export function clonePrimitiveElement(
  element: FhirR6PrimitiveElement | undefined
): FhirPrimitiveElement | undefined {
  if (!element) return undefined;
  const { extension, ...metadata } = element;
  return {
    ...metadata,
    ...(extension ? { extension: cloneExtensions(extension) } : {})
  };
}

function buildTranslationExtension(locale: string, content: string, type: "string" | "markdown" = "string"): FhirExtension {
  return {
    url: FHIR_TRANSLATION_EXTENSION_URL,
    extension: [
      {
        url: TRANSLATION_LANG_EXTENSION_URL,
        valueCode: locale
      },
      {
        url: TRANSLATION_CONTENT_EXTENSION_URL,
        ...(type === "markdown" ? { valueMarkdown: content } : { valueString: content })
      }
    ]
  };
}

/** Write or clear one exact locale on the companion of a FHIR string or markdown primitive. */
export function withPrimitiveTranslation(
  element: FhirPrimitiveElement | undefined,
  locale: string,
  content: string | undefined,
  type?: "string" | "markdown"
): FhirPrimitiveElement | undefined;
export function withPrimitiveTranslation(
  element: FhirR6PrimitiveElement | undefined,
  locale: string,
  content: string | undefined,
  type?: "string" | "markdown"
): FhirR6PrimitiveElement | undefined;
export function withPrimitiveTranslation(
  element: FhirR6PrimitiveElement | undefined,
  locale: string,
  content: string | undefined,
  type: "string" | "markdown" = "string"
): FhirR6PrimitiveElement | undefined {
  const tag = normalizeLocaleTag(locale);
  const matches = (entry: FhirR6Extension) =>
    entry.url === FHIR_TRANSLATION_EXTENSION_URL && getTranslationParts(entry).locale === tag;
  if (content === undefined) {
    if (!tag || !element?.extension?.some(matches)) return element;
    const { extension, ...annotations } = element;
    const remaining = extension!.filter(entry => !matches(entry));
    return remaining.length ? { ...annotations, extension: remaining } : Object.keys(annotations).length ? annotations : undefined;
  }
  if (!tag || !content.trim()) return element;
  const translation = buildTranslationExtension(tag, content, type);
  let found = false;
  const extension = (element?.extension ?? []).map(entry => {
    if (!matches(entry)) return entry;
    found = true;
    const value = translation.extension![1];
    return { ...entry, extension: entry.extension!.map(child => {
      if (child.url !== TRANSLATION_CONTENT_EXTENSION_URL) return child;
      const { valueString: _string, valueMarkdown: _markdown, ...annotation } = child;
      return { ...annotation, ...value };
    }) };
  });
  if (!found) extension.push(translation);
  return { ...element, extension };
}

/** The explicit human language of the primitive's original value. */
export function getPrimitiveLanguage(element: FhirR6PrimitiveElement | undefined): string | undefined {
  return element?.extension?.find(entry => entry.url === FHIR_LANGUAGE_EXTENSION_URL)?.valueCode;
}

/** Annotate the original string or markdown value while retaining its translations. */
export function withPrimitiveLanguage(element: FhirPrimitiveElement | undefined, locale: string): FhirPrimitiveElement;
export function withPrimitiveLanguage(element: FhirR6PrimitiveElement | undefined, locale: string): FhirR6PrimitiveElement;
export function withPrimitiveLanguage(element: FhirR6PrimitiveElement | undefined, locale: string): FhirR6PrimitiveElement {
  const tag = normalizeLocaleTag(locale);
  if (!tag || normalizeLocaleTag(getPrimitiveLanguage(element)) === tag) return element ?? {};
  let found = false;
  const extension = (element?.extension ?? []).map(entry => {
    if (entry.url !== FHIR_LANGUAGE_EXTENSION_URL) return entry;
    found = true;
    return { ...entry, valueCode: tag };
  });
  if (!found) extension.push({ url: FHIR_LANGUAGE_EXTENSION_URL, valueCode: tag });
  return { ...element, extension };
}

export interface PrimitiveWording {
  value?: string;
  element?: FhirR6PrimitiveElement;
  /** Language of the value when its primitive does not state one. */
  locale?: string;
}

/** How incoming text identical to the original is treated as a variant in its own language:
 * not at all, only against wording already held for that language, or as a confirmed variant. */
export type IdenticalWording = "skip" | "check" | "add";

/** The wording a label shows for a locale. The original owns its exact locale. Otherwise an
 * exact translation comes first, then the original in a related locale, then a related
 * translation. Different candidates of equal standing leave the wording unresolved. */
export function primitiveWordingFor({ value, element, locale }: PrimitiveWording, target: string): string | undefined {
  const own = normalizeLocaleTag(getPrimitiveLanguage(element) ?? locale), tag = normalizeLocaleTag(target);
  if (!tag) return undefined;
  if (value && own === tag) return value;
  const exact = new Set<string>(), related = new Set<string>();
  for (const annotation of element?.extension ?? []) {
    if (annotation.url !== FHIR_TRANSLATION_EXTENSION_URL) continue;
    const { locale: variant, content } = getTranslationParts(annotation);
    if (variant && content && relatedLocales(variant, tag)) (variant === tag ? exact : related).add(content);
  }
  const candidates = exact.size ? exact : value && own && relatedLocales(own, tag) ? new Set([value]) : related;
  return candidates.size === 1 ? candidates.values().next().value : undefined;
}

/** Visit each incoming language variant beside the wording already held for that exact
 * locale, then report either side showing different wording for the other's language.
 * Composition and comparison share this decision about conflicting translations. */
export function visitIncomingTranslations(
  original: PrimitiveWording, incoming: PrimitiveWording, identical: IdenticalWording,
  visit: (locale: string, value: string, previous: string | undefined, conflict: boolean, annotation?: FhirR6Extension) => void,
  merging = false
): void {
  const originalTag = normalizeLocaleTag(getPrimitiveLanguage(original.element)) ?? original.locale;
  const translations = { ...getPrimitiveTranslations(original.element) };
  const conflicts = new Set<string>();
  const report = (locale: string, value: string, previous: string | undefined, annotation?: FhirR6Extension) => {
    const conflict = previous !== undefined && previous.trim() !== value.trim();
    if (conflict) conflicts.add(locale);
    visit(locale, value, previous, conflict, annotation);
  };
  const add = (locale: string, value: string, annotation?: FhirR6Extension) => {
    const previous = (locale === originalTag ? original.value : undefined) ?? translations[locale];
    if (previous === undefined) translations[locale] = value;
    report(locale, value, previous, annotation);
  };
  for (const annotation of incoming.element?.extension ?? []) {
    if (annotation.url !== FHIR_TRANSLATION_EXTENSION_URL) continue;
    const { locale, content } = getTranslationParts(annotation);
    if (locale && content) add(locale, content, annotation);
  }
  if (!incoming.value || !incoming.locale) return;
  const incomingTag = normalizeLocaleTag(getPrimitiveLanguage(incoming.element)) ?? incoming.locale;
  if (incoming.value !== original.value || identical === "add" ||
      identical === "check" && translations[incomingTag] !== undefined) add(incomingTag, incoming.value);
  // Regional variants of one language may differ. For another language, a label without
  // an exact translation shows a related one, such as th for th-TH.
  if (identical === "skip" || !original.value || !originalTag || relatedLocales(originalTag, incomingTag)) return;
  const theirs = conflicts.has(originalTag) ? undefined : primitiveWordingFor(incoming, originalTag);
  if (theirs !== undefined) report(originalTag, theirs, original.value);
  // Agreement already checked the original pair. During composition, a newly
  // staged exact entry takes precedence over fallbacks added by earlier inputs.
  const ours = conflicts.has(incomingTag) || merging && translations[incomingTag] !== undefined
    ? undefined : primitiveWordingFor(original, incomingTag);
  if (ours !== undefined) report(incomingTag, incoming.value, ours);
}

/** Whether one locale can supply wording for the other when no exact match exists. */
function relatedLocales(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
}

export function buildTranslationPrimitiveElement(
  translations: Record<string, string> | undefined,
  base?: FhirPrimitiveElement
): FhirPrimitiveElement | undefined {
  const nextExtensions: FhirExtension[] = [];
  const baseExtensions = base?.extension ?? [];

  for (const extension of baseExtensions) {
    if (extension.url !== FHIR_TRANSLATION_EXTENSION_URL) {
      nextExtensions.push(extension);
    }
  }

  if (translations) {
    for (const locale in translations) {
      const normalizedLocale = normalizeLocaleKey(locale);
      const content = translations[locale]?.trim();
      if (!normalizedLocale || !content) {
        continue;
      }
      nextExtensions.push(buildTranslationExtension(normalizedLocale, content));
    }
  }

  const { extension: _extensions, ...metadata } = base ?? {};
  if (!nextExtensions.length) return Object.keys(metadata).length ? metadata : undefined;
  return { ...metadata, extension: nextExtensions };
}

export function mergeTranslationPrimitiveElement(
  base: FhirPrimitiveElement | undefined,
  translations: Record<string, string> | undefined
): FhirPrimitiveElement | undefined {
  const supplied = mergeI18nRecords(translations), seen = new Set<string>();
  const selected = getPrimitiveTranslations(base);
  const nextExtensions: FhirExtension[] = [];
  for (const extension of base?.extension ?? []) {
    let current = extension;
    if (extension.url === FHIR_TRANSLATION_EXTENSION_URL) {
      const { locale, content } = getTranslationParts(extension);
      if (locale && content) {
        seen.add(locale);
        const replacement = supplied?.[locale];
        // Re-encoding the selected display does not replace other authored
        // variants in that locale. A different supplied translation does.
        if (replacement && replacement !== selected?.[locale] && replacement !== content)
          current = { ...extension, extension: extension.extension?.map(part =>
            part.url === TRANSLATION_CONTENT_EXTENSION_URL
              ? { ...part, [part.valueMarkdown !== undefined ? "valueMarkdown" : "valueString"]: replacement } : part) };
      }
    }
    nextExtensions.push(current);
  }
  for (const locale in supplied)
    if (!seen.has(locale)) nextExtensions.push(buildTranslationExtension(locale, supplied[locale]));
  return nextExtensions.length ? { ...base, extension: nextExtensions } : base ? { ...base } : undefined;
}

export function getTranslationParts(
  extension: FhirR6Extension
): { locale?: string; content?: string } {
  const parts = extension.extension;
  let locale: string | undefined;
  let content: string | undefined;

  if (parts) for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    switch (part.url) {
      case TRANSLATION_LANG_EXTENSION_URL:
        locale = normalizeLocaleKey(part.valueCode);
        break;
      case TRANSLATION_CONTENT_EXTENSION_URL:
        content = (part.valueString ?? part.valueMarkdown)?.trim() || undefined;
        break;
      default:
        break;
    }
  }

  return { locale, content };
}

/** Retain a complete authored label only after locale selection has failed.
 * A stock alias or empty annotation cannot mask a later qualification. */
export function firstTranslationContent(
  element: FhirR6PrimitiveElement | undefined, include?: (text: string, locale: string) => boolean
): string | undefined {
  if (element?.extension) for (const extension of element.extension) {
    if (extension.url !== FHIR_TRANSLATION_EXTENSION_URL) continue;
    const { locale, content } = getTranslationParts(extension);
    if (locale && content && (!include || include(content, locale))) return content;
  }
  return undefined;
}

export function siteReferenceWording(
  reference: { display?: string; _display?: FhirR6PrimitiveElement }, locale: string
): string | undefined {
  return getPrimitiveTranslation(reference._display, locale) ?? (reference.display?.trim() ||
    firstTranslationContent(reference._display));
}

export function getPrimitiveTranslation(
  element: FhirR6PrimitiveElement | undefined,
  locale: string | undefined,
  include?: (content: string) => boolean
): string | undefined {
  if (!element?.extension?.length) return undefined;
  const targetLocale = normalizeLocaleKey(locale);
  if (!targetLocale) return undefined;

  let languagePrefixMatch: string | undefined;

  for (const extension of element.extension) {
    if (extension.url !== FHIR_TRANSLATION_EXTENSION_URL) {
      continue;
    }
    const parts = getTranslationParts(extension);
    if (!parts.locale || !parts.content) {
      continue;
    }
    if (include && !include(parts.content)) continue;
    if (parts.locale === targetLocale) {
      return parts.content;
    }
    if (
      languagePrefixMatch === undefined &&
      relatedLocales(targetLocale, parts.locale)
    ) {
      languagePrefixMatch = parts.content;
    }
  }

  return languagePrefixMatch;
}

export function getPrimitiveTranslations(
  element: FhirR6PrimitiveElement | undefined,
  fallback?: Record<string, string>
): Record<string, string> | undefined {
  let translations = fallback && mergeI18nRecords(fallback);
  if (!element?.extension?.length) {
    return translations;
  }

  const extensions = element.extension;
  for (let index = 0; index < extensions.length; index++) {
    const extension = extensions[index];
    if (extension.url !== FHIR_TRANSLATION_EXTENSION_URL) {
      continue;
    }
    const { locale, content } = getTranslationParts(extension);
    if (!locale || !content) {
      continue;
    }
    (translations ??= {})[locale] = content;
  }

  return translations;
}
