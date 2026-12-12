import type { ParseOptions } from "../types";
import { nativeDatePolicy } from "../date-interpretation";
import type { HpsgClauseContext } from "./rule-context";
import { hasRegisteredMedicationLexerCallbacks } from "../lexer/locale";
import { hasRegisteredMedicationSurfaceCallbacks } from "../lexer/surface-segmenter";
import { hasRegisteredAdviceCallbacks } from "../advice-locale-adapter";
import { hasRegisteredInstructionActionCallbacks, hasRegisteredMaterialQualifier } from "../instruction-action-locale-adapter";
import { hasRegisteredLocaleDetectors } from "../locale-detection";
import type { HpsgUnificationContext } from "./unification";

const nativeContexts = new WeakSet<object>();

/** Only the parser's actual context creator makes this declaration. It owns
 * the native callable dependencies and captures immutable authored input. This is
 * callable provenance, not a cache of any predicate or semantic result. */
export function nativeUnificationContext<T extends HpsgUnificationContext>(context: T): T {
  nativeContexts.add(context);
  return context;
}

export function isNativeUnificationContext(context: HpsgUnificationContext): boolean {
  return nativeContexts.has(context);
}

/** Native deduction planning may defer work only with these actual owned
 * callbacks. Registered providers retain their original per-source boundary. */
export function canPlanNativeUnification(context: HpsgUnificationContext): boolean {
  return isNativeUnificationContext(context) && nativeGrammarCallbacks();
}

/** Shared by early lexical selection and deduction. An additional lexical
 * probe may invoke detector, qualifier or realization callbacks. */
export function nativeGrammarCallbacks(): boolean {
  return !hasRegisteredAdviceCallbacks() && !hasRegisteredInstructionActionCallbacks() &&
    !hasRegisteredMaterialQualifier() && !hasRegisteredLocaleDetectors() && !hasRegisteredMedicationLexerCallbacks() &&
    !hasRegisteredMedicationSurfaceCallbacks();
}

/** Undeclared scalar metadata has no reader in the grammar. A newly
 * declared ParseOptions key must be classified by the switch below before
 * TypeScript accepts this call. Never evaluate an extension accessor. */
function passiveMetadata(options: ParseOptions | undefined, field: never): boolean {
  const descriptor = options && Object.getOwnPropertyDescriptor(options, field);
  if (!descriptor || !("value" in descriptor)) return false;
  const value: unknown = descriptor.value;
  return value === null || typeof value !== "object" && typeof value !== "function";
}

/** Vocabulary and medication context supply the actual lexical daughters.
 * Schedule defaults and display preferences do not introduce callbacks.
 * Site and PRN lookups consume projected requests after chart selection.
 * Their original order, including async resolution, belongs to the coding
 * step. Calendar policies must use the original built-in resolvers.
 * Callable, inherited and structured extensions retain unrestricted evaluation. */
export function nativeDependencyOptions(context: HpsgClauseContext): boolean {
  let configured = false;
  for (const field in context.options) {
    const key = field as keyof ParseOptions;
    switch (key) {
      case "locale": break;
      case "datePolicy":
        if (!nativeDatePolicy(context.options.datePolicy)) return false;
        configured = true;
        break;
      case "i18n":
        for (const field in context.options.i18n)
          if (field !== "locale" && field !== "inherit" && field !== "doseUnitLabels") return false;
        configured = true;
        break;
      case "instructionActionMap": case "instructionConceptMap":
      case "siteCodeMap": case "routeMap": case "unitMap":
      case "symptomMap": case "prnReasonMap":
      case "freqMap": case "whenMap":
      case "siteCodeSelections": case "prnReasonSelections":
      case "siteCodeResolvers": case "siteCodeSuggestionResolvers":
      case "prnReasonResolvers": case "prnReasonSuggestionResolvers":
      case "bodySitePostcoordination": case "enableMealDashSyntax":
      case "context": case "eventClock": case "allowDiscouraged":
      case "assumeSingleDiscreteDose": case "allowHouseholdVolumeUnits":
      case "smartMealExpansion": case "smartMealExpansionScope": case "twoPerDayPair":
      case "realizationMode": case "groupMealTimingsByRelation":
      case "includeTimesPerDaySummary": case "sitePlacement": case "pairedSiteWording":
        configured = true;
        break;
      default:
        if (!passiveMetadata(context.options, key)) return false;
        configured = true;
    }
  }
  return !configured || canPlanNativeUnification(context.deps);
}
