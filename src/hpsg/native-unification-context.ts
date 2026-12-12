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
  return !hasRegisteredInstructionActionCallbacks() && nativeNonActionCallbacks();
}

/** An Action adapter still owns every lexical receipt. A later consumer
 * may use this narrower inventory only if its entire deduction has no
 * further Action wording, material or interpretation requests. */
export function nativeNonActionCallbacks(): boolean {
  return !hasRegisteredMaterialQualifier() && nativeOutsideAction();
}

/** Action wording and its material complement are the only late
 * registrations whose observer domains the grammar projects. */
export function nativeOutsideAction(): boolean {
  return !hasRegisteredAdviceCallbacks() && !hasRegisteredLocaleDetectors() && !hasRegisteredMedicationLexerCallbacks() &&
    !hasRegisteredMedicationSurfaceCallbacks();
}

/** Vocabulary and medication context supply the actual lexical daughters.
 * Schedule defaults and display preferences do not introduce callbacks.
 * Site and PRN lookups consume projected requests after chart selection.
 * Their original order, including async resolution, belongs to the coding
 * step. Calendar policies must use the original built-in resolvers.
 * The stock lexical cache needs the stronger condition that no caller
 * vocabulary or settings are present. Additional metadata has no reader
 * in either case. */
export function nativeDependencyOptions(context: HpsgClauseContext, mode: "native" | "stock" | "action" = "native"): boolean {
  let configured = false;
  for (const field in context.options) {
    const key = field as keyof ParseOptions;
    switch (key) {
      case "locale": break;
      case "datePolicy":
        if (mode === "stock" || !nativeDatePolicy(context.options.datePolicy)) return false;
        configured = true;
        break;
      case "i18n":
        if (mode === "stock") return false;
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
        // Classify every declared ParseOptions key above.
        key satisfies never;
        break;
    }
  }
  return !configured || mode === "action" || mode !== "stock" && canPlanNativeUnification(context.deps);
}
