import {
  listMedicationInstructionActions,
  normalizeActionSurface,
  resolveMedicationInstructionAction
} from "../instruction-action-terminology";
import {
  FhirCoding,
  MedicationInstructionActionDefinition,
  ParseOptions,
  RouteCode
} from "../types";
import { clonePrimitiveElement } from "../fhir-translations";
import { type LexToken } from "../lexer/token-types";
import { baseLanguageTag } from "../localization";
import { inferMedicationLocale } from "../locale-detection";
import lexicalSource from "./lexical-classes.json";

export type MethodAction = string;

const PRODUCT_METHOD_REALIZATIONS = lexicalSource.productMethodRealizations as
  Record<string, Partial<Record<string, Record<string, string>>>>;
const JOINED_METHOD_AUXILIARIES = lexicalSource.joinedMethodAuxiliariesByLocale as Record<string, readonly string[]>;
const JOINED_METHOD_LOCALES_BY_LEAD = new Map<string, Set<string>>();
for (const locale of Object.keys(JOINED_METHOD_AUXILIARIES)) {
  for (const lead of JOINED_METHOD_AUXILIARIES[locale]) {
    let locales = JOINED_METHOD_LOCALES_BY_LEAD.get(lead);
    if (!locales) JOINED_METHOD_LOCALES_BY_LEAD.set(lead, locales = new Set());
    locales.add(locale);
  }
}

function cloneMethodCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  if (!coding?.code) return undefined;
  return {
    system: coding.system,
    code: coding.code,
    display: coding.display,
    extension: coding.extension?.map((extension) => ({ ...extension })),
    _display: clonePrimitiveElement(coding._display),
    i18n: coding.i18n ? { ...coding.i18n } : undefined
  };
}

function methodSurfaces(definition: MedicationInstructionActionDefinition): string[] {
  const values = [definition.code, definition.display, ...(definition.aliases ?? [])];
  for (const language of Object.keys(definition.i18n ?? {})) {
    const value = definition.i18n?.[language];
    if (value) values.push(value);
  }
  return Array.from(new Set(values.map(normalizeActionSurface).filter(Boolean)));
}

/**
 * Compatibility indexes derived from the single declarative action terminology.
 * New methods must be added to instruction-action-terminology, not here.
 */
export const METHOD_ACTION_BY_VERB: Record<string, MethodAction> = {};
export const METHOD_CODING_BY_ACTION: Record<string, FhirCoding> = {};
export const METHOD_ACTIONS_WITHOUT_IMPLICIT_ROUTE = new Set<MethodAction>();
export const METHOD_ROUTE_OVERRIDE_BY_VERB: Partial<Record<string, RouteCode>> = {};

for (const definition of listMedicationInstructionActions()) {
  if (!definition.administrationMethod?.code) continue;
  METHOD_CODING_BY_ACTION[definition.code] = cloneMethodCoding(definition.administrationMethod)!;
  if (definition.suppressMethodRouteHint) {
    METHOD_ACTIONS_WITHOUT_IMPLICIT_ROUTE.add(definition.code);
  }
  for (const surface of methodSurfaces(definition)) {
    METHOD_ACTION_BY_VERB[surface] = definition.code;
    if (definition.methodRouteOverride) {
      METHOD_ROUTE_OVERRIDE_BY_VERB[surface] = definition.methodRouteOverride;
    }
  }
}

export function resolveMedicationAdministrationMethod(
  surface: string,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  const definition = resolveMedicationInstructionAction(surface, options);
  return definition?.administrationMethod?.code ? definition : undefined;
}

/** A licensed support head and method retain one complete source constituent. */
export function resolveCompoundMedicationMethod(
  lead: LexToken, following: LexToken | undefined, options?: ParseOptions,
  productComplement = false
): MedicationInstructionActionDefinition | undefined {
  if (!following) return undefined;
  const leadSurface = lead.canonical ?? lead.lower;
  const followingSurface = following.canonical ?? following.lower;
  // A negative directive selects the complete registered product method as
  // its complement. The positive chart keeps its existing product constituent.
  const product = productComplement && PRODUCT_METHOD_REALIZATIONS[leadSurface]?.[followingSurface] &&
    resolveMedicationAdministrationMethod(leadSurface, options)?.supportVerb;
  if (!product) {
    if (lead.sourceEnd !== following.sourceStart) return undefined;
    const locales = JOINED_METHOD_LOCALES_BY_LEAD.get(leadSurface);
    if (!locales) return undefined;
    const locale = baseLanguageTag(options?.locale) ?? inferMedicationLocale(lead.original, "en");
    if (!locales.has(locale)) return undefined;
  }
  const method = resolveMedicationAdministrationMethod(followingSurface, options);
  if (method?.supportVerb || (method?.procedural && !method.primaryAdministrationHead)) return undefined;
  return method;
}

export function isMedicationAdministrationMethod(
  surface: string,
  options?: ParseOptions
): boolean {
  return Boolean(resolveMedicationAdministrationMethod(surface, options));
}

export function medicationAdministrationMethodCoding(
  surface: string,
  options?: ParseOptions
): FhirCoding | undefined {
  return cloneMethodCoding(resolveMedicationAdministrationMethod(surface, options)?.administrationMethod);
}

export { cloneMethodCoding };
